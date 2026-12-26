import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store,type Action} from '../src/db.ts';
import {zeroCounts} from '../src/catalog.ts';
import {OpenAIExtractor} from '../src/extraction.ts';
import {readList,isMemberList,listAnswer,listQuestion,genericOnly} from '../src/list-confirm.ts';
const url=process.env.TEST_DATABASE_URL;
const ai=new OpenAIExtractor('');
const read=(t:string)=>readList(t,line=>ai.extract(line,false,[]));

test('v1.1.19 list: the screenshot list keeps Surah Ikhlas, names the unclear line, skips the name heading',async()=>{
  const text='ذاکرہ خاتون\n\nذکر    10000\nسورہ اخلاص  23500';
  assert.equal(isMemberList(text),true);
  const list=await read(text);
  assert.deepEqual(list.updates,[{id:'surah_112',count:23500}]);
  assert.deepEqual(list.skipped,['ذکر    10000']);
  const q=listQuestion(list,[]);
  assert.match(q,/23,500/u);assert.match(q,/«ہاں»/u);assert.match(q,/ذکر/u);
  assert.doesNotMatch(q,/ذاکرہ/u,'a name heading is not reported as an error');
});
test('v1.1.19 list: a generic zikr count is never guessed, a numbered Surah still is',async()=>{
  assert.equal(genericOnly('ذکر 10000'),true);
  assert.equal(genericOnly('سورہ 2 3 بار'),false);
  assert.equal((await ai.extract('ذکر 10000',false,[])).intent,'clarify');
  // v1.1.31: two named lines are a list, which is added straight away (no confirmation since v1.1.23).
  assert.equal(isMemberList('درود پاک 100\nآیت الکرسی 7'),true);
  assert.equal(isMemberList('درود پاک\n100'),false,'a name and its count on two lines are one reading');
});
test('v1.1.19 list: one-word answers only',()=>{
  for(const w of ['ہاں','جی','yes','Ok','جی ہاں!','ٹھیک ہے'])assert.equal(listAnswer(w),'yes',w);
  for(const w of ['نہیں','no','cancel'])assert.equal(listAnswer(w),'no',w);
  for(const w of ['ہاں بھائی آج کیسے ہیں','100','درود پاک 100'])assert.equal(listAnswer(w),null,w);
});
test('PostgreSQL v1.1.19 list: nothing is added until the same member says yes; no, expiry, delete and edit cancel',{skip:!url},async()=>{
  const store=new Store(url!),group='list-test-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    const send=(id:string,actor:string,action:Action)=>store.record({group,id,actor,admin:actor==='admin',action});
    const counts=async()=>(await store.current(group)).counts;
    const body=async(id:string)=>(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[group,id])).rows[0]?.body as string|undefined;
    const list=await read('ذاکرہ خاتون\nذکر 10000\nسورہ اخلاص 23500\nدرود پاک 500');
    await send('seed','admin',{type:'seed',counts:zeroCounts()});
    await send('list','alice',{type:'list_pending',list});
    assert.equal((await counts()).surah_112,0,'not added before the answer');
    assert.match((await body('list'))!,/تصدیق/u);
    await send('bob-yes','bob',{type:'list_answer',answer:'yes'});
    assert.equal((await counts()).surah_112,0,"another member cannot confirm alice's list");
    assert.equal(await body('bob-yes'),undefined,'a stray «جی» gets no reply');
    await send('yes','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await counts()).surah_112,23500);assert.equal((await counts()).durood_pak,500);
    await send('yes-again','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await counts()).surah_112,23500,'a second «ہاں» adds nothing');
    // Deleting the confirmed list takes back exactly its counts.
    await send('del','alice',{type:'delete',target:'list',version:Date.now()});
    assert.equal((await counts()).surah_112,0);assert.equal((await counts()).durood_pak,0);
    // «نہیں» cancels.
    await send('list2','alice',{type:'list_pending',list});
    await send('no','alice',{type:'list_answer',answer:'no'});
    await send('yes2','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await counts()).surah_112,0);
    // Expiry.
    await send('list3','alice',{type:'list_pending',list});
    await store.pool.query("UPDATE dastak_events SET pending_until=now()-interval '1 minute' WHERE group_id=$1 AND message_id='list3'",[group]);
    await send('late','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await counts()).surah_112,0);assert.match((await body('late'))!,/وقت/u);
    // Deleting or editing a waiting list cancels it.
    await send('list4','alice',{type:'list_pending',list});
    await send('del4','alice',{type:'delete',target:'list4',version:Date.now()});
    await send('yes4','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await counts()).surah_112,0);
    await send('list5','alice',{type:'list_pending',list});
    await send('edit5','alice',{type:'edit',target:'list5',version:Date.now(),updates:[{id:'surah_112',count:1}]});
    await send('yes5','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await counts()).surah_112,0);assert.match((await body('edit5'))!,/ترمیم/u);
    // Only the newest list waits: confirming adds it once, not the older one too.
    await send('list6','alice',{type:'list_pending',list});
    await send('list7','alice',{type:'list_pending',list:{updates:[{id:'surah_112',count:1}],newItems:[],skipped:[]}});
    await send('yes7','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await counts()).surah_112,1);
    // An admin can undo the confirmed list.
    await send('undo7','admin',{type:'undo',target:'list7'});
    assert.equal((await counts()).surah_112,0);
  }finally{await store.pool.end();}
});

test('PostgreSQL v1.1.19: a reply quotes the member\'s own message, and the quote is cleared once sent',{skip:!url},async()=>{
  const store=new Store(url!),group='quote-test-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    while(true){const p=await store.pending(group);if(!p)break;await store.delivered(p.seq);}
    const list=await read('ذاکرہ خاتون\nذکر 10000\nسورہ اخلاص 23500');
    await store.record({group,id:'list',actor:'alice',admin:false,action:{type:'list_pending',list},quote:{id:'list',participant:'123@lid',text:'ذاکرہ خاتون'}});
    const item=(await store.pending(group))!;
    assert.equal(item.message_id,'list');assert.equal(item.quote_id,'list');assert.equal(item.quote_participant,'123@lid');assert.equal(item.quote_text,'ذاکرہ خاتون');
    await store.delivered(item.seq);
    const row=(await store.pool.query('SELECT quote_participant,quote_text FROM dastak_outbox WHERE seq=$1',[item.seq])).rows[0];
    assert.equal(row.quote_participant,null);assert.equal(row.quote_text,null);
  }finally{await store.pool.end();}
});

test('v1.1.20 list: a member\'s filled-in full template is read line by line and asked about, blanks skipped quietly',async()=>{
  const {render,zeroCounts}=await import('../src/catalog.ts');
  const z:Record<string,number|null>={...zeroCounts()};for(const k of Object.keys(z))z[k]=null;
  Object.assign(z,{bismillah:100,asma:2,durood_pak:47137,durood_tanjina:2,durood_taj:4,surah_001:105,surah_002:3,surah_003:1});
  const text=render(z,[]);
  assert.equal(isMemberList(text),true);
  const list=await read(text);
  assert.deepEqual(list.skipped,[]);
  assert.equal(list.full,true);
  const got=Object.fromEntries(list.updates.map(u=>[u.id,u.count]));
  assert.deepEqual(got,{bismillah:100,asma:2,durood_pak:47137,durood_tanjina:2,durood_taj:4,surah_001:105,surah_002:3,surah_003:1});
  const q=listQuestion(list,[],true);
  assert.match(q,/47,137/u);assert.match(q,/پوری فہرست/u);
  // A pasted chat export is still history, not a list.
  assert.equal(isMemberList('[9:15 AM, 21/12/2026] Ali: درود پاک 100\nکلمہ 5\nیس 1'),false);
});
test('PostgreSQL v1.1.20 list: an exact copy of the group totals is refused, a personal full list is asked about',{skip:!url},async()=>{
  const {render,sampleCounts}=await import('../src/catalog.ts');
  const store=new Store(url!),group='full-list-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    const send=(id:string,actor:string,action:Action)=>store.record({group,id,actor,admin:actor==='admin',action});
    const body=async(id:string)=>(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[group,id])).rows[0]?.body as string|undefined;
    await send('seed','admin',{type:'seed',counts:sampleCounts()});
    const copy=await read(render((await store.current(group)).counts,[]));
    await send('copy','alice',{type:'list_pending',list:copy});
    assert.match((await body('copy'))!,/کاپی/u);
    await send('yes','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await store.current(group)).counts.durood_pak,458671,'nothing added from the copy');
    await send('mine','alice',{type:'list_pending',list:{updates:[{id:'durood_pak',count:47137},{id:'surah_001',count:105}],newItems:[],skipped:[],full:true}});
    await send('yes2','alice',{type:'list_answer',answer:'yes'});
    assert.equal((await store.current(group)).counts.durood_pak,458671+47137);
  }finally{await store.pool.end();}
});
