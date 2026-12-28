import {confusableVerse,verseClarification} from './devotional.ts';
import pg from 'pg';
import type {PoolClient} from 'pg';
import {randomBytes} from 'node:crypto';
import {render, zeroCounts, applyDeltas, byId, entries, knownId, mergeNewZikr, resolveName, romanYaNames, MAX_COUNT, type Counts, type Delta, type CustomZikr, type NewZikr}  from './catalog.ts';
import {autoDue,describeAutoSpec,type AutoSpec} from './auto-total.ts';
import {applyVoiceCount,candidateLabel,type VoiceCandidate} from './voice.ts';
import {deltasToContribution,oldContribution,replaceContribution,type Contribution} from './edits.ts';
import {listQuestion,hasItems,knownUpdates,LIST_CONFIRM_MINUTES,type PendingList} from './list-confirm.ts';
import {buildMemberReport,renderMemberReport,encryptReport,type MemberEvent,type MemberReportOptions} from './member-reports.ts';
const {Pool}=pg;
export type Action =
  | {type:'add'; updates:Delta[]; newItems?:NewZikr[]; note?:string}
  | {type:'edit';target:string;version:number;updates:Delta[];newItems?:NewZikr[];cancelId?:string;invalid?:boolean;numericCount?:number}
  | {type:'voice_pending';candidate:VoiceCandidate;text?:boolean}
  | {type:'voice_confirm';count:number;quotedId?:string;weekly?:{updates:Delta[];newItems?:NewZikr[]};noWeekly?:boolean}
  | {type:'list_pending';list:PendingList}
  | {type:'weekly_set';label:string}
  | {type:'weekly_show'}
  | {type:'remove_line';names:string[]}
  | {type:'timer_set';spec:AutoSpec|null}
  | {type:'timer_show'}
  | {type:'replies';on:boolean}
  | {type:'list_answer';answer:'yes'|'no'}
  | {type:'delete';target:string;version:number}
  | {type:'template'}
  | {type:'seed'; counts:Counts}
  | {type:'set'; id:string; count:number}
  | {type:'undo'; target:string}
  | {type:'check'; target:string}
  | {type:'reset_request'}
  | {type:'reset_confirm'; token:string}
  | {type:'total'}
  | {type:'last'}
  | {type:'members';period:'current'|'last'}
  | {type:'reply'; text:string};
