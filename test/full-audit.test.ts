import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {structured,OpenAIExtractor} from '../src/extraction.ts';
import {render,sampleCounts,zeroCounts,applyDeltas,type Counts} from '../src/catalog.ts';
import {command} from '../src/commands.ts';
import {weekBoundary,acceptReceipt} from '../src/receipt-policy.ts';
import {replaceContribution,oldContribution,cancelItem} from '../src/edits.ts';
import {makeEditInboxInput,makeInboxInput,processInboxRow} from '../src/inbox.ts';
import type {InboxRow} from '../src/db.ts';
import type {WAMessage,WAMessageUpdate} from '@whiskeysockets/baileys';
test('Number words, South Asian scales, shorthand, formatting and multiple reports',()=>{
  for(const [text,id,count] of [
    ['سورہ فاتحہ چار بار','surah_001',4],['سورہ فاتحہ سو دفعہ','surah_001',100],
    ['سورہ فاتحہ دس دفعہ','surah_001',10],['درود پاک ڈھائی سو','durood_pak',250],
    ['درود پاک دو ہزار تین سو','durood_pak',2300],['darood 1.5k','durood_pak',1500],
    ['درود پاک 2 lakh','durood_pak',200000],['darood twenty one','durood_pak',21],
    ['درود پاک ۴۵','durood_pak',45],['درود پاک پینتالیس','durood_pak',45],
    ['✅ darood 100 ✅','durood_pak',100],['darood x100','durood_pak',100],
    ['darood 50x','durood_pak',50],['پارہ نمبر 5','para',1],['5 para','para',5],
  ] as const)assert.deepEqual(structured(text)?.updates,[{id,count}],text);
  assert.deepEqual(structured('Surah Fatiha 2; Durood 100, Talbia 11 + Surah Fatiha 3')?.updates,[{id:'surah_001',count:5},{id:'durood_pak',count:100},{id:'talbiyah',count:11}]);
  assert.equal(structured('surah 2 to 36 2 bar')?.updates.length,35);
  assert.ok(structured('surah 2 to 36 2 bar')?.updates.every(x=>x.count===2));
  assert.deepEqual(structured('چاروں قل')?.updates.map(u=>u.id),['surah_109','surah_112','surah_113','surah_114']);
  assert.equal(structured('three quls 2')?.updates.length,3);
});
test('Conservative treatment of invalid, ambiguous, copied and reversed reports',()=>{
  for(const text of ['para 5','darood 11-12','darood 2.5','darood 0','darood -10','darood 1,2','1. سورۃ الفاتحہ=263','surah 0 to 36'])assert.equal(structured(text)?.intent,'clarify',text);
  // 1.1.15: a backwards range is the same Surahs read in reverse order.
  assert.equal(structured('surah 114 to 1')?.updates.length,114);
  assert.equal(structured(render(sampleCounts()))?.intent,'ignore');
  assert.equal(structured(render(sampleCounts()),true)?.intent,'clarify');
  assert.equal(command('/set darood=1,2').type,'reply');
  assert.equal(command('/set darood=1,23,456').type,'set');
  assert.deepEqual(command('/check',undefined,'original'),{type:'check',target:'original'});
});
test('Queued after-reset reports use confirmation boundary; earlier offline reports stay out',()=>{
  const receivedAt=Date.now(),confirmTime=receivedAt-200,processedAt=receivedAt+60000;
  const cut=weekBoundary(confirmTime,receivedAt);
  assert.equal(cut,confirmTime);
  assert.ok(cut<processedAt);
  assert.equal(acceptReceipt('notify',receivedAt+1000,receivedAt+1000,cut,'darood 100'),true);
  assert.equal(acceptReceipt('append',receivedAt-10000,receivedAt+1000,cut,'darood 100'),false);
});
test('An edited 100→10 replaces the original contribution even if another user added 5',()=>{
  let counts=applyDeltas(zeroCounts(),[{id:'surah_001',count:100},{id:'surah_001',count:5}]);
  const previous=oldContribution({surah_001:{before:0,after:100}});
  counts=replaceContribution(counts,previous,[{id:'surah_001',count:10}]);
  assert.equal(counts.surah_001,15);
  counts=replaceContribution(counts,{surah_001:10},[{id:'surah_001',count:20}]);assert.equal(counts.surah_001,25);
  counts=replaceContribution(counts,{surah_001:20},[{id:'surah_002',count:3}]);assert.equal(counts.surah_001,5);assert.equal(counts.surah_002,3);
  assert.equal(cancelItem('سورہ بقرہ ۰'),'surah_002');
  counts=replaceContribution(counts,{surah_002:3},[]);assert.equal(counts.surah_002,0);assert.equal(counts.surah_001,5);
  assert.throws(()=>replaceContribution(counts,{surah_001:100},[]));
});
test('WhatsApp edits retain original message ID, stable duplicate ID, correct content and sender',async()=>{
  const group='123@g.us',key=randomBytes(32),now=Date.now();
  const update:WAMessageUpdate={key:{remoteJid:group,id:'original',participant:'user@lid',participantAlt:'123@s.whatsapp.net'},update:{message:{editedMessage:{message:{conversation:'سورہ فاتحہ دس دفعہ'}}},messageTimestamp:Math.floor(now/1000)}};
  const input=makeEditInboxInput(update,group,now,key)!;
  assert.ok(input);assert.equal(makeEditInboxInput(update,group,now+100,key)?.id,input.id);
  const row:InboxRow={seq:'1',message_id:input.id,payload:input.payload,delivery:input.delivery,received_at:new Date(input.receivedAt)};
  await processInboxRow(row,group,key,async(m,_delivery,_receivedAt,edit)=>{
    assert.equal(edit?.targetId,'original');assert.equal(m.key.participant,'user@lid');
    assert.deepEqual(structured(m.message!.conversation!)?.updates,[{id:'surah_001',count:10}]);
  },async()=>{});
  assert.equal(makeEditInboxInput({...update,key:{...update.key,fromMe:true}},group,now,key),null);
  assert.equal(makeEditInboxInput({...update,update:{message:{editedMessage:{message:{conversation:'/reset wrong'}}},messageTimestamp:Math.floor(now/1000)}},group,now,key),null);
  assert.ok(makeEditInboxInput({...update,update:{message:{editedMessage:{message:{conversation:'/add درود پاک 10'}}},messageTimestamp:Math.floor(now/1000)}},group,now,key));
});
test('100 distinct reports and 20 duplicate redeliveries in simulated burst preserve all increments',async()=>{
  const group='123@g.us',key=randomBytes(32),now=Date.now(),seen=new Set<string>();let counts=zeroCounts();
  const inbox=await Promise.all(Array.from({length:100},async(_,i)=>makeInboxInput({key:{remoteJid:group,id:'message-'+i,participant:'reader-'+i+'@lid'},message:{conversation:'talbia 11'},messageTimestamp:Math.floor(now/1000)},group,'notify',now,key)!));
  let i=0;
  for(const input of [...inbox,...inbox.slice(0,20)]){
    const row:InboxRow={seq:String(++i),message_id:input.id,payload:input.payload,delivery:input.delivery,received_at:new Date(now)};
    await processInboxRow(row,group,key,async m=>{if(seen.has(m.key.id!))return;seen.add(m.key.id!);counts=applyDeltas(counts,structured(m.message!.conversation!)!.updates);},async()=>{});
  }
  assert.equal(seen.size,100);assert.equal(counts.talbiyah,1100);
});
test('Temporary API rate limiting retries; permanent invalid credentials do not',async()=>{
  const ai=new OpenAIExtractor('fake'),old=globalThis.fetch;let calls=0;
  try{
    globalThis.fetch=async()=>{calls++;return calls===1?new Response('',{status:429}):new Response(JSON.stringify({ok:true}));};
    assert.deepEqual(await ai.call('test','{}'),{ok:true});assert.equal(calls,2);
    calls=0;globalThis.fetch=async()=>{calls++;return new Response('',{status:401});};
    await assert.rejects(()=>ai.call('test','{}'),/HTTP 401/);assert.equal(calls,1);
  }finally{globalThis.fetch=old;}
});
test('Delete-for-everyone recognition and edit-after-delete counting math',async()=>{
  const {proto}=await import('@whiskeysockets/baileys');
  const {makeRevokeInboxInput,makeEditInboxInput}=await import('../src/inbox.ts');
  const group='123@g.us',key=randomBytes(32),now=Date.now(),sender='reader@lid';
  const raw:WAMessage={key:{remoteJid:group,id:'revoke-message',participant:sender},messageTimestamp:Math.floor(now/1000),message:{protocolMessage:{type:proto.Message.ProtocolMessage.Type.REVOKE,key:{remoteJid:group,id:'original'}}}};
  const input=makeRevokeInboxInput(raw,group,'notify',now,key)!;assert.ok(input);
  const update:WAMessageUpdate={key:{...raw.key,id:'original'},update:{message:null,messageStubType:proto.WebMessageInfo.StubType.REVOKE,key:raw.key}};
  assert.equal(makeEditInboxInput(update,group,now,key)?.id,input.id);
  assert.equal(makeEditInboxInput({...update,update:{message:null}},group,now,key),null);
  const row:InboxRow={seq:'1',message_id:input.id,payload:input.payload,delivery:input.delivery,received_at:new Date(now)};
  await processInboxRow(row,group,key,async(_m,_delivery,_receivedAt,edit)=>{assert.equal(edit?.operation,'delete');assert.equal(edit?.targetId,'original');},async()=>{});
  let counts=applyDeltas(zeroCounts(),[{id:'surah_001',count:100},{id:'surah_001',count:5}]);
  counts=replaceContribution(counts,{surah_001:100},[{id:'surah_001',count:10}]);
  counts=replaceContribution(counts,{surah_001:10},[]);
  assert.equal(counts.surah_001,5);
});
