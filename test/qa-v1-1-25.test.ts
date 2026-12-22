import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/db.ts';
import {sampleCounts} from '../src/catalog.ts';
import {OpenAIExtractor} from '../src/extraction.ts';
import {readList,applyWeekly,weeklyGeneric,nameOnly} from '../src/list-confirm.ts';
const ai=new OpenAIExtractor('');const url=process.env.TEST_DATABASE_URL;

test('QA v1.1.25: dash and Arabic-digit list numbers',async()=>{
  for(const t of ['1- درود پاک 100\n2- آیت کریمہ 200\n3- تلبیہ 50','١- درود پاک 100\n٢- آیت کریمہ 200\n٣- تلبیہ 50','١. درود پاک 100\n٢. آیت کریمہ 200\n٣. تلبیہ 50']){
    const l=await readList(t,x=>ai.extract(x,false,[]),[]);
    assert.deepEqual(l.updates,[{id:'durood_pak',count:100},{id:'ayat_karima',count:200},{id:'talbiyah',count:50}],t);assert.equal(l.skipped.length,0);
  }
  assert.deepEqual((await ai.extract('100- درود پاک',false,[])).updates,[{id:'durood_pak',count:100}],'a count before a dash is still the count');
});
test('QA v1.1.25: «سورہ 36» never goes to the weekly zikr',()=>{
  for(const t of ['سورہ 36','سورہ 3 بار','surah 5'])assert.equal(applyWeekly(t,'یا سلام'),t,t);
  assert.equal(weeklyGeneric('سورہ 36'),false);assert.equal(weeklyGeneric('ذکر 36'),true);
});
test('QA v1.1.25: a name alone waits for its count',()=>{
  assert.deepEqual(nameOnly('درود پاک 🌹',[],null),{id:'durood_pak'});
  assert.deepEqual(nameOnly('Zikar',[],'آیت کریمہ'),{id:'ayat_karima'});
  assert.equal(nameOnly('Zikar',[],null),null);
  for(const t of ['سورہ یس','قرآن پاک','درود پاک پڑھیں سب','السلام علیکم','درود پاک 100'])assert.equal(nameOnly(t,[],'آیت کریمہ'),null,t);
});
test('PostgreSQL QA v1.1.25: «درود پاک» then «100» is durood, not the weekly zikr',{skip:!url},async()=>{
  const store=new Store(url!),group='two-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:sampleCounts()}});
    const s0=(await store.current(group)).counts as Record<string,number>;
    await store.record({group,id:'n1',actor:'amy',admin:false,action:{type:'voice_pending',candidate:{id:'durood_pak'},text:true}});
    const q=(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[group,'n1'])).rows[0].body;
    assert.match(q,/درود پاک/u);assert.match(q,/کتنی بار/u);
    const weekly={updates:[{id:'ayat_karima',count:100}]};
    await store.record({group,id:'n2',actor:'amy',admin:false,action:{type:'voice_confirm',count:100,weekly}});
    let s=(await store.current(group)).counts;
    assert.equal(s.durood_pak,s0.durood_pak+100);assert.equal(s.ayat_karima,s0.ayat_karima);
    // The next bare number, with nothing waiting, is the weekly zikr.
    await store.record({group,id:'n3',actor:'amy',admin:false,action:{type:'voice_confirm',count:7,weekly:{updates:[{id:'ayat_karima',count:7}]}}});
    s=(await store.current(group)).counts;assert.equal(s.ayat_karima,s0.ayat_karima+7);
    // Another member's bare number does not answer Amy's question.
    await store.record({group,id:'n4',actor:'amy',admin:false,action:{type:'voice_pending',candidate:{id:'talbiyah'},text:true}});
    await store.record({group,id:'n5',actor:'bob',admin:false,action:{type:'voice_confirm',count:5,weekly:{updates:[{id:'ayat_karima',count:5}]}}});
    s=(await store.current(group)).counts;assert.equal(s.talbiyah,s0.talbiyah);assert.equal(s.ayat_karima,s0.ayat_karima+12);
  }finally{await store.pool.end();}
});
