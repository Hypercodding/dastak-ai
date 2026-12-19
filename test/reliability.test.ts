import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import type {WAMessage} from '@whiskeysockets/baileys';
import {makeInboxInput,decodeInbox,processInboxRow} from '../src/inbox.ts';
import {applyDeltas,zeroCounts} from '../src/catalog.ts';
import type {InboxRow} from '../src/db.ts';
import {structured,OpenAIExtractor} from '../src/extraction.ts';
import {verifyVoice,strictVoiceTranscript,normalizeSpokenNumbers} from '../src/voice.ts';
const ai=new OpenAIExtractor('');
test('latest screenshots: Sorah typo and Anam/Inam are direct exact matches',()=>{
  for(const text of ['sorah fatiha','Sorah Fatiha'])assert.deepEqual(structured(text)?.updates,[{id:'surah_001',count:1}]);
  for(const [text,count] of [['Inam 22',22],['Sorah inam 22',22],['Sorah anam 50',50],['سورۃ انعام ۵۰',50]] as const)assert.deepEqual(structured(text)?.updates,[{id:'surah_006',count}],text);
});
test('spoken Talbiyah count 11 remains 11 in Urdu, English, Roman Urdu',async()=>{
  for(const text of ['تلبیہ گیارہ دفعہ','گیارہ دفعہ تلبیہ','talbia 11 dafa','talbia gyarah dafa','talbia eleven times','11 dafa talbia','تلبیہ ۱۱ دفعہ۔']){
    assert.deepEqual((await strictVoiceTranscript(ai,text)).updates,[{id:'talbiyah',count:11}],text);
  }
  assert.deepEqual(await verifyVoice(ai,['تلبیہ گیارہ دفعہ','talbia 11 dafa']),{intent:'add',updates:[{id:'talbiyah',count:11}]});
  assert.equal((await verifyVoice(ai,['تلبیہ گیارہ دفعہ','talbia 1 dafa'])).intent,'clarify');
  assert.deepEqual((await verifyVoice(ai,['sorah fatiha','سورۃ الفاتحہ'])).updates,[{id:'surah_001',count:1}]);
  assert.equal(normalizeSpokenNumbers('درود پاک دو سو'),'درود پاک 200');
  assert.equal(normalizeSpokenNumbers('11\n100'),'11\n100');
});
test('AI fallback cannot silently replace 11 with 1 or default missing spoken count',async()=>{
  const wrong={extract:async()=>({intent:'add' as const,updates:[{id:'talbiyah',count:1}]})};
  assert.equal((await strictVoiceTranscript(wrong,'آج میرا تلبیہ گیارہ مرتبہ مکمل ہوا')).intent,'clarify');
  assert.equal((await strictVoiceTranscript(wrong,'میں نے تلبیہ پڑھا')).intent,'clarify');
});
test('distinct WhatsApp IDs and members, encrypted FIFO entries, simulated crash/retry do not lose or repeat increments',async()=>{
  const group='123@g.us',key=randomBytes(32),now=Date.now();
  const msg=(id:string,sender:string):WAMessage=>({key:{remoteJid:group,id,participant:sender,participantAlt:'123@s.whatsapp.net'},messageTimestamp:Math.floor(now/1000),message:{conversation:'sorah fatiha'}});
  const a=makeInboxInput(msg('first','100@lid'),group,'notify',now,key)!;
  const b=makeInboxInput(msg('second','200@lid'),group,'notify',now,key)!;
  assert.notEqual(a.id,b.id);assert.ok(!a.payload.includes('sorah fatiha'));
  const row=(i:typeof a,seq:string):InboxRow=>({seq,message_id:i.id,payload:i.payload,delivery:i.delivery,received_at:new Date(i.receivedAt)});
  const rows=[row(a,'1'),row(b,'2')];
  assert.equal(decodeInbox(rows[0],group,key).key.participantAlt,'123@s.whatsapp.net');
  assert.throws(()=>decodeInbox(rows[0],group,randomBytes(32)));
  assert.equal(makeInboxInput({...msg('self','100@lid'),key:{...msg('self','100@lid').key,fromMe:true}},group,'notify',now,key),null);
  let counts=zeroCounts();const seen=new Set<string>(),finished=new Set<string>();
  const process=async(m:WAMessage)=>{const id=m.key.id!;if(seen.has(id))return;counts=applyDeltas(counts,structured(m.message!.conversation!)!.updates);seen.add(id);};
  // DB transaction succeeded, but deleting the encrypted inbox row failed.
  await assert.rejects(()=>processInboxRow(rows[0],group,key,process,async()=>{throw Error('crash');}));
  assert.equal(counts.surah_001,1);assert.equal(finished.size,0);
  for(const r of rows)await processInboxRow(r,group,key,process,async seq=>{finished.add(seq);});
  assert.equal(counts.surah_001,2);assert.equal(finished.size,2);
});
test('Unlisted alias is resolved by AI using advisory candidates, not a forced fuzzy match',async()=>{
  const original=globalThis.fetch,extractor=new OpenAIExtractor('fake');
  try{
    assert.equal(structured('sorah faatihaa 22'),null);
    let calls=0;
    globalThis.fetch=async(_url,init)=>{
      calls++;const body=JSON.parse(String(init?.body)),input=JSON.parse(body.messages.at(-1).content);
      assert.equal(input.explicit_numeric_count,22);assert.ok(input.possible_matches.some((x:{id:string})=>x.id==='surah_001'));
      return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'add',updates:[{id:'surah_001',count:calls===1?22:1}],ranges:[],newItems:[]})}}]}));
    };
    assert.deepEqual(await extractor.extract('sorah faatihaa 22'),{intent:'add',updates:[{id:'surah_001',count:22}]});
    assert.equal((await extractor.extract('sorah faatihaa 22')).intent,'clarify');
    assert.equal(calls,2);
  }finally{globalThis.fetch=original;}
});
