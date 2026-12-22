import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/db.ts';
import {sampleCounts} from '../src/catalog.ts';
import {command} from '../src/commands.ts';
import {OpenAIExtractor} from '../src/extraction.ts';
import {applyWeekly,weeklyGeneric} from '../src/list-confirm.ts';
const url=process.env.TEST_DATABASE_URL;
const ai=new OpenAIExtractor('');

test('v1.1.21 weekly zikr: «ذکر 3200», «Zikar\\n3200», «zikr 3,200 bar» all go to the week\'s zikr',async()=>{
  for(const t of ['ذکر 3200','Zikar \n3200','zikr 3,200 bar','zikar 3200'])
    assert.deepEqual((await ai.extract(applyWeekly(t,'یا سلام'),false,[])).newItems?.map(n=>[n.label,n.count]),[['یا سلام',3200]],t);
  assert.deepEqual((await ai.extract(applyWeekly('ذکر 100','آیت الکرسی'),false,[])).updates,[{id:'ayat_kursi',count:100}]);
  assert.equal(applyWeekly('درود پاک 100','یا سلام'),'درود پاک 100','named reports are untouched');
  assert.equal(applyWeekly('ذکر 3200',null),'ذکر 3200');
  assert.equal(weeklyGeneric('سورہ 2 3 بار'),false);
  assert.equal(applyWeekly('ذاکرہ خاتون\nذکر 10000\nسورہ اخلاص 23500','یا سلام'),'ذاکرہ خاتون\nیا سلام 10000\nسورہ اخلاص 23500');
});
test('v1.1.21 /zikr command',()=>{
  assert.deepEqual(command('/zikr یا سلام'),{type:'weekly_set',label:'یا سلام'});
  assert.deepEqual(command('/zikr'),{type:'weekly_show'});
  assert.deepEqual(command('/zikr clear'),{type:'weekly_set',label:''});
  assert.equal(command('/zikr ذکر').type,'reply');assert.equal(command('/zikr 100').type,'reply');
});
test('PostgreSQL v1.1.21 weekly zikr: admin only, shown, cleared by the weekly reset',{skip:!url},async()=>{
  const store=new Store(url!),group='weekly-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    const body=async(id:string)=>(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[group,id])).rows[0]?.body as string|undefined;
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:sampleCounts()}});
    await store.record({group,id:'m1',actor:'bob',admin:false,action:{type:'weekly_set',label:'یا سلام'}});
    assert.equal((await store.current(group)).weekly_zikr??null,null,'members cannot set it');
    await store.record({group,id:'a1',actor:'admin',admin:true,action:{type:'weekly_set',label:'یا سلام'}});
    const s=await store.current(group);
    assert.equal(s.weekly_zikr,'یا سلام');assert.equal(s.weekly_period,s.period);
    assert.match((await body('a1'))!,/یا سلام/u);
    await store.record({group,id:'show',actor:'bob',admin:false,action:{type:'weekly_show'}});
    assert.match((await body('show'))!,/یا سلام/u);
    await store.pool.query('UPDATE dastak_state SET period=period+1 WHERE group_id=$1',[group]);
    await store.record({group,id:'show2',actor:'bob',admin:false,action:{type:'weekly_show'}});
    assert.match((await body('show2'))!,/مقرر نہیں/u,'a new week needs a new zikr');
  }finally{await store.pool.end();}
});
test('PostgreSQL v1.1.25: a bare number goes to the weekly zikr; without one it is left alone',{skip:!url},async()=>{
  const store=new Store(url!),group='bare-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:sampleCounts()}});
    const start=(await store.current(group)).counts.ayat_kursi??0;
    const weekly=(await ai.extract('آیت الکرسی 3200',false,[]));
    await store.record({group,id:'b1',actor:'bob',admin:false,action:{type:'voice_confirm',count:3200,weekly:{updates:weekly.updates,newItems:weekly.newItems}}});
    assert.equal((await store.current(group)).counts.ayat_kursi,start+3200);
    await store.record({group,id:'b2',actor:'bob',admin:false,action:{type:'voice_confirm',count:50}});
    assert.equal((await store.current(group)).counts.ayat_kursi,start+3200,'no weekly zikr: not counted');
    await store.record({group,id:'u1',actor:'admin',admin:true,action:{type:'undo',target:'b1'}});
    assert.equal((await store.current(group)).counts.ayat_kursi,start,'undo takes it back');
  }finally{await store.pool.end();}
});
