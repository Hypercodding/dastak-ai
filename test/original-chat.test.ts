import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {OpenAIExtractor,structured} from '../src/extraction.ts';
import {isSnapshot,render,zeroCounts,sampleCounts,applyDeltas,parseSeed,type Counts} from '../src/catalog.ts';
import {countOnly} from '../src/voice.ts';
import {command} from '../src/commands.ts';
import {makeInboxInput,processInboxRow} from '../src/inbox.ts';
import {replaceContribution} from '../src/edits.ts';
import type {InboxRow, Action} from '../src/db.ts';
import {Store} from '../src/db.ts';

// Exact report bodies from the supplied original conversation. Sender names
// omitted: the two readers are represented only by synthetic identifiers.
const originalSnapshot=`بسم اللہ الرحمن الرحیم=911
اسماء الحسنی=12
اللہ=1188
یا ربّی=1188
سبحان اللہ=411
الحمدللہ=511
اللہ اکبر=513
اللہ الصمد=18545
یاحیُّ یا قیُّوم=411
یا ذوالجلال ولاکرام= 300
پہلا کلمہ=52,900
دوسرا کلمہ=300
تیسرا کلمہ=1200
چوتھا کلمہ=50
آیت کریمہ=340
آیت الکرسی=568
لا حول ولا قوت الا باللہ =100
یا سلام یااللہ=100
یا حفیظ۔1099
تلبیہ۔102
سبحان اللہ وبحمدہ۔100
انا للہ و ا نا علیہ راجعون۔100
دعا جمیلہ۔
رب انی لما انزلت۔ 100

درود پاک۔ 4,58,450
درود  تنجینا۔3
درود تاج=19

پارہ=
قران پاک۔

1. سورۃ الفاتحہ=263
2. سورۃ البقرۃ=5
3. سورۃ آل عمران=2
4. سورۃ النساء=3
5. سورۃ المائدہ=4
6. سورۃ الانعام=3
7. سورۃ الاعراف=2
8. سورۃ الانفال=2
9. سورۃ التوبہ=2
10. سورۃ یونس=2
11. سورۃ ہود=3
12. سورۃ یوسف=3
13. سورۃ الرعد=3
14. سورۃ ابراہیم=2
15. سورۃ الحجر=3
16. سورۃ النحل=3
17. سورۃ بنی اسرئیل1 (الاسراء)=2
18. سورۃ الکہف…`;
const reports=[
  {id:'m1',actor:'reader-a',text:'۱۱',expected:null},
  {id:'m2',actor:'reader-a',text:'سورہ الکوثر۔ ۱۱',expected:{id:'surah_108',count:11}},
  {id:'m3',actor:'reader-a',text:'سورہ اخلاص۔ ۱۱',expected:{id:'surah_112',count:11}},
  {id:'m4',actor:'reader-b',text:'Pahla kalma 52,500',expected:{id:'kalima_1',count:52500}},
  {id:'m5',actor:'reader-a',text:originalSnapshot,expected:null},
] as const;

test('Original chat: every complete report takes deterministic path, without a billable AI request',async()=>{
  const ai=new OpenAIExtractor('mock');
  const original=globalThis.fetch;
  let calls=0;
  try{
    globalThis.fetch=async()=>{calls++;throw Error('Unexpected AI request');};
    for(const report of reports){
      if(countOnly(report.text)!==null){assert.equal(countOnly(report.text),11);continue;}
      const extraction=await ai.extract(report.text);
      assert.equal(extraction.intent,report.expected?'add':'ignore');
      assert.deepEqual(extraction.updates,report.expected?[report.expected]:[]);
    }
    assert.equal(calls,0);
  }finally{globalThis.fetch=original;}
});

