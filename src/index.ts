import type {Delta,NewZikr} from './catalog.ts';
import makeWASocket,{fetchLatestWaWebVersion,DEFAULT_CONNECTION_CONFIG,DisconnectReason,normalizeMessageContent,downloadMediaMessage,jidNormalizedUser,type WAMessage,type GroupMetadata,type WASocket} from '@whiskeysockets/baileys';
import pino from 'pino';
import qr from 'qrcode-terminal';
import {createHmac} from 'node:crypto';
import {Store,type Action,type InboxInput} from './db.ts';
import {authState,encryptionKey,hasPairedIdentity} from './auth.ts';
import {OpenAIExtractor} from './extraction.ts';
import {command} from './commands.ts';
import {config} from './config.ts';
import {pairingPage} from './pairing-page.ts';
import {makeInboxInput,makeRevokeInboxInput,makeEditInboxInput,processInboxRow,type EditMetadata} from './inbox.ts';
import {cancelItem} from './edits.ts';
import {decideVoice,countOnly} from './voice.ts';
import {isMemberList,readList,hasItems,listAnswer,applyWeekly,weeklyGeneric,nameOnly,stripSender} from './list-confirm.ts';
import {acceptReceipt,weekBoundary} from './receipt-policy.ts';
import {encryptMemberName,decryptReport,type MemberIdentity} from './member-reports.ts';
import {memberJids,isGroupAdmin,rosterMember,privateAdminDestination} from './member-delivery.ts';