export type InboxInput={id:string;payload:string;delivery:'notify'|'append';receivedAt:number};
export type InboxRow={seq:string;message_id:string;payload:string;delivery:'notify'|'append';received_at:Date};
export type Quote={id:string;participant:string;text:string};
export type Incoming={quote?:Quote;id:string; actor:string; group:string; admin:boolean; action:Action; boundaryAt?:number; actorAliases?:string[]; actorLabel?:string; memberReport?:MemberReportOptions};
export type State={started_at:Date;group_id:string; period:number; seeded:boolean; counts:Counts; custom_items:CustomZikr[]; reset_token:string|null; reset_actor:string|null; reset_expires:Date|null; reset_period:number|null; reset_version:number|null; revision:number; weekly_zikr?:string|null; weekly_period?:number|null; quiet?:boolean; auto_total?:AutoSpec|null; auto_anchor?:Date|null; auto_last?:Date|null; auto_revision?:number|null};
export const schema=`
CREATE TABLE IF NOT EXISTS dastak_state (
 group_id text PRIMARY KEY, period integer NOT NULL DEFAULT 1, seeded boolean NOT NULL DEFAULT false,
 counts jsonb NOT NULL, revision integer NOT NULL DEFAULT 0,
 reset_token text, reset_actor text, reset_expires timestamptz, reset_period integer, reset_version integer,
 started_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE dastak_state ADD COLUMN IF NOT EXISTS custom_items jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE IF NOT EXISTS dastak_events (
 group_id text NOT NULL, message_id text NOT NULL, actor text NOT NULL, period integer NOT NULL,
 kind text NOT NULL, changes jsonb, undone boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(group_id,message_id)
);
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS contribution jsonb;
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS actor_aliases jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS last_edit_at bigint;
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS revoked boolean NOT NULL DEFAULT false;
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS pending_voice jsonb;
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS pending_until timestamptz;
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS pending_list jsonb;
ALTER TABLE dastak_state ADD COLUMN IF NOT EXISTS weekly_zikr text;
ALTER TABLE dastak_state ADD COLUMN IF NOT EXISTS quiet boolean NOT NULL DEFAULT true;
ALTER TABLE dastak_state ADD COLUMN IF NOT EXISTS auto_total jsonb;
ALTER TABLE dastak_state ADD COLUMN IF NOT EXISTS auto_anchor timestamptz;
ALTER TABLE dastak_state ADD COLUMN IF NOT EXISTS auto_last timestamptz;
ALTER TABLE dastak_state ADD COLUMN IF NOT EXISTS auto_revision integer;
ALTER TABLE dastak_state ADD COLUMN IF NOT EXISTS weekly_period integer;
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS linked_report_id text;
ALTER TABLE dastak_events ADD COLUMN IF NOT EXISTS actor_label text;
CREATE INDEX IF NOT EXISTS dastak_events_group_period ON dastak_events(group_id,period);
CREATE TABLE IF NOT EXISTS dastak_revocations(
 group_id text NOT NULL,target_id text NOT NULL,actor text NOT NULL,actor_aliases jsonb NOT NULL,period integer NOT NULL,
 PRIMARY KEY(group_id,target_id,actor)
);
CREATE TABLE IF NOT EXISTS dastak_archive (
 group_id text NOT NULL, period integer NOT NULL, counts jsonb NOT NULL,
 started_at timestamptz NOT NULL, ended_at timestamptz NOT NULL DEFAULT now(),
 reset_by text NOT NULL, PRIMARY KEY(group_id,period)
);
ALTER TABLE dastak_archive ADD COLUMN IF NOT EXISTS custom_items jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE IF NOT EXISTS dastak_outbox (
 seq bigserial PRIMARY KEY, group_id text NOT NULL, message_id text NOT NULL,
 body text NOT NULL, delivered_at timestamptz, attempts integer NOT NULL DEFAULT 0,
 UNIQUE(group_id,message_id)
);
ALTER TABLE dastak_outbox ADD COLUMN IF NOT EXISTS recipient_actor text;
ALTER TABLE dastak_outbox ADD COLUMN IF NOT EXISTS discarded_at timestamptz;
ALTER TABLE dastak_outbox ADD COLUMN IF NOT EXISTS quote_id text;
ALTER TABLE dastak_outbox ADD COLUMN IF NOT EXISTS quote_participant text;
ALTER TABLE dastak_outbox ADD COLUMN IF NOT EXISTS quote_text text;
CREATE TABLE IF NOT EXISTS dastak_inbox (
 seq bigserial PRIMARY KEY, group_id text NOT NULL, message_id text NOT NULL,
 payload text NOT NULL, delivery text NOT NULL CHECK(delivery IN ('notify','append')),
 received_at timestamptz NOT NULL, UNIQUE(group_id,message_id)
);
CREATE INDEX IF NOT EXISTS dastak_inbox_group_seq ON dastak_inbox(group_id,seq);
ALTER TABLE dastak_inbox ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS dastak_inbox_dead (
 group_id text NOT NULL, message_id text NOT NULL, payload text NOT NULL, delivery text NOT NULL,
 received_at timestamptz NOT NULL, attempts integer NOT NULL, failed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(group_id,message_id)
);
CREATE TABLE IF NOT EXISTS dastak_auth (
 kind text NOT NULL,key_id text NOT NULL, value text NOT NULL, PRIMARY KEY(kind,key_id)
);
`;
export type ReplyMode='full'|'receipt';
const groupedIds=new Set(entries.filter(e=>e.grouped).map(e=>e.id));
function shownCount(id:string,n:number|null|undefined){return n===null||n===undefined?'':groupedIds.has(id)?n.toLocaleString('en-IN'):String(n);}
function itemLabel(id:string,custom:CustomZikr[]){return byId.get(id)?.prefix.replace(/[=۔]+\s*$/u,'').trim()||custom.find(z=>z.id===id)?.label||id;}
// One short line per changed item instead of the whole 143-line list.
// The week's zikr and its total, sent as its own message after every full total.
export function weeklyTotalText(s:State,custom:CustomZikr[]):string|null{
  if(!s.weekly_zikr||s.weekly_period!==s.period)return null;
  const id=resolveName(s.weekly_zikr,custom);
  const count=id?((s.counts as Record<string,number>)[id]??0):0;
  return '📿 *اس ہفتے کا ذکر*\n'+(id?itemLabel(id,custom):s.weekly_zikr)+': *'+(id?shownCount(id,count):'0')+'*';
}
export function receiptText(title:string,before:Counts,after:Counts,custom:CustomZikr[]):string{
  const ids=Object.keys(after).filter(id=>after[id]!==before[id]);
  const delta=(id:string)=>(after[id]??0)-(before[id]??0);
  const n=(v:number)=>Math.abs(v).toLocaleString('en-IN');
  // A member's own reading: a short thanks and the numbers. Admin corrections stay plain.
  if(title.startsWith('✅')&&ids.length&&ids.every(id=>delta(id)>0)){
    if(ids.length===1){const id=ids[0];return 'جزاک اللہ خیراً 🌸\n'+itemLabel(id,custom)+' *+'+n(delta(id))+'*\nمجموعہ: *'+shownCount(id,after[id])+'*';}
    const lines=ids.map(id=>itemLabel(id,custom)+' *+'+n(delta(id))+'* (مجموعہ: '+shownCount(id,after[id])+')');
    const shown=lines.length>8?[...lines.slice(0,6),'… اور '+(lines.length-6)+' مزید']:lines;
    return 'جزاک اللہ خیراً 🌸\n'+shown.join('\n');
  }
  const lines=ids.map(id=>itemLabel(id,custom)+' '+(delta(id)>=0?'+':'−')+n(delta(id))+' (کل: '+shownCount(id,after[id])+')');
  const shown=lines.length>8?[...lines.slice(0,6),'… اور '+(lines.length-6)+' مزید']:lines;
  return title+'\n'+(shown.length?shown.join('\n'):'کوئی تعداد تبدیل نہیں ہوئی۔')+'\nمکمل فہرست: /total';
}
export class Store{
  pool:pg.Pool;replyMode:ReplyMode;
  constructor(url:string,options:{replyMode?:ReplyMode}={}){this.pool=new Pool({connectionString:url,max:8,connectionTimeoutMillis:12000,keepAlive:true,keepAliveInitialDelayMillis:10000});this.replyMode=options.replyMode??'full';}
  async init(){await this.pool.query(schema);}
  async tx<T>(fn:(c:PoolClient)=>Promise<T>):Promise<T>{
    const c=await this.pool.connect();try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
  }
  // Sends the group total when a scheduled time has come, skipping it if nothing changed since the last one.
  async autoTotal(group:string,now=new Date()):Promise<boolean>{
    return this.tx(async c=>{
      const s=(await c.query<State>('SELECT * FROM dastak_state WHERE group_id=$1 FOR UPDATE',[group])).rows[0];
      if(!s?.seeded||!s.auto_total||!s.auto_anchor)return false;
      if(!autoDue(s.auto_total,s.auto_anchor,s.auto_last??null,now))return false;
      await c.query('UPDATE dastak_state SET auto_last=$2,auto_revision=revision WHERE group_id=$1',[group,now]);
      if(s.auto_revision!==null&&s.auto_revision!==undefined&&s.auto_revision===s.revision)return false;
      await c.query('INSERT INTO dastak_outbox(group_id,message_id,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[group,'auto:'+now.toISOString(),render(s.counts,s.custom_items||[])]);
      const weeklyText=weeklyTotalText(s,s.custom_items||[]);
      if(weeklyText)await c.query('INSERT INTO dastak_outbox(group_id,message_id,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[group,'auto:'+now.toISOString()+':weekly',weeklyText]);
      return true;
    });
  }
  async queueMessages(group:string,batch:InboxInput[]){
    return this.tx(async c=>{
      let inserted=0;
      for(const m of batch){
        const result=await c.query(`INSERT INTO dastak_inbox(group_id,message_id,payload,delivery,received_at)
           SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS
             (SELECT 1 FROM dastak_events WHERE group_id=$1 AND message_id=$2)
           ON CONFLICT(group_id,message_id) DO NOTHING`,[group,m.id,m.payload,m.delivery,new Date(m.receivedAt)]);
        inserted+=result.rowCount||0;
      }
      return inserted;
    });
  }
  async nextInbox(group:string){
    return (await this.pool.query<InboxRow>('SELECT seq,message_id,payload,delivery,received_at FROM dastak_inbox WHERE group_id=$1 ORDER BY seq LIMIT 1',[group])).rows[0];
  }
  async finishInbox(group:string,seq:string){
    await this.pool.query('DELETE FROM dastak_inbox WHERE group_id=$1 AND seq=$2',[group,seq]);
  }
  async seen(group:string,id:string){return (await this.pool.query('SELECT 1 FROM dastak_events WHERE group_id=$1 AND message_id=$2',[group,id])).rowCount!==0;}
  async rememberIgnored(group:string,id:string,actor:string,aliases:string[]=[]){
    await this.pool.query("INSERT INTO dastak_events(group_id,message_id,actor,period,kind,actor_aliases) SELECT $1,$2,$3,period,'ignore',$4::jsonb FROM dastak_state WHERE group_id=$1 AND seeded ON CONFLICT DO NOTHING",[group,id,actor,JSON.stringify(aliases)]);
  }
  async current(group:string){return (await this.pool.query<State>('SELECT * FROM dastak_state WHERE group_id=$1',[group])).rows[0];}
  async record(m:Incoming){
    const store=this;
    return this.tx(async c=>{
      await c.query('INSERT INTO dastak_state(group_id,counts) VALUES($1,$2) ON CONFLICT DO NOTHING',[m.group,JSON.stringify(zeroCounts())]);
      const s=(await c.query<State>('SELECT * FROM dastak_state WHERE group_id=$1 FOR UPDATE',[m.group])).rows[0];
      const inserted=await c.query('INSERT INTO dastak_events(group_id,message_id,actor,period,kind,actor_aliases,actor_label) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING message_id',[m.group,m.id,m.actor,s.period,m.action.type,JSON.stringify(m.actorAliases||[]),m.actorLabel||null]);
      if(!inserted.rowCount)return;
      let reply:string|null=null,weeklyTotalFor:string|null=null;
      let changes:Record<string,{before:number|null;after:number|null}>|null=null;
      const a=m.action;
      let custom=s.custom_items||[];
      const requireAdmin=['remove_line','timer_set','replies','weekly_set','template','seed','set','check','undo','reset_request','reset_confirm','members'].includes(a.type);
      const boundary=new Date(Math.min(m.boundaryAt??Date.now(),Date.now()));
      const actors=[...new Set([m.actor,...(m.actorAliases||[])])];
      async function isRevokedBeforeReceipt(id:string){
        const rows=(await c.query('SELECT actor,actor_aliases FROM dastak_revocations WHERE group_id=$1 AND target_id=$2 AND period=$3',[m.group,id,s.period])).rows;
        return rows.some(t=>[t.actor,...(t.actor_aliases||[])].some((id:string)=>actors.includes(id)));
      }
      // A pending /reset is no longer cancelled by members' reports: reports that
      // arrive between /reset and /reset CODE belong to the week being closed.
      async function updateCounts(counts:Counts,seeded=s.seeded){
        // A removed line that someone reads again comes back to the list.
        custom=custom.map(x=>x.hidden&&(counts[x.id]??0)>(s.counts[x.id]??0)?{id:x.id,label:x.label,aliases:x.aliases}:x);
        await c.query('UPDATE dastak_state SET counts=$2, seeded=$3, custom_items=$4, revision=revision+1 WHERE group_id=$1',[m.group,JSON.stringify(counts),seeded,JSON.stringify(custom)]);
        return render(counts,custom);
      }
      const replyMode=store.replyMode;
      async function commit(counts:Counts,title:string){
        const full=await updateCounts(counts);
        // Quiet mode (the default): a member's own reading is counted without a reply.
        if(s.quiet!==false&&/^(?:✅|✏️|🗑️)/u.test(title))return null;
        return replyMode==='full'?full:receiptText(title,s.counts,counts,custom);
      }
      if(requireAdmin&&!m.admin)reply='یہ کمانڈ صرف گروپ ایڈمن استعمال کر سکتے ہیں۔';
      else if(a.type==='reply')reply=a.text;
      else if(a.type==='template')reply=render(zeroCounts(custom),custom);
      else if(a.type==='weekly_set'){
        // Set for this week only; the weekly reset starts a new period, so it is chosen again.
        await c.query('UPDATE dastak_state SET weekly_zikr=$2,weekly_period=$3 WHERE group_id=$1',[m.group,a.label||null,a.label?s.period:null]);
        const known=a.label?resolveName(a.label,custom):null;
        reply=a.label?'✅ اس ہفتے کا ذکر: *'+a.label+'*'+(known?'':' _(فہرست میں نئی لائن بنے گی)_')+'\nاب «ذکر 3200» یا «zikr 3200» جیسی رپورٹ اسی ذکر میں شامل ہوگی۔':'اس ہفتے کا ذکر ہٹا دیا گیا۔';
      }
      else if(a.type==='timer_set'){
        await c.query('UPDATE dastak_state SET auto_total=$2,auto_anchor=now(),auto_last=NULL,auto_revision=NULL WHERE group_id=$1',[m.group,a.spec?JSON.stringify(a.spec):null]);
        reply=a.spec?'⏰ گروپ کی کل تعداد اب '+describeAutoSpec(a.spec)+' خود بھیجی جائے گی۔\nبند کرنے کے لیے: /timer off':'⏰ خودکار کل تعداد بند کر دی گئی۔ ایڈمن جب چاہیں /total بھیج سکتے ہیں۔';
      }
      else if(a.type==='timer_show'){
        reply=s.auto_total?'⏰ کل تعداد '+describeAutoSpec(s.auto_total)+' خود بھیجی جاتی ہے۔':'⏰ خودکار کل تعداد ابھی مقرر نہیں۔ ایڈمن لکھیں: /timer 9pm یا /timer 6h';
      }
      else if(a.type==='replies'){
        await c.query('UPDATE dastak_state SET quiet=$2 WHERE group_id=$1',[m.group,!a.on]);
        reply=a.on?'ہر اندراج پر جواب دوبارہ آن کر دیا گیا۔':'ٹھیک ہے، اب اندراج خاموشی سے ہوگا۔ کل تعداد: /total';
      }
      else if(a.type==='remove_line'){
        // Only lines that members' messages added can be removed; the fixed list stays.
        const lines:string[]=[];let changed=false;
        for(const name of a.names){
          const roman=romanYaNames(name+' 1');
          const id=resolveName(name,custom)??(roman?resolveName(roman.urdu.replace(/\s*1$/u,''),custom):undefined);
          const item=id?custom.find(x=>x.id===id):undefined;
          if(!id){lines.push('«'+name+'» فہرست میں نہیں ملی۔');continue;}
          if(!item){lines.push('«'+itemLabel(id,custom)+'» مستقل فہرست کا حصہ ہے، اسے ہٹایا نہیں جا سکتا۔');continue;}
          if(item.hidden){lines.push('«'+item.label+'» پہلے ہی ہٹائی جا چکی ہے۔');continue;}
          const n=(s.counts as Record<string,number>)[id]??0;
          custom=custom.map(x=>x.id===id?{...x,hidden:true}:x);changed=true;
          lines.push('🗑️ «'+item.label+'» فہرست سے ہٹا دی گئی'+(n?' (اس ہفتے اس کی تعداد '+n.toLocaleString('en-IN')+' تھی، جو اب ٹوٹل میں نہیں دکھے گی)':'')+'۔');
        }
        if(changed)await c.query('UPDATE dastak_state SET custom_items=$2, revision=revision+1 WHERE group_id=$1',[m.group,JSON.stringify(custom)]);
        reply=lines.join('\n')+(changed?'\nاگر کوئی اسے دوبارہ پڑھ کر بھیجے تو لائن واپس آ جائے گی۔':'');
      }
      else if(a.type==='weekly_show'){
        reply=s.weekly_zikr&&s.weekly_period===s.period?'📿 اس ہفتے کا ذکر: *'+s.weekly_zikr+'*\n«ذکر 3200» اسی میں شامل ہوتا ہے۔':'اس ہفتے کا ذکر ابھی مقرر نہیں ہوا۔ ایڈمن لکھیں: /zikr یا سلام'; 
      }
      else if(a.type==='seed'){
        if(s.seeded)reply='ریکارڈ پہلے سے شروع ہے۔ تبدیلی کے لیے /set استعمال کریں۔';
        else {render(a.counts);reply=await updateCounts(a.counts,true);await c.query('UPDATE dastak_state SET started_at=$2 WHERE group_id=$1',[m.group,boundary]);}
      }
      else if(!s.seeded)reply='ابتدائی ریکارڈ ابھی درج نہیں ہوا۔ ایڈمن /template اور /seed استعمال کریں۔';
      else if(a.type==='voice_pending'){
        if(await isRevokedBeforeReceipt(m.id)){
          await c.query("UPDATE dastak_events SET kind='ignore',revoked=true,contribution='{}'::jsonb WHERE group_id=$1 AND message_id=$2",[m.group,m.id]);return;
        }
        // Only the name is retained, not audio or transcripts. Expire after five minutes.
        if(applyVoiceCount(a.candidate,1,custom).intent!=='add')throw Error('Invalid new zikr');
        // The five minutes start when the bot asks, not when the voice note was
        // sent, so a transcription backlog cannot use up the member's time.
        await c.query("UPDATE dastak_events SET kind='reply',pending_voice=$3,pending_until=$4 WHERE group_id=$1 AND message_id=$2",[m.group,m.id,JSON.stringify(a.candidate),new Date(Math.max(Date.now(),boundary.getTime())+5*60_000)]);
        reply=a.text?'«'+candidateLabel(a.candidate,custom)+'» کتنی بار پڑھا؟ 5 منٹ کے اندر صرف تعداد لکھ دیں، مثلاً: 100':'کیا آپ نے «'+candidateLabel(a.candidate,custom)+'» پڑھا ہے؟ اگر یہ ذکر درست ہے تو تصدیق کے لیے 5 منٹ کے اندر صرف درست تعداد لکھیں۔ اگر ذکر مختلف ہے تو درست نام اور تعداد دونوں لکھیں۔ ابھی کوئی شمار شامل نہیں ہوا۔';
      }
      else if(a.type==='voice_confirm'){
        // Bare numbers are valid only for the sender's immediately preceding
        // unresolved voice report. Other members' traffic cannot consume it.
        // The member's latest *pending voice* is found even if they sent "جی" or
        // another chat message in between. A later report of their own (text or
        // another voice note) supersedes it.
        const pending=(await c.query("SELECT * FROM dastak_events WHERE group_id=$1 AND period=$2 AND message_id<>$3 AND (actor=ANY($4::text[]) OR actor_aliases ?| $4::text[]) AND pending_voice IS NOT NULL AND NOT revoked AND NOT undone ORDER BY created_at DESC LIMIT 1",[m.group,s.period,m.id,actors])).rows[0];
        const superseded=pending?(await c.query("SELECT 1 FROM dastak_events WHERE group_id=$1 AND period=$2 AND message_id<>$3 AND (actor=ANY($4::text[]) OR actor_aliases ?| $4::text[]) AND kind='add' AND created_at>$5 LIMIT 1",[m.group,s.period,m.id,actors,pending.created_at])).rowCount:0;
        const revokedEarly=await isRevokedBeforeReceipt(m.id);
        if((!pending||superseded)&&!revokedEarly&&a.weekly){
          // No voice note is waiting for a count: a bare number is this week's zikr.
          const merged=mergeNewZikr(custom,a.weekly.newItems||[]);custom=merged.custom;
          const updates=[...a.weekly.updates,...merged.updates];
          const base={...s.counts};for(const item of custom)if(base[item.id]===undefined)base[item.id]=0;
          const next=applyDeltas(base,updates,custom);
          await c.query("UPDATE dastak_events SET kind='add',contribution=$3 WHERE group_id=$1 AND message_id=$2",[m.group,m.id,JSON.stringify(deltasToContribution(updates))]);
          changes={};for(const id of Object.keys(next))if(next[id]!==s.counts[id])changes[id]={before:s.counts[id]??(id.startsWith('custom_')?0:null),after:next[id]};
          reply=await commit(next,'✅ اندراج ہو گیا');
        }
        else if(!pending||superseded||revokedEarly){
          // An isolated number must not be interpreted as a new recitation.
          // Keep it as plain chat so the member can still edit it into a
          // full report ("1000" → "استغفار 1000").
          if(a.noWeekly&&!revokedEarly){
            // Nothing says which zikr this number is for: ask, rather than lose it silently.
            await c.query("UPDATE dastak_events SET kind='reply' WHERE group_id=$1 AND message_id=$2",[m.group,m.id]);
            reply='یہ تعداد ('+a.count.toLocaleString('en-IN')+') کس ذکر کی ہے؟ اس ہفتے کا ذکر ابھی مقرر نہیں ہوا، اس لیے یہ شامل نہیں ہوئی۔ براہ کرم نام کے ساتھ بھیجیں، مثلاً: یا سلام '+a.count+'\nایڈمن: /zikr یا سلام';
          }else{
          await c.query("UPDATE dastak_events SET kind='ignore' WHERE group_id=$1 AND message_id=$2 AND kind='voice_confirm'",[m.group,m.id]);
          return;
          }
        }
        else if(!pending.pending_until||pending.pending_until.getTime()<boundary.getTime()){
          await c.query('UPDATE dastak_events SET pending_voice=NULL,pending_until=NULL WHERE group_id=$1 AND message_id=$2',[m.group,pending.message_id]);
          // Explain only a recent expiry; a number days later is just chat.
          if(pending.pending_until&&pending.pending_until.getTime()>boundary.getTime()-30*60_000)reply='تصدیق کا وقت (5 منٹ) ختم ہو گیا، اس لیے یہ تعداد شامل نہیں ہوئی۔ براہ کرم ذکر کا نام اور تعداد دونوں لکھ کر بھیجیں، مثلاً: درود پاک 100';
        }
        else if(confusableVerse(candidateLabel(pending.pending_voice,custom))){
          await c.query('UPDATE dastak_events SET pending_voice=NULL,pending_until=NULL WHERE group_id=$1 AND message_id=$2',[m.group,pending.message_id]);
          reply=verseClarification;
        }else if(a.quotedId&&a.quotedId!==pending.message_id){
          // Replying to something other than the voice itself is not sufficient
          // to select a different pending report (unquoted next answer is fine).
          reply='براہ کرم اصل وائس نوٹ کا جواب دیں یا ذکر اور تعداد دونوں لکھیں۔';
        }else{
          const extraction=applyVoiceCount(pending.pending_voice,a.count,custom);
          if(extraction.intent!=='add')throw Error('Invalid delta');
          const merged=mergeNewZikr(custom,extraction.newItems||[]);custom=merged.custom;
          const updates=[...extraction.updates,...merged.updates];
          const base={...s.counts};for(const item of custom)if(base[item.id]===undefined)base[item.id]=0;
          const next=applyDeltas(base,updates,custom);const originalChanges:Record<string,{before:number|null;after:number|null}>={};
          for(const id of Object.keys(next))if(next[id]!==s.counts[id])originalChanges[id]={before:s.counts[id]??(id.startsWith('custom_')?0:null),after:next[id]};
          // The numeric answer and voice refer to one report. Store that
          // contribution on the voice and link the answer for later edits/deletes.
          await c.query("UPDATE dastak_events SET kind='add',contribution=$3,changes=$4,pending_voice=NULL,pending_until=NULL WHERE group_id=$1 AND message_id=$2",[m.group,pending.message_id,JSON.stringify(deltasToContribution(updates)),JSON.stringify(originalChanges)]);
          await c.query('UPDATE dastak_events SET linked_report_id=$3 WHERE group_id=$1 AND message_id=$2',[m.group,m.id,pending.message_id]);
          reply=await commit(next,'✅ وائس نوٹ کا اندراج ہو گیا');
        }
      }
      else if(a.type==='list_pending'){
        if(await isRevokedBeforeReceipt(m.id)){
          await c.query("UPDATE dastak_events SET kind='ignore',revoked=true,contribution='{}'::jsonb WHERE group_id=$1 AND message_id=$2",[m.group,m.id]);return;
        }
        if(!hasItems(a.list)||!knownUpdates(a.list,custom))throw Error('Invalid delta');
        // A copy of the group's own totals would double them: refuse it outright.
        if(a.list.updates.length>=5&&!a.list.newItems.length&&a.list.updates.every(u=>s.counts[u.id]===u.count)){
          await c.query("UPDATE dastak_events SET kind='reply' WHERE group_id=$1 AND message_id=$2",[m.group,m.id]);
          reply='یہ گروپ کی موجودہ کل تعداد کی کاپی لگتی ہے، اس لیے اس سے کچھ شامل نہیں کیا گیا (ورنہ گنتی دوگنی ہو جاتی)۔ براہ کرم صرف اپنی پڑھی ہوئی تعداد لکھیں۔';
        }else{
        // Only the member's newest list waits for an answer.
        await c.query("UPDATE dastak_events SET pending_list=NULL,pending_until=NULL WHERE group_id=$1 AND period=$2 AND message_id<>$3 AND (actor=ANY($4::text[]) OR actor_aliases ?| $4::text[]) AND pending_list IS NOT NULL",[m.group,s.period,m.id,actors]);
        await c.query("UPDATE dastak_events SET kind='reply',pending_list=$3,pending_until=$4 WHERE group_id=$1 AND message_id=$2",[m.group,m.id,JSON.stringify(a.list),new Date(Math.max(Date.now(),boundary.getTime())+LIST_CONFIRM_MINUTES*60_000)]);
        reply=listQuestion(a.list,custom,a.list.full);
        }
      }
      else if(a.type==='list_answer'){
        // «ہاں» / «نہیں» answers only the same member's own unanswered list.
        const pending=(await c.query("SELECT * FROM dastak_events WHERE group_id=$1 AND period=$2 AND message_id<>$3 AND (actor=ANY($4::text[]) OR actor_aliases ?| $4::text[]) AND pending_list IS NOT NULL AND NOT revoked AND NOT undone ORDER BY created_at DESC LIMIT 1",[m.group,s.period,m.id,actors])).rows[0];
        if(!pending){
          // Without a waiting list, «جی» or «ok» is ordinary chat.
          await c.query("UPDATE dastak_events SET kind='ignore' WHERE group_id=$1 AND message_id=$2",[m.group,m.id]);return;
        }
        if(!pending.pending_until||pending.pending_until.getTime()<boundary.getTime()){
          await c.query('UPDATE dastak_events SET pending_list=NULL,pending_until=NULL WHERE group_id=$1 AND message_id=$2',[m.group,pending.message_id]);
          if(a.answer==='yes'&&pending.pending_until&&pending.pending_until.getTime()>boundary.getTime()-60*60_000)reply='فہرست کی تصدیق کا وقت ('+LIST_CONFIRM_MINUTES+' منٹ) ختم ہو گیا، اس لیے یہ شامل نہیں ہوئی۔ براہ کرم فہرست دوبارہ بھیجیں۔';
          else await c.query("UPDATE dastak_events SET kind='ignore' WHERE group_id=$1 AND message_id=$2",[m.group,m.id]);
        }else if(a.answer==='no'){
          await c.query('UPDATE dastak_events SET pending_list=NULL,pending_until=NULL WHERE group_id=$1 AND message_id=$2',[m.group,pending.message_id]);
          reply='ٹھیک ہے، یہ فہرست شامل نہیں کی گئی۔';
        }else{
          const list=pending.pending_list as PendingList;
          const merged=mergeNewZikr(custom,list.newItems||[]);custom=merged.custom;
          const updates=[...list.updates,...merged.updates];
          const base={...s.counts};for(const item of custom)if(base[item.id]===undefined)base[item.id]=0;
          const next=applyDeltas(base,updates,custom);const originalChanges:Record<string,{before:number|null;after:number|null}>={};
          for(const id of Object.keys(next))if(next[id]!==s.counts[id])originalChanges[id]={before:s.counts[id]??(id.startsWith('custom_')?0:null),after:next[id]};
          // The list message itself carries the contribution, so deleting or
          // undoing the list later takes back exactly these counts.
          await c.query("UPDATE dastak_events SET kind='add',contribution=$3,changes=$4,pending_list=NULL,pending_until=NULL WHERE group_id=$1 AND message_id=$2",[m.group,pending.message_id,JSON.stringify(deltasToContribution(updates)),JSON.stringify(originalChanges)]);
          await c.query('UPDATE dastak_events SET linked_report_id=$3 WHERE group_id=$1 AND message_id=$2',[m.group,m.id,pending.message_id]);
          reply=await commit(next,'✅ فہرست کا اندراج ہو گیا');
        }
      }
      else if(a.type==='check'){
        const event=(await c.query('SELECT e.kind,e.changes,e.period,e.undone,e.contribution,e.last_edit_at,e.revoked FROM dastak_events requested JOIN dastak_events e ON e.group_id=requested.group_id AND e.message_id=COALESCE(requested.linked_report_id,requested.message_id) WHERE requested.group_id=$1 AND requested.message_id=$2',[m.group,a.target])).rows[0];
        if(!event){
          const pending=(await c.query('SELECT 1 FROM dastak_inbox WHERE group_id=$1 AND message_id=$2',[m.group,a.target])).rowCount;
          reply=pending?'یہ رپورٹ ابھی قطار میں ہے۔':'اس رپورٹ کا کوئی محفوظ اندراج نہیں ملا۔ پہلے /total سے موجودہ تعداد دیکھیں۔';
        }else{
          const header='اندراج کی جانچ — ہفتہ '+event.period+(event.revoked?' (پیغام حذف ہوا)':event.undone?' (واپس لیا گیا)':'');
          const changes=Object.entries(event.contribution!==null&&event.contribution!==undefined?Object.fromEntries(Object.entries(event.contribution).map(([id,count])=>[id,{before:0,after:count}])):event.changes||{}) as [string,{before:number|null;after:number|null}][];
          const details=changes.map(([id,v])=>{
            const label=byId.get(id)?.prefix.replace(/[=۔]+\s*$/u,'').trim()||custom.find(z=>z.id===id)?.label||id;
            const delta=(v.after??0)-(v.before??0);
            return label+': '+(delta>=0?'+':'')+delta+' ('+(v.before??0)+' → '+(v.after??0)+')';
          });
          reply=header+'\n'+(details.length?details.join('\n'):'کوئی تعداد شامل یا تبدیل نہیں ہوئی۔');
        }
      }
      else if(a.type==='members'){
        // Only the authenticated requesting admin can receive this report.
        // Actor identities and current names are resolved by WhatsApp metadata;
        // seed/set totals remain explicitly unattributed.
        if(!m.memberReport)reply='رپورٹ کے لیے ایڈمن کی شناخت دستیاب نہیں۔ دوبارہ کوشش کریں۔';
        else{
          let period=s.period,totals=s.counts,items=custom,start=s.started_at,end=new Date(Math.max(boundary.getTime(),s.started_at.getTime()));
          let available=true;
          if(a.period==='last'){
            const previous=(await c.query('SELECT period,counts,custom_items,started_at,ended_at FROM dastak_archive WHERE group_id=$1 ORDER BY period DESC LIMIT 1',[m.group])).rows[0];
            if(!previous){available=false;reply='ابھی کسی سابقہ نشست کا ریکارڈ محفوظ نہیں ہوا۔';}
            else{period=previous.period;totals=previous.counts;items=previous.custom_items||[];start=previous.started_at;end=previous.ended_at;}
          }
          if(available){
            const events=(await c.query<MemberEvent>("SELECT actor,actor_aliases,actor_label,kind,changes,contribution,revoked,undone,linked_report_id FROM dastak_events WHERE group_id=$1 AND period=$2 AND (contribution IS NOT NULL OR kind='add' OR actor_label IS NOT NULL) ORDER BY created_at,message_id",[m.group,period])).rows;
            const report=buildMemberReport(events,m.memberReport.roster,totals,items,m.group,m.memberReport.key,a.period==='current');
            const pages=renderMemberReport(report,items,period,start,end,a.period==='last');
            for(let i=0;i<pages.length;i++){
              const messageId='private_member_report:'+m.id+':'+i;
              const body=encryptReport(pages[i],m.group,messageId,m.actor,m.memberReport.key);
              await c.query('INSERT INTO dastak_outbox(group_id,message_id,body,recipient_actor) VALUES($1,$2,$3,$4)',[m.group,messageId,body,m.actor]);
            }
            // The ordinary group acknowledgement contains no member counts.
            reply='ممبر وار رپورٹ تیار ہے۔ صرف درخواست دینے والے ایڈمن کی نجی چیٹ میں ارسال کی جائے گی۔';
          }
        }
      }
      else if(a.type==='total'){
        // The full list is long; one copy every 2 minutes is enough for members.
        const recent=m.admin?0:(await c.query("SELECT 1 FROM dastak_events WHERE group_id=$1 AND kind='total' AND message_id<>$2 AND created_at>now()-interval '2 minutes' LIMIT 1",[m.group,m.id])).rowCount;
        reply=recent?'مکمل فہرست ابھی اوپر بھیجی گئی ہے۔ دو منٹ بعد دوبارہ /total بھیجیں۔':render(s.counts,custom);
        if(!recent)weeklyTotalFor=weeklyTotalText(s,custom);
      }
      else if(a.type==='last'){
        const archived=(await c.query('SELECT counts,custom_items,ended_at FROM dastak_archive WHERE group_id=$1 ORDER BY period DESC LIMIT 1',[m.group])).rows[0];
        reply=archived?'پچھلی نشست کا ریکارڈ:\n\n'+render(archived.counts,archived.custom_items||[]):'ابھی کسی نشست کا ریکارڈ محفوظ نہیں ہوا۔';
      }
      else if(a.type==='edit'||a.type==='delete'){
        const requested=(await c.query('SELECT * FROM dastak_events WHERE group_id=$1 AND message_id=$2',[m.group,a.target])).rows[0];
        const target=requested?.linked_report_id?(await c.query('SELECT * FROM dastak_events WHERE group_id=$1 AND message_id=$2',[m.group,requested.linked_report_id])).rows[0]:requested;
        const targetId=target?.message_id??a.target;
        if(a.type==='delete'&&!target){
          // Revoke can arrive before its original report; retain a sender-bound
          // tombstone so a late original does not count a deleted reading.
          await c.query('INSERT INTO dastak_revocations(group_id,target_id,actor,actor_aliases,period) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[m.group,a.target,m.actor,JSON.stringify(m.actorAliases||[]),s.period]);
        }else if(!target||target.period!==s.period||target.undone||!['add','ignore','reply','voice_confirm'].includes(target.kind)||![target.actor,...(target.actor_aliases||[])].some((id:string)=>actors.includes(id))){
          if(a.type==='edit'||target?.kind==='add')reply='اصل رپورٹ موجودہ نشست میں قابلِ ترمیم نہیں؛ کوئی تعداد تبدیل نہیں ہوئی۔ ایڈمن سے رابطہ کریں۔';
        }else if(target.revoked){/* A deleted report is terminal. */}
        else if(target.pending_list){
          await c.query('UPDATE dastak_events SET pending_list=NULL,pending_until=NULL,revoked=$3,last_edit_at=$4 WHERE group_id=$1 AND message_id=$2',[m.group,targetId,a.type==='delete',a.type==='edit'?a.version:target.last_edit_at]);
          if(a.type==='edit')reply='فہرست میں ترمیم ہوئی، اس لیے پچھلی تصدیق منسوخ ہو گئی اور کچھ شامل نہیں ہوا۔ براہ کرم درست فہرست نئے پیغام میں بھیجیں۔';
        }
        else if(a.type==='edit'&&Number(target.last_edit_at||0)>a.version){/* Out-of-order stale edit; no mutation. */}
        else if(a.type==='edit'&&(a.invalid||a.numericCount!==undefined&&!requested?.linked_report_id)){
          await c.query('UPDATE dastak_events SET last_edit_at=$3 WHERE group_id=$1 AND message_id=$2',[m.group,targetId,a.version]);
          reply='ترمیم واضح نہیں؛ سابقہ تعداد میں تبدیلی نہیں ہوئی۔ براہ کرم صحیح ذکر اور تعداد لکھ کر اصل پیغام دوبارہ edit کریں۔';
        }else {
          const previous:Contribution=target.contribution??(target.kind==='add'?oldContribution(target.changes):{});
          // An absolute correction can invalidate individual historical contributions.
          const changed=Object.keys(previous);
          const conflicts=changed.length?(await c.query("SELECT 1 FROM dastak_events WHERE group_id=$1 AND period=$2 AND kind IN ('set','undo') AND changes ?| $3::text[] AND created_at >= $4 LIMIT 1",[m.group,s.period,changed,target.created_at])).rowCount:0;
          if(conflicts||a.type==='edit'&&a.cancelId&&(changed.length!==1||changed[0]!==a.cancelId))reply='اصل ریکارڈ میں ایڈمن کی تبدیلی یا مختلف ذکر ہے؛ کوئی تعداد تبدیل نہیں ہوئی۔ /set استعمال کریں۔';
          else{
            const merged=mergeNewZikr(custom,a.type==='edit'?a.newItems||[]:[]);
            let updates=[...(a.type==='edit'?a.updates:[]),...merged.updates];
            if(a.type==='edit'&&a.numericCount!==undefined){
              if(changed.length!==1||!requested?.linked_report_id||!Number.isSafeInteger(a.numericCount)||a.numericCount<0||a.numericCount>MAX_COUNT)throw Error('Invalid delta');
              updates=a.numericCount===0?[]:[{id:changed[0],count:a.numericCount}];
            }
            const base={...s.counts};for(const item of merged.custom)if(base[item.id]===undefined)base[item.id]=0;
            const next=replaceContribution(base,previous,updates,merged.custom);
            custom=merged.custom;changes={};
            for(const id of Object.keys(next))if(next[id]!==s.counts[id])changes[id]={before:s.counts[id]??(id.startsWith('custom_')?0:null),after:next[id]};
            await c.query('UPDATE dastak_events SET contribution=$3,last_edit_at=$4,revoked=$5,pending_voice=NULL,pending_until=NULL WHERE group_id=$1 AND message_id=$2',[m.group,targetId,JSON.stringify(deltasToContribution(updates)),a.version,a.type==='delete']);
            if(Object.keys(changes).length)reply=await commit(next,a.type==='delete'?'🗑️ حذف شدہ رپورٹ کی تعداد واپس لے لی گئی':'✏️ ترمیم شدہ رپورٹ کا اندراج');
          }
        }
      }
      else if(a.type==='add'||a.type==='set'){
        if(a.type==='add'){
          if(await isRevokedBeforeReceipt(m.id)){
            await c.query("UPDATE dastak_events SET kind='ignore',revoked=true,contribution='{}'::jsonb WHERE group_id=$1 AND message_id=$2",[m.group,m.id]);return;
          }
        }
        let next:Counts;
        if(a.type==='add'){
          const merged=mergeNewZikr(custom,a.newItems||[]);custom=merged.custom;
          const base={...s.counts};for(const item of custom)if(base[item.id]===undefined)base[item.id]=0;
          const updates=[...a.updates,...merged.updates];
          next=applyDeltas(base,updates,custom);
          await c.query('UPDATE dastak_events SET contribution=$3 WHERE group_id=$1 AND message_id=$2',[m.group,m.id,JSON.stringify(deltasToContribution(updates))]);
        }
        else {
          if(!knownId(a.id,custom)||!Number.isSafeInteger(a.count)||a.count<0||a.count>MAX_COUNT)throw Error('Invalid set');
          next={...s.counts,[a.id]:a.count};
        }
        changes={};for(const id of Object.keys(next))if(next[id]!==s.counts[id])changes[id]={before:s.counts[id]??(id.startsWith('custom_')?0:null),after:next[id]};
        reply=await commit(next,a.type==='add'?'✅ اندراج ہو گیا':'🛠️ ایڈمن نے تعداد درست کی');
        // Lines of a list that could not be read are always mentioned, even in quiet mode.
        if(a.type==='add'&&a.note)reply=reply?reply+'\n\n'+a.note:a.note;
      } else if(a.type==='undo'){
        const target=(await c.query('SELECT * FROM dastak_events WHERE group_id=$1 AND message_id=$2 AND period=$3 AND kind IN (\'add\',\'set\') AND NOT undone',[m.group,a.target,s.period])).rows[0];
        if(!target?.changes||!Object.keys(target.changes).length)reply='اس پیغام کا قابلِ واپسی ریکارڈ موجود نہیں۔';
        else {
          const next={...s.counts}; let valid=true;
          for(const [id,v] of Object.entries(target.changes) as [string,{before:number|null;after:number|null}][]){
            // Only undo if no later change touched this record, even if its value returned to the same number.
            const later=await c.query("SELECT 1 FROM dastak_events WHERE group_id=$1 AND period=$2 AND changes ? $3 AND created_at >= $4 AND message_id<>$5 LIMIT 1",[m.group,s.period,id,target.created_at,a.target]);
            if(later.rowCount||next[id]!==v.after){valid=false;break;} next[id]=v.before;
          }
          if(!valid)reply='اس اندراج کے بعد متعلقہ تعداد تبدیل ہوئی ہے۔ /set استعمال کریں۔';
          else {changes={};for(const id of Object.keys(target.changes))changes[id]={before:s.counts[id],after:next[id]};await c.query('UPDATE dastak_events SET undone=true WHERE group_id=$1 AND message_id=$2',[m.group,a.target]);reply=await commit(next,'↩️ اندراج واپس لے لیا گیا');}
        }
      } else if(a.type==='reset_request'){
        const token=randomBytes(4).toString('hex');
        await c.query("UPDATE dastak_state SET reset_token=$2,reset_actor=$3,reset_expires=now()+interval '10 minutes',reset_period=period,reset_version=revision WHERE group_id=$1",[m.group,token,m.actor]);
        reply='نشست ختم ہونے کے بعد نئے ہفتے کا آغاز کرنے کے لیے 10 منٹ کے اندر یہ کمانڈ بھیجیں:\n/reset '+token+'\nموجودہ ہفتے کا ریکارڈ محفوظ رہے گا۔';
      } else if(a.type==='reset_confirm'){
        if(s.reset_token!==a.token||s.reset_actor!==m.actor||!s.reset_expires||s.reset_expires.getTime()<Date.now()||s.reset_period!==s.period)reply='تصدیق غیر مؤثر ہے یا اس کا وقت ختم ہو گیا ہے۔ دوبارہ /reset بھیجیں۔';
        else {
          // Reports that arrived after /reset were sent before the week closed:
          // they stay in the archived week. The admin is told how many.
          const late=Math.max(0,s.revision-(s.reset_version??s.revision));
          await c.query('INSERT INTO dastak_archive(group_id,period,counts,custom_items,started_at,ended_at,reset_by) SELECT group_id,period,counts,custom_items,started_at,$3,$2 FROM dastak_state WHERE group_id=$1',[m.group,m.actor,boundary]);
          reply=(late?'/reset کے بعد آنے والے '+late+' اندراجات بھی پچھلے ہفتے کے ریکارڈ میں شامل ہیں۔ دیکھنے کے لیے: /last\n\n':'')+await updateCounts(zeroCounts(custom),true)+'\n\n📿 نیا ہفتہ شروع ہو گیا۔ اس ہفتے کا ذکر مقرر کریں: /zikr یا سلام';
          await c.query('UPDATE dastak_state SET period=period+1,started_at=$2,reset_token=NULL,reset_actor=NULL,reset_expires=NULL,reset_period=NULL,reset_version=NULL WHERE group_id=$1',[m.group,boundary]);
        }
      }
      if(changes)await c.query('UPDATE dastak_events SET changes=$3 WHERE group_id=$1 AND message_id=$2',[m.group,m.id,JSON.stringify(changes)]);
      // The answer quotes the member's own message, so each person sees which reply is theirs.
      if(reply!==null)await c.query('INSERT INTO dastak_outbox(group_id,message_id,body,quote_id,quote_participant,quote_text) VALUES($1,$2,$3,$4,$5,$6)',[m.group,m.id,reply,m.quote?.id??null,m.quote?.participant??null,m.quote?m.quote.text.slice(0,200):null]);
      // After the full total, the week's zikr follows as its own message.
      if(a.type==='total'&&weeklyTotalFor!==null)await c.query('INSERT INTO dastak_outbox(group_id,message_id,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[m.group,m.id+':weekly',weeklyTotalFor]);
    });
  }
  async pending(group:string){return (await this.pool.query('SELECT seq,message_id,body,recipient_actor,attempts,quote_id,quote_participant,quote_text FROM dastak_outbox WHERE group_id=$1 AND delivered_at IS NULL AND discarded_at IS NULL ORDER BY (recipient_actor IS NOT NULL),seq LIMIT 1',[group])).rows[0] as {seq:string;message_id:string;body:string;recipient_actor:string|null;attempts:number;quote_id:string|null;quote_participant:string|null;quote_text:string|null}|undefined;}
  async delivered(seq:string){await this.pool.query("UPDATE dastak_outbox SET delivered_at=now(),quote_participant=NULL,quote_text=NULL,body=CASE WHEN recipient_actor IS NOT NULL THEN '' ELSE body END WHERE seq=$1",[seq]);}
  async discardPrivate(seq:string){await this.pool.query("UPDATE dastak_outbox SET discarded_at=now(),body='' WHERE seq=$1 AND recipient_actor IS NOT NULL AND delivered_at IS NULL",[seq]);}
  // A message that keeps failing is moved aside after `max` attempts so it
  // cannot block every report behind it. Returns true when it was moved.
  async failInbox(group:string,seq:string,max=3){
    return this.tx(async c=>{
      const row=(await c.query('UPDATE dastak_inbox SET attempts=attempts+1 WHERE group_id=$1 AND seq=$2 RETURNING message_id,payload,delivery,received_at,attempts',[group,seq])).rows[0];
      if(!row||row.attempts<max)return false;
      await c.query('INSERT INTO dastak_inbox_dead(group_id,message_id,payload,delivery,received_at,attempts) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[group,row.message_id,row.payload,row.delivery,row.received_at,row.attempts]);
      await c.query('DELETE FROM dastak_inbox WHERE group_id=$1 AND seq=$2',[group,seq]);
      await c.query("INSERT INTO dastak_outbox(group_id,message_id,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[group,'deadletter:'+row.message_id,'ایک پیغام پر بار بار کوشش کے باوجود کارروائی نہیں ہو سکی، اس لیے اسے الگ کر دیا گیا ہے تاکہ باقی رپورٹس رکیں نہیں۔ اگر یہ آپ کی رپورٹ تھی تو براہ کرم دوبارہ بھیج دیں۔']);
      return true;
    });
  }
  async attempted(seq:string){await this.pool.query('UPDATE dastak_outbox SET attempts=attempts+1 WHERE seq=$1',[seq]);}
}