test('Original truncated cumulative list and pasted export are not arithmetic contributions',async()=>{
  const ai=new OpenAIExtractor('');
  const variants=[
    originalSnapshot,
    originalSnapshot.replace(/…$/u,''),
    originalSnapshot.replace(/\n/g,'\r\n'),
    render(sampleCounts()),
    '[9:13 PM, 12/17/2026] Reader A: ۱۱\n[9:13 PM, 12/17/2026] Reader A: سورہ الکوثر۔ ۱۱',
    '[9:15 PM, 12/17/2026] Reader B: Pahla kalma 52,500',
    '17/12/2026, 21:15 - Reader B: Pahla kalma 52,500',
  ];
  for(const text of variants){
    assert.equal(isSnapshot(text),true);
    assert.equal((await ai.extract(text)).intent,'ignore');
    assert.equal((await ai.extract(text,true)).intent,'clarify');
  }
  // Original message ends at part of Surah 18; missing rows must never be seeded as zero.
  assert.throws(()=>parseSeed(originalSnapshot));
  assert.equal(command('/seed '+originalSnapshot).type,'reply');
  assert.equal(command('/seed',originalSnapshot).type,'reply');
  assert.deepEqual(parseSeed(render(sampleCounts())),sampleCounts());
});

test('Original message format variations: punctuation, Urdu numerals, Roman spellings, grouping and no-count Surah',()=>{
  const cases:[string,string,number][]=[
    ['سورہ الکوثر۔ ۱۱','surah_108',11],['سورہ الکوثر۔۱۱','surah_108',11],
    ['سورۃ الکوثر=١١','surah_108',11],['۱۱ سورہ الکوثر','surah_108',11],
    ['سورہ کوثر 11','surah_108',11],['سورہ الکوثر','surah_108',1],
    ['سورہ اخلاص۔ ۱۱','surah_112',11],['سورہ الاخلاص=۱۱','surah_112',11],
    ['۱۱ مرتبہ سورہ اخلاص','surah_112',11],['سورہ اخلاص گیارہ بار','surah_112',11],
    ['Pahla kalma 52,500','kalima_1',52500],['Pahla Kalima 52500','kalima_1',52500],
    ['Pehla kalma 52,500','kalima_1',52500],['پہلا کلمہ۔ ۵۲،۵۰۰','kalima_1',52500],
    ['پہلا کلمہ ٥٢٬٥٠٠','kalima_1',52500],['Pahla kalma ۵۲،۵۰۰','kalima_1',52500],
    ['doosra kalma 300','kalima_2',300],['tisra kalima 1200','kalima_3',1200],
    ['chautha kalma 50','kalima_4',50],['درود پاک۔ 4,58,450','durood_pak',458450],
  ];
  for(const [text,id,count] of cases)assert.deepEqual(structured(text)?.updates,[{id,count}],text);
  for(const text of ['Pahla kalma 52,50','Pahla kalma -52500','Pahla kalma 0','سورہ اخلاص 2.5','سورہ الکوثر۔ ۰']){
    assert.equal(structured(text)?.intent,'clarify',text);
  }
  assert.deepEqual(structured('سورہ الکوثر۔ ۱۱\nسورہ اخلاص۔ ۱۱\nPahla kalma 52,500')?.updates,
    [{id:'surah_108',count:11},{id:'surah_112',count:11},{id:'kalima_1',count:52500}]);
});