const cfg=config(),secret=encryptionKey(cfg.encryption),store=new Store(cfg.database,{replyMode:cfg.replyMode});
const ai=new OpenAIExtractor(cfg.openai,cfg.model,cfg.transcription);
const logger=pino({level:'silent'}); // Avoid logging member messages, IDs, decrypted payloads or session keys.
let socket:WASocket|undefined, online=false, stopping=false, retry=0;
let ingress=Promise.resolve(), drainPromise:Promise<void>|undefined, flushActive=false;
let pairing:ReturnType<typeof pairingPage>|undefined;
const actorHash=(id:string)=>createHmac('sha256',secret).update(id).digest('hex');
function safeLog(message:string){console.log(new Date().toISOString(),message);}
// Debug only (LOG_TRANSCRIPTS=1): the text of a message or line that could not be read.
function debugUnread(kind:string,text:string){if(process.env.LOG_TRANSCRIPTS==='1')console.log('Unread '+kind+' (debug): '+JSON.stringify(text.slice(0,400)));}
function safeError(e:unknown){
  const code=e instanceof Error?/^OpenAI HTTP (\d{3})$/.exec(e.message)?.[1]:undefined;
  if(code)return ' (OpenAI HTTP '+code+')';
  // Only the kind of failure is logged, never message text (it can hold member content).
  const known=['Incomplete extraction','OpenAI request failed','fetch failed','Too many new zikr items','Invalid delta','Count limit exceeded','Invalid new zikr'];
  if(e instanceof Error&&known.includes(e.message))return ' ('+e.message+')';
  return e instanceof Error?' ('+e.name+')':'';
}
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
function transient(e:unknown){
  const code=String((e as {code?:unknown})?.code??''),message=e instanceof Error?e.message:'';
  return /^(?:08|53|57P)/u.test(code)||/ECONN|ETIMEDOUT|EPIPE|terminat|Connection|timeout exceeded|disconnected/iu.test(message);
}
function capture(messages:WAMessage[],type:'notify'|'append',receivedAt:number){
  if(cfg.discover||stopping)return;
  const batch:InboxInput[]=[];
  for(const m of messages){
    try{const input=makeRevokeInboxInput(m,cfg.group,type,receivedAt,secret)||makeInboxInput(m,cfg.group,type,receivedAt,secret);if(input)batch.push(input);}
    catch{safeLog('Could not encode incoming message; manual review required.');}
  }
  persistBatch(batch);
}
function persistBatch(batch:InboxInput[]){
  if(!batch.length)return;
  // Do not await AI or outgoing WhatsApp replies before persisting new deliveries.
  // Serialize admission order; retry database outages without dropping this batch.
  ingress=ingress.then(async()=>{
    for(;;){
      try{const inserted=await store.queueMessages(cfg.group,batch);safeLog('Inbox persisted: '+inserted+' new report(s).');break;}
      catch{safeLog('Inbox persistence retry; database unavailable.');await pause(2000);}
    }
    void drainInbox();
  });
}
function drainInbox(){
  if(drainPromise||!online||!socket||stopping||cfg.discover)return drainPromise;
  drainPromise=(async()=>{
    try{
      while(online&&socket&&!stopping){
        const row=await store.nextInbox(cfg.group);if(!row)break;
        const activeSocket=socket;
        try{
          await processInboxRow(row,cfg.group,secret,(m,delivery,receivedAt,edit)=>processMessage(activeSocket,m,delivery,receivedAt,edit),seq=>store.finishInbox(cfg.group,seq));
        }catch(e){
          // Database or connection trouble: keep the row and retry later.
          // Any other repeated failure: move the row aside after 3 attempts so
          // one bad message cannot stop every report behind it.
          if(!online||transient(e))throw e;
          const moved=await store.failInbox(cfg.group,row.seq,3);
          safeLog(moved?'Inbox message failed 3 times; moved to dead letter (dastak_inbox_dead).':'Inbox message failed; will retry.');
          if(!moved)throw e;
          void flush();
        }
      }
    }catch{safeLog('Inbox processing paused; pending report retained for retry.');}
    finally{drainPromise=undefined;}
  })();
  return drainPromise;
}
async function flush(){
  if(flushActive||!online||!socket||cfg.discover)return;
  flushActive=true;
  try{
    while(online&&socket&&!stopping){
      const item=await store.pending(cfg.group);if(!item)break;
      await store.attempted(item.seq);
      // If delivery succeeded but the process died before marking it sent, this text may be resent.
      if(item.recipient_actor!==null){
        const active:WASocket=socket;
        try{
          const metadata=await active.groupMetadata(cfg.group);
          const destination=privateAdminDestination(metadata.participants,item.recipient_actor,actorHash);
          if(!destination){await store.discardPrivate(item.seq);safeLog('Private report discarded: requesting member is no longer a verified admin.');continue;}
          const body=decryptReport(item.body,cfg.group,item.message_id,item.recipient_actor,secret);
          if(socket!==active||!online)throw Error('WhatsApp disconnected');
          await active.sendMessage(destination,{text:body});
          await store.delivered(item.seq);
        }catch{
          // Never fall back to sending member details in the group. A failed
          // private DM must not indefinitely block ordinary group count replies.
          if(item.attempts>=2){await store.discardPrivate(item.seq);safeLog('Private report delivery failed; requesting admin can retry /members.');}
          else{safeLog('Private report delivery pending.');break;}
        }
      }else{
        const quoted=item.quote_id&&item.quote_participant?{key:{remoteJid:cfg.group,id:item.quote_id,participant:item.quote_participant,fromMe:false},message:{conversation:item.quote_text||''}}:undefined;
        await socket.sendMessage(cfg.group,{text:item.body},quoted?{quoted}:undefined);
        await store.delivered(item.seq);
      }
    }
  }catch{safeLog('Outgoing message pending; retrying when connection is available.');}
  finally{flushActive=false;}
}
// What the bot says when nothing was counted, by reason.
const clarifyText:Record<string,string>={
  default:'اندراج نہیں ہوا۔ براہ کرم ذکر یا سورۃ کا نام اور تعداد واضح لکھیں۔ مثال: درود پاک 100',
  needs_count:'اندراج نہیں ہوا: تعداد نہیں لکھی گئی۔ براہ کرم نام کے ساتھ تعداد لکھیں، مثلاً: درود پاک 100 یا آیت الکرسی 7',
  snapshot:'یہ مکمل فہرست ہے، اس لیے اس سے کوئی تعداد شامل نہیں کی گئی (ایسا کرنے سے گنتی دوگنی ہو جاتی)۔ براہ کرم صرف اپنی پڑھی ہوئی تعداد لکھیں، مثلاً: درود پاک 500',
  whole_list:'اندراج نہیں ہوا۔ «پوری فہرست» کا مطلب واضح کریں: صرف تمام سورتیں (مثلاً «تمام سورتیں ایک بار»)، یا ہر ذکر الگ الگ تعداد کے ساتھ لکھیں۔',
  negative:'منفی تعداد درج نہیں ہوتی۔ غلطی درست کرنے کے لیے اپنا اصل پیغام edit کریں، یا ایڈمن /set استعمال کریں۔',
};
function identities(id?:string|null){return id?[jidNormalizedUser(id)]:[];}
function participant(meta:GroupMetadata,m:WAMessage){
  const sender=new Set([...identities(m.key.participant),...identities(m.key.participantAlt)]);
  const matched=meta.participants.filter(p=>memberJids(p).some(j=>sender.has(j)));
  return matched.length===1?matched[0]:undefined;
}
async function processMessage(sock:WASocket,m:WAMessage,type:string,receivedAt:number,edit?:EditMetadata){
  const group=m.key.remoteJid,id=m.key.id;
  if(cfg.discover||group!==cfg.group||!id||m.key.fromMe||!m.key.participant)return;
  if(await store.seen(group,id))return;
  // Ignore protocol updates and historic reports; allow bounded recovery of offline deliveries.
  const content=normalizeMessageContent(m.message);if(!content||content.protocolMessage)return;
  const ext=content.extendedTextMessage;
  let text=content.conversation||ext?.text||content.imageMessage?.caption||'';
  const voice=content.audioMessage;
  if(!text&&!voice)return;
  const current=await store.current(group);
  const timestamp=Number(m.messageTimestamp||0)*1000;
  if(!acceptReceipt(type,timestamp,receivedAt,current?.seeded?current.started_at.getTime():undefined,text))return;
  if(type==='append'&&!current?.seeded)return;
  safeLog('Incoming '+(voice&&!text?'voice':'text')+' report; delivery='+type+'.');
  let actor=actorHash(jidNormalizedUser(m.key.participantAlt||m.key.participant));
  const actorAliases=[...new Set([...identities(m.key.participant),...identities(m.key.participantAlt)].map(actorHash))];
  let admin=false,action:Action;
  let roster:MemberIdentity[]|undefined;
  // Admin privileges are checked against fresh WhatsApp metadata, including LID/phone mappings.
  if(!edit&&text.trim().startsWith('/')){
    try{
      const metadata=await sock.groupMetadata(group);
      const member=participant(metadata,m);
      if(member){
        const identity=rosterMember(member,actorHash);
        if(identity){
          actor=actorHash(jidNormalizedUser(member.lid||member.id));admin=isGroupAdmin(member);
          for(const alias of identity.aliases)if(!actorAliases.includes(alias))actorAliases.push(alias);
          if(admin&&/^\/(?:members|segregation)(?:\s|$)/iu.test(text.trim())){
            const own=new Set([...identities(sock.user?.id),...identities(sock.user?.lid)]);
            roster=metadata.participants.filter(p=>!memberJids(p).some(j=>own.has(j))).map(p=>rosterMember(p,actorHash)).filter((p):p is MemberIdentity=>p!==null);
          }
        }
      }
    }catch{admin=false;}
  }
  const execute=async():Promise<Action|null>=>{
    if(edit){
      if(!current?.seeded||ext?.contextInfo?.isForwarded)return null;
      if(edit.operation==='delete')return {type:'delete',target:edit.targetId,version:edit.version};
      const custom=current.custom_items||[];
      const parsed=command(text,undefined,undefined,custom);
      if(parsed.type!=='extract')return null;
      const numericCount=countOnly(parsed.text,true);
      if(numericCount!==null)return {type:'edit',target:edit.targetId,version:edit.version,updates:[],numericCount};
      const cancelId=cancelItem(parsed.text,custom);
      if(cancelId)return {type:'edit',target:edit.targetId,version:edit.version,updates:[],cancelId};
      try{
        parsed.text=applyWeekly(parsed.text,current?.weekly_period===current?.period?current?.weekly_zikr:null);
        // A corrected list keeps the lines that are clear; unclear lines add nothing.
        if(isMemberList(parsed.text)){
          const list=await readList(parsed.text,line=>ai.extract(line,parsed.explicit,custom),custom);
          if(!hasItems(list))return {type:'edit',target:edit.targetId,version:edit.version,updates:[],invalid:true};
          return {type:'edit',target:edit.targetId,version:edit.version,updates:list.updates,newItems:list.newItems};
        }
        const extraction=await ai.extract(parsed.text,parsed.explicit,custom);
        if(extraction.intent!=='add')return {type:'edit',target:edit.targetId,version:edit.version,updates:[],invalid:true};
        return {type:'edit',target:edit.targetId,version:edit.version,updates:extraction.updates,newItems:extraction.newItems};
      }catch{return {type:'edit',target:edit.targetId,version:edit.version,updates:[],invalid:true};}
    }
    if(voice&&!text){
      // A forwarded voice note is a reading like any other (v1.1.29).
      if(!cfg.openai)return {type:'reply',text:'وائس نوٹ کی سہولت ابھی فعال نہیں۔ براہ کرم تعداد تحریر کر دیں۔'};
      // Long notes are almost always group conversation: no reply.
      if(Number(voice.seconds||0)>180||Number(voice.fileLength||0)>10*1024*1024){safeLog('Voice note over 3 minutes skipped.');return null;}
      if(!current?.seeded)return null;
      try{
        const stream=await downloadMediaMessage(m,'stream',{options:{signal:AbortSignal.timeout(30_000)}}, {logger,reuploadRequest:sock.updateMediaMessage});
        const chunks:Buffer[]=[];let size=0;
        for await (const chunk of stream){
          size+=chunk.length;if(size>10*1024*1024){stream.destroy();throw Error('Oversize');}
          chunks.push(Buffer.from(chunk));
        }
        const transcripts=await ai.transcribeTwice(Buffer.concat(chunks));
        safeLog('Voice dual transcription completed.');
        // Off by default. Turn on only while testing: voice content reaches the logs.
        if(process.env.LOG_TRANSCRIPTS==='1')console.log('Voice transcripts (debug): '+JSON.stringify(transcripts));
        const decision=await decideVoice(ai,transcripts,current.custom_items||[]);
        const extraction=decision.extraction;
        safeLog('Voice verified: '+extraction.intent+'; matched='+extraction.updates.length+'.');
        if(extraction.intent==='ignore')return null;
        if(decision.pending)return {type:'voice_pending',candidate:decision.pending};
        if(extraction.intent==='clarify')return {type:'reply',text:decision.clarification||'وائس نوٹ میں ذکر کا نام یا تعداد یقینی طور پر نہیں سمجھ آئی۔ کوئی شمار شامل نہیں ہوا۔ براہ کرم ذکر کا نام اور تعداد دونوں لکھیں۔'};
        return {type:'add',updates:extraction.updates,newItems:extraction.newItems};
      // A failed download/transcription says nothing about whether the note was
      // a report; most voice notes are conversation, so stay silent and log it.
      }catch(e){safeLog('Voice processing failed'+safeError(e)+'; no reply sent.');return null;}
    }
    // Forwarded readings are counted (v1.1.29). A forwarded command never runs:
    // a forwarded /reset or /set must not change the totals by accident.
    if(ext?.contextInfo?.isForwarded){
      if(/^\s*[\/／]/u.test(text)&&!text.trim().startsWith('/add')){safeLog('Forwarded command skipped.');return null;}
      safeLog('Forwarded message: read as a report.');
    }
    const quoted=normalizeMessageContent(ext?.contextInfo?.quotedMessage);
    const custom=current?.custom_items||[];
    const cmd=command(text,quoted?.conversation||quoted?.extendedTextMessage?.text||undefined,ext?.contextInfo?.stanzaId||undefined,custom);
    if(cmd.type!=='extract')return cmd;
    // Require a seed first. Avoid processing unrelated chat with OpenAI before initialization.
    if(!current?.seeded)return null;
    // «ہاں» / «نہیں» answers the member's own waiting list (if any).
    const answer=cmd.explicit?null:listAnswer(cmd.text);
    // "ذکر 3200" means this week's zikr, once an admin has set it with /zikr.
    // "ٹوٹل۔ 4,40,144" is the member's running total, not what they read now (group rule: ask).
    if(!cmd.explicit&&/(?:^|[\s\n])(?:ٹوٹل|ٹوٹل|total|کل تعداد|ٹوٹل۔)(?=[\s۔:=\-]|$)/iu.test(cmd.text)&&/[0-9۰-۹٠-٩]/u.test(cmd.text))
      return {type:'reply',text:'یہ آپ کی کل (ٹوٹل) تعداد لگتی ہے، اس لیے شامل نہیں کی گئی۔ براہ کرم صرف وہ تعداد بھیجیں جو آپ نے ابھی پڑھی ہے، مثلاً: استغفار 8500'};
    // A forwarded report's sender name is not a reading.
    if(!cmd.explicit)cmd.text=stripSender(cmd.text,custom);
    const weekly=current.weekly_period===current.period?current.weekly_zikr:null;
    if(!weekly&&weeklyGeneric(cmd.text))return {type:'reply',text:'کون سا ذکر؟ اس ہفتے کا ذکر ابھی مقرر نہیں ہوا۔ ذکر کا نام لکھ کر بھیجیں (مثلاً: یا سلام 3200)، یا ایڈمن /zikr یا سلام لکھ کر مقرر کریں۔'};
    cmd.text=applyWeekly(cmd.text,weekly);
    const named=cmd.explicit?null:nameOnly(cmd.text,custom,weekly);
    // Long recitations named alone ("درود تاج") are one reading; others ask how many.
    if(named&&'id' in named&&named.id&&['durood_taj','durood_tanjina','dua_jamila'].includes(named.id))return {type:'add',updates:[{id:named.id,count:1}]};
    if(named)return {type:'voice_pending',candidate:named,text:true};
    if(answer)return {type:'list_answer',answer};
    if(isMemberList(cmd.text)){
      try{
        const list=await readList(cmd.text,line=>ai.extract(line,cmd.explicit,custom),custom);
        safeLog('List read: matched='+list.updates.length+'; new='+list.newItems.length+'; skipped='+list.skipped.length+'.');
        if(!hasItems(list))return list.skipped.length?{type:'reply',text:clarifyText.default}:null;
        // A copy of the group's own totals would double them: refuse it.
        if(list.updates.length>=5&&!list.newItems.length&&list.updates.every(u=>current.counts[u.id]===u.count))
          return {type:'reply',text:'یہ گروپ کی موجودہ کل تعداد کی کاپی لگتی ہے، اس لیے اس سے کچھ شامل نہیں کیا گیا (ورنہ گنتی دوگنی ہو جاتی)۔ براہ کرم صرف اپنی پڑھی ہوئی تعداد لکھیں۔'};
        // A member's list is added straight away; deleting or editing it later still adjusts the counts.
        for(const l of list.skipped)debugUnread('list line',l);
        const note=list.skipped.length?'باقی شامل ہو گیا، لیکن یہ '+(list.skipped.length===1?'لائن':'لائنیں')+' سمجھ نہیں آئیں:\n'+list.skipped.slice(0,8).map(l=>'• '+l).join('\n')+'\nبراہ کرم انہیں نام اور تعداد کے ساتھ دوبارہ بھیجیں، مثلاً: تلبیہ 7':undefined;
        return {type:'add',updates:list.updates,newItems:list.newItems,note};
      }catch(e){safeLog('List reading failed'+safeError(e)+'.');return {type:'reply',text:'اس پیغام کا اندراج نہیں ہوا۔ براہ کرم دوبارہ بھیجیں۔'};}
    }
    const count=countOnly(cmd.text);
    if(!cmd.explicit&&count!==null){
      // With a weekly zikr set, a bare "3200" is that zikr (unless it answers a waiting voice note).
      let weeklyAdd:{updates:Delta[];newItems?:NewZikr[]}|undefined;
      if(weekly){const x=await ai.extract(weekly+' '+count,false,custom);if(x.intent==='add')weeklyAdd={updates:x.updates,newItems:x.newItems};}
      return {type:'voice_confirm',count,quotedId:ext?.contextInfo?.stanzaId||undefined,weekly:weeklyAdd,noWeekly:!weekly};
    }
    try{
      const extraction=await ai.extract(cmd.text,cmd.explicit,custom);
      safeLog('Extraction: '+extraction.intent+'; matched='+extraction.updates.length+'; new='+String(extraction.newItems?.length||0)+'.');
      if(extraction.intent==='ignore'){if(/[0-9۰-۹٠-٩]/u.test(cmd.text))debugUnread('ignored with a number',cmd.text);return extraction.reason==='snapshot'?{type:'reply',text:clarifyText.snapshot}:null;}
      if(extraction.intent==='clarify'){debugUnread('message',cmd.text);return {type:'reply',text:clarifyText[extraction.reason||'default']||clarifyText.default};}
      return {type:'add',updates:extraction.updates,newItems:extraction.newItems};
    }catch(e){safeLog('Extraction failed'+safeError(e)+'.');debugUnread('message',cmd.text);return {type:'reply',text:'اس پیغام کا اندراج نہیں ہوا۔ براہ کرم دوبارہ بھیجیں۔'};}
  };
  const result=await execute();
  if(!result){if(current?.seeded)await store.rememberIgnored(group,id,actor,actorAliases);return;}
  action=result;
  // Each committed event and its full response are persisted in a single transaction.
  const actorLabel=['add','edit','voice_pending','voice_confirm','list_pending','list_answer'].includes(action.type)?encryptMemberName(m.pushName,group,actor,secret):undefined;
  const memberReport=action.type==='members'&&admin&&roster?{roster,key:secret}:undefined;
  // Replies quote the member's report (for an edit, the original report).
  const quote={id:edit?.targetId??id,participant:m.key.participant,text:text||(voice?'🎤 وائس نوٹ':'')};
  try{await store.record({id,group,actor,admin,action,actorAliases,actorLabel,memberReport,quote,boundaryAt:weekBoundary(timestamp,receivedAt)});}
  catch(e){
    // No count has been committed if validation failed. Database errors are not misreported as success.
    if(e instanceof Error&&(['Count limit exceeded','Invalid delta','Invalid new zikr','Conflicting zikr alias','Ambiguous historical zikr records','Unknown zikr cannot be a Surah','Unknown Surah','Too many new zikr items','Custom zikr limit reached','Edit conflicts with current totals'].includes(e.message))){
      action={type:'reply',text:'تعداد درست نہیں، اندراج نہیں ہوا۔'};
      await store.record({id,group,actor,admin,action,actorAliases,quote,boundaryAt:weekBoundary(timestamp,receivedAt)});
    }else throw e;
  }
  safeLog('Event committed: '+action.type+'.');
  void flush();
}
// Resolve the upstream WhatsApp Web version for linking. A stale bundled
// version can generate a QR that the phone refuses to complete. Do not
// modify account state or retry a rejected account automatically.
let webVersion:typeof DEFAULT_CONNECTION_CONFIG.version|undefined;
let webVersionCheckedAt=0;
async function resolveWebVersion(){
  if(!webVersion||Date.now()-webVersionCheckedAt>10*60_000){
    const current=await fetchLatestWaWebVersion({signal:AbortSignal.timeout(8000)});
    webVersion=current.isLatest?current.version:DEFAULT_CONNECTION_CONFIG.version;
    webVersionCheckedAt=Date.now();
    safeLog(`WhatsApp Web version: ${webVersion.join('.')} (${current.isLatest?'live':'bundled fallback'}); bundled ${DEFAULT_CONNECTION_CONFIG.version.join('.')}`);
  }
  return webVersion;
}
async function connect(){
  if(stopping)return;
  const {state,saveCreds}=await authState(store,secret);
  const version=await resolveWebVersion();
  if(stopping)return;
  safeLog('Starting WhatsApp handshake.');
  const sock=makeWASocket({auth:state,version,logger,markOnlineOnConnect:false,syncFullHistory:false,shouldSyncHistoryMessage:()=>false,getMessage:async()=>undefined});
  socket=sock;
  let credsQueue=Promise.resolve(),pairRequested=false;
  sock.ev.on('creds.update',update=>{Object.assign(state.creds,update);credsQueue=credsQueue.then(saveCreds).catch(()=>{safeLog('Credential persistence failed; stopping to protect session.');process.exit(1);});});
  sock.ev.on('connection.update',update=>{
    if(socket!==sock||stopping)return;
    if(update.connection) safeLog('WhatsApp transport: '+update.connection);
    if(update.isNewLogin){pairing?.update('pairing');safeLog('WhatsApp server accepted device pairing; waiting for connected state.');}
    if(update.qr&&!hasPairedIdentity(state.creds)){
      if(cfg.phone&&!pairRequested){pairRequested=true;void sock.requestPairingCode(cfg.phone).then(code=>{console.log('PRIVATE WhatsApp pairing code:',code);}).catch(()=>{safeLog('Pairing-code request failed. Redeploy for a new attempt.');});}
      else if(!cfg.phone&&pairing){
        pairing.update('scan',update.qr);
        safeLog('Fresh QR available on the authenticated pairing page.');
      }else if(!cfg.phone){
        safeLog('PRIVATE WhatsApp linked-device QR (do not share logs):');
        // Single line avoids corrupting a multi-line terminal QR in the log viewer.
        console.log('PRIVATE WhatsApp QR payload:', Buffer.from(update.qr,'utf8').toString('base64'));
        qr.generate(update.qr,{small:true});
      }
    }
    if(update.connection==='open'){
      online=true;retry=0;pairing?.update('connected');safeLog('WhatsApp connected.');
      if(cfg.discover){void sock.groupFetchAllParticipating().then(groups=>{
        for(const g of Object.values(groups))console.log('GROUP:',g.subject,'|',g.id);
        safeLog('Discovery mode: message processing is disabled. Set DASTAK_GROUP_ID and turn discovery off.');
      }).catch(()=>safeLog('Unable to list groups. Add bot to group then redeploy discovery mode.'));}
      else {void drainInbox();void flush();}
    }
    if(update.connection==='close'){
      online=false;pairing?.update('reconnecting');
      const status=(update.lastDisconnect?.error as {output?:{statusCode?:number}}|undefined)?.output?.statusCode;
      safeLog('WhatsApp transport closed; status='+String(status??'unknown'));
      if(status===DisconnectReason.restartRequired&&hasPairedIdentity(state.creds)){pairing?.update('pairing');safeLog('Pairing identity retained; reconnecting after expected restart.');}
      if(status===DisconnectReason.loggedOut||status===DisconnectReason.connectionReplaced||status===DisconnectReason.forbidden){
        pairing?.update('blocked');safeLog('Session unavailable or logged out; check dedicated WhatsApp account and relink manually.');return;
      }
      const delay=Math.min(60_000,1000*2**Math.min(retry++,6));
      void credsQueue.then(()=>pause(delay)).then(()=>{if(socket===sock&&!stopping)return connect();}).catch(()=>{safeLog('Reconnect failed; restarting worker.');process.exit(1);});
    }
  });
  sock.ev.on('messages.upsert',({messages,type})=>{
    if(type!=='notify'&&type!=='append')return;
    capture(messages,type,Date.now());
  });
  sock.ev.on('messages.update',updates=>{
    if(cfg.discover||stopping)return;
    const batch:InboxInput[]=[],receivedAt=Date.now();
    for(const u of updates){
      try{const input=makeEditInboxInput(u,cfg.group,receivedAt,secret);if(input)batch.push(input);}
      catch{safeLog('Could not encode edited report.');}
    }
    persistBatch(batch);
  });
}
await store.init();
safeLog('Database schema ready.');
// Single worker lock protects WhatsApp session, queue ordering and weekly reset transactions.
const guard=await store.pool.connect();
guard.on('error',()=>{safeLog('Database worker lock lost; restarting.');process.exit(1);});
// If this worker is killed without closing its connection, Postgres must notice
// within about a minute and free the lock, so the next worker is not blocked for hours.
await guard.query('SET tcp_keepalives_idle=30; SET tcp_keepalives_interval=10; SET tcp_keepalives_count=3');
// During a deploy the old worker keeps the lock until Railway stops it, so a new
// worker waits (up to 15 minutes) instead of exiting and using up its restarts.
let locked=false;
for(let waited=0;;waited+=5){
  locked=(await guard.query('SELECT pg_try_advisory_lock(1729310101) AS locked')).rows[0].locked;
  if(locked||waited>=900)break;
  // Railway stops the old worker within a minute or two of a deploy. A holder still
  // there after 2 minutes is a session left behind by a killed worker: end it.
  if(waited===120){
    const ended=(await guard.query("SELECT count(pg_terminate_backend(l.pid))::int AS n FROM pg_locks l WHERE l.locktype='advisory' AND l.objid=1729310101 AND l.granted AND l.pid<>pg_backend_pid()")).rows[0].n;
    if(ended)safeLog('Ended a stale worker session that still held the lock.');
  }
  if(waited%60===0)safeLog('Previous worker still running; waiting for it to stop ('+waited+' s).');
  await new Promise(r=>setTimeout(r,5000));
}
if(!locked){safeLog('Another worker owns this database; do not run multiple replicas.');process.exit(1);}
safeLog('Worker lock acquired.');
// Explicit, idempotent operator-authorized relink for a test session that
// did not appear in the phone's Linked Devices list. Never reset counters.
const relinkOnce=process.env.DASTAK_RELINK_ONCE?.trim();
if(cfg.discover && relinkOnce){
  const reset=await store.tx(async c=>{
    await c.query('CREATE TABLE IF NOT EXISTS dastak_relink_events (token text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const claim=await c.query('INSERT INTO dastak_relink_events(token) VALUES($1) ON CONFLICT DO NOTHING RETURNING token',[relinkOnce]);
    if(claim.rowCount!==1)return false;
    await c.query('DELETE FROM dastak_auth');
    return true;
  });
  if(reset)safeLog('Confirmed stale test session cleared; recitation records retained.');
}
if(cfg.discover&&!cfg.phone&&process.env.PAIRING_PAGE_TOKEN){
  const expires=Date.parse(process.env.PAIRING_PAGE_EXPIRES_AT||'');
  if(expires>Date.now()){
    pairing=pairingPage(process.env.PAIRING_PAGE_TOKEN,expires,Number(process.env.PORT||8080));
    await new Promise<void>((resolve,reject)=>{pairing!.server.once('listening',resolve);pairing!.server.once('error',reject);});
    safeLog('Authenticated temporary pairing page is listening.');
  }
}
await connect();
const timer=setInterval(()=>{void drainInbox();void flush();},1000);
let autoBusy=false;
const autoTimer=setInterval(()=>{
  if(autoBusy||cfg.discover)return;autoBusy=true;
  store.autoTotal(cfg.group).then(sent=>{if(sent){safeLog('Scheduled total queued.');void flush();}}).catch(e=>safeLog('Scheduled total failed'+safeError(e)+'.')).finally(()=>{autoBusy=false;});
},30_000);
const shutdown=async()=>{
  if(stopping)return;stopping=true;online=false;clearInterval(timer);clearInterval(autoTimer);pairing?.server.close();
  await Promise.race([Promise.allSettled([ingress,drainPromise]),pause(8000)]);
  try{socket?.end(undefined);}catch{}
  guard.release();await store.pool.end();process.exit(0);
};
process.once('SIGTERM',()=>void shutdown());process.once('SIGINT',()=>void shutdown());
