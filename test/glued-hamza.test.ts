import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {OpenAIExtractor} from '../src/extraction.ts';
import {readList} from '../src/list-confirm.ts';
import {resolveName,zeroCounts,entries} from '../src/catalog.ts';
import {Store} from '../src/db.ts';
const ai=new OpenAIExtractor('');const url=process.env.TEST_DATABASE_URL;
const add=async(t:string)=>(await ai.extract(t,false,[])).updates;

test('v1.1.24: a count written against the word is read (تلبیہ7, 100بار)',async()=>{
  assert.deepEqual(await add('تلبیہ7'),[{id:'talbiyah',count:7}]);
  assert.deepEqual(await add('تلبیہ ٢١'),[{id:'talbiyah',count:21}],'Arabic digits stay one number');
  assert.deepEqual(await add('تلبیہ ۲۱'),[{id:'talbiyah',count:21}]);
  assert.deepEqual(await add('سورہ القصص-1'),[{id:'surah_028',count:1}]);
  const l=await readList('تلبیہ7\nاللہ الصمد 100\nیا سلام یا اللہ 100',x=>ai.extract(x,false,[]),[]);
  assert.equal(l.skipped.length,0);assert.deepEqual(l.updates[0],{id:'talbiyah',count:7});
});
test('v1.1.24: «النباء» with a final hamza is Surah an-Naba',async()=>{
  for(const t of ['سورہ النباء ـ 1','سورہ النباء ـ1','سورہ النباء - 1','سورة النبا ـ 1'])assert.deepEqual(await add(t),[{id:'surah_078',count:1}],t);
  assert.equal(resolveName('سورہ النساء'),'surah_004');assert.equal(resolveName('سورہ الشعراء'),'surah_026');
  // The fallback never changes a name that already resolved.
  for(const e of entries.filter(e=>e.id.startsWith('surah_')))for(const a of e.aliases){const r=resolveName(a);if(r)assert.equal(resolveName(a+'ء')??r,r,a);}
});
test('PostgreSQL v1.1.24: in quiet mode a list with an unreadable line says which line',{skip:!url},async()=>{
  const store=new Store(url!),group='note-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    await store.record({group,id:'l1',actor:'amy',admin:false,action:{type:'add',updates:[{id:'durood_pak',count:5}],note:'یہ لائن سمجھ نہیں آئی: x'}});
    await store.record({group,id:'l2',actor:'amy',admin:false,action:{type:'add',updates:[{id:'durood_pak',count:5}]}});
    const rows=(await store.pool.query('SELECT message_id,body FROM dastak_outbox WHERE group_id=$1 AND message_id IN ($2,$3)',[group,'l1','l2'])).rows;
    assert.deepEqual(rows.map(r=>r.message_id),['l1']);assert.match(rows[0].body,/سمجھ نہیں آئی/u);
    assert.equal((await store.current(group)).counts.durood_pak,10);
  }finally{await store.pool.end();}
});
test('v1.1.25: a member\'s own list numbers (1. 2.) are not counts or Surah numbers',async()=>{
  assert.deepEqual((await ai.extract('1. سورة الزخرف=1\n2. سورة الدخان=1',false,[])).updates,[{id:'surah_043',count:1},{id:'surah_044',count:1}]);
  assert.deepEqual(await add('43. سورة الزخرف=1'),[{id:'surah_043',count:1}]);
  assert.deepEqual(await add('1) درود پاک 100'),[{id:'durood_pak',count:100}]);
  const l=await readList('1. سورة الزخرف=1\n2. سورة الدخان=1\n3. سورة الجاثیہ=1',x=>ai.extract(x,false,[]),[]);
  assert.deepEqual(l.updates.map(u=>u.id),['surah_043','surah_044','surah_045']);assert.equal(l.skipped.length,0);
});
test('v1.1.28: «یا …» invocations are read without the AI',async()=>{
  const ni=async(t:string)=>(await ai.extract(t,false,[])).newItems?.map(n=>[n.label,n.count]);
  assert.deepEqual(await ni('یا ولی یا نصیر۔ 500'),[['یا ولی یا نصیر',500]]);
  assert.deepEqual(await ni('یا سلام یا مومن۔ 100'),[['یا سلام یا مومن',100]]);
  assert.deepEqual(await ni('500 یا ولی یا نصیر'),[['یا ولی یا نصیر',500]]);
  assert.deepEqual(await ni('یا قوی 100 بار'),[['یا قوی',100]]);
  assert.deepEqual(await add('یاحی یا قیوم 50'),[{id:'hayy_qayyum',count:50}],'a known compound stays on its line');
  for(const t of ['یار 100','یا 100','آج یا ولی 100'])assert.notEqual((await ai.extract(t,false,[])).intent,'add',t);
  const l=await readList('درود پاک۔ 100\nیا ولی یا نصیر۔ 500\nیا سلام یا مومن۔ 100',x=>ai.extract(x,false,[]),[]);
  assert.equal(l.skipped.length,0);assert.equal(l.newItems.length,2);
});