test('Replay original reports through encrypted inbox; retransmissions and snapshot do not increase totals',async()=>{
  const group='fixture@g.us',key=randomBytes(32),now=Date.now(),seen=new Set<string>();
  const ai=new OpenAIExtractor('');
  let counts=zeroCounts(),finished=0,replies=0;
  const snapshots:Counts[]=[];
  const inbox=reports.map(r=>makeInboxInput({key:{remoteJid:group,id:r.id,participant:r.actor+'@lid'},message:{conversation:r.text},messageTimestamp:Math.floor(now/1000)},group,'notify',now,key)!);
  let seq=0;
  for(const input of [...inbox,...inbox]){
    const row:InboxRow={seq:String(++seq),message_id:input.id,payload:input.payload,delivery:input.delivery,received_at:new Date(input.receivedAt)};
    await processInboxRow(row,group,key,async m=>{
      if(seen.has(m.key.id!))return;
      seen.add(m.key.id!);
      const body=m.message!.conversation!;
      if(countOnly(body)!==null)return; // no earlier unresolved voice report in this fixture
      const e=await ai.extract(body);
      if(e.intent==='add'){counts=applyDeltas(counts,e.updates);replies++;snapshots.push({...counts});const full=render(counts).split('\n').filter(Boolean);assert.equal(full.length,143);assert.equal(full.filter(l=>/^\d+\. سورۃ/u.test(l)).length,114);}
    },async()=>{finished++;});
  }
  assert.equal(seen.size,5);
  assert.equal(finished,10);
  assert.equal(replies,3);
  assert.deepEqual(snapshots.map(c=>[c.surah_108,c.surah_112,c.kalima_1]),[[11,0,0],[11,11,0],[11,11,52500]]);
  assert.deepEqual(counts,applyDeltas(zeroCounts(),reports.flatMap(r=>r.expected?[r.expected]:[])));
  assert.equal(counts.surah_108,11);
  assert.equal(counts.surah_112,11);
  assert.equal(counts.kalima_1,52500);
  assert.equal(counts.durood_pak,0);
  assert.equal(counts.allah,0);
  // A later genuine identical report with a new WhatsApp ID is a new reading,
  // not a transport retry. This test intentionally simulates another member.
  assert.equal(applyDeltas(counts,[{id:'surah_108',count:11}]).surah_108,22);
});

test('Original sequence tested with non-zero prior totals, edits and deletions',()=>{
  // Synthetic baseline values, not inferred or imported from actual chat.
  let counts:Counts={...zeroCounts(),kalima_1:400,surah_108:1063,surah_112:24610};
  counts=applyDeltas(counts,[{id:'surah_108',count:11},{id:'surah_112',count:11},{id:'kalima_1',count:52500}]);
  assert.deepEqual([counts.kalima_1,counts.surah_108,counts.surah_112],[52900,1074,24621]);
  counts=applyDeltas(counts,[{id:'surah_108',count:11}]);
  counts=replaceContribution(counts,{surah_108:11},[{id:'surah_108',count:2}]);
  assert.equal(counts.surah_108,1076);
  counts=replaceContribution(counts,{surah_108:2},[]);
  assert.equal(counts.surah_108,1074);
  assert.equal(counts.kalima_1,52900);
  assert.equal(counts.surah_112,24621);
});

const url=process.env.TEST_DATABASE_URL;
test('PostgreSQL disposable DB: original report sequence, duplicate IDs, three full-list responses', {skip:!url},async()=>{
  const group='original-fixture-'+randomBytes(8).toString('hex'),store=new Store(url!);
  const ai=new OpenAIExtractor('');
  try{
    await store.init();
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    await store.pool.query('UPDATE dastak_state SET quiet=false WHERE group_id=$1',[group]); // these checks read the per-message receipts
    for(const r of [...reports,...reports]){
      const n=countOnly(r.text);
      const e=n===null?await ai.extract(r.text):null;
      const action:Action|null=n!==null?{type:'voice_confirm',count:n}:e?.intent==='add'?{type:'add',updates:e.updates}:null;
      if(action)await store.record({group,id:r.id,actor:r.actor,admin:false,action});
      else await store.rememberIgnored(group,r.id,r.actor);
    }
    const counts=(await store.current(group)).counts;
    assert.equal(counts.kalima_1,52500);
    assert.equal(counts.surah_108,11);
    assert.equal(counts.surah_112,11);
    assert.equal(counts.durood_pak,0);
    const outbox=await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 ORDER BY seq',[group]);
    // One seed response followed by one response per valid report.
    assert.equal(outbox.rowCount,4);
    assert.deepEqual(outbox.rows.slice(1).map(r=>{
      const c=parseSeed(r.body);
      return [c.surah_108,c.surah_112,c.kalima_1];
    }),[[11,0,0],[11,11,0],[11,11,52500]]);
  }finally{await store.pool.end();}
});
