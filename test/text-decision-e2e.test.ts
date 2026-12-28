// End to end through the bot's own decision code and the database: what each
// message adds, asks or ignores, and that the totals are exactly the sum.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/db.ts';
import {zeroCounts} from '../src/catalog.ts';
import {OpenAIExtractor} from '../src/extraction.ts';
import {decideText} from '../src/text-decision.ts';
const url=process.env.TEST_DATABASE_URL;
const ai=new OpenAIExtractor('fake');(ai as any).call=async()=>{throw Error('AI_CALLED');};
test('PostgreSQL e2e: real forwards of 26 Dec give the right totals',{skip:!url},async()=>{
  const store=new Store(url!),group='e2e-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    await store.record({group,id:'z',actor:'admin',admin:true,action:{type:'weekly_set',label:'آیت کریمہ'}});
    const msgs:[string,string][]=[
      ['1 Tasbeeh Ya Salaam Ya Allah\n1 Tasbeeh Ya Wali Ya Nasir\n1 Tasbeeh Ya Zul Jalali Wal Ikram','add'],
      ['Surah rehman\nDarod taj','add'],
      ['استغفار 10٫000\nدرود ابراہیم 200\nدرود تاج 200','add'],
      ['سورہ الکہف\nسورہ مزمل\nسورہ فاتحہ 11\nدرود تاج\nدرود تنجینا','add'],
      ['استغفار \nٹوٹل۔ 4,40,144','reply'],
      ['درود پاک','add'],
      ['ذاکرہ خاتون\nدرود پاک 100','add'],
      ['فاطمہ\n3200','voice_confirm'],
      ['آج کا ذکر 500','add'],
      ['Ya Wali Ya Nasir 100','add'],
    ];
    let i=0;
    for(const [text,want] of msgs){
      const current=await store.current(group);
      const a=await decideText({text,explicit:false,custom:current.custom_items||[],current,ai});
      assert.equal(a?.type,want,text);
      if(a)await store.record({group,id:'m'+(++i),actor:'u'+i,admin:false,action:a});
    }
    const s=await store.current(group);const c=s.counts as Record<string,number>;
    const lab=(l:string)=>(s.custom_items||[]).find(x=>x.label===l)?.id!;
    assert.equal(c.ya_salam,100);assert.equal(c.dhul_jalal,100);
    assert.equal(c[lab('یا ولی یا نصیر')],200,'100 from the list + 100 alone, one line');
    assert.equal(c.surah_055,1);assert.equal(c.durood_taj,1+200+1);
    assert.equal(c[lab('استغفار')],10000);assert.equal(c.durood_pak,200+1+100,'Ibrahimi 200 + alone 1 + named 100');
    assert.equal(c.surah_018,1);assert.equal(c.surah_073,1);assert.equal(c.surah_001,11);assert.equal(c.durood_tanjina,1);
    assert.equal(c.ayat_karima,3200+500,'weekly zikr: bare 3200 + «آج کا ذکر 500»');
  }finally{await store.pool.end();}
});
test('PostgreSQL e2e 28 Dec: «سورہ فاتح», «Surah kusar(10)», «Surah Al_Baqarah last Verse (10 )» are saved',{skip:!url},async()=>{
  const store=new Store(url!),group='e2e28-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    const send=async(id:string,text:string)=>{const current=await store.current(group);const a=await decideText({text,explicit:false,custom:current.custom_items||[],current,ai});assert.equal(a?.type,'add',text);await store.record({group,id,actor:'u',admin:false,action:a!});};
    await send('a','سورہ فاتح');
    await send('b','Surah Al_Baqarah last Verse (10 )\nSurah kusar(10)\nدرود پاک 5');
    await send('c','سورہ بقرہ کی آخری آیات 2');
    const s=await store.current(group);const c=s.counts as Record<string,number>;
    assert.equal(c.surah_001,1);assert.equal(c.surah_108,10);assert.equal(c.durood_pak,5);
    assert.equal(c.surah_002??0,0,'the last verses are not the whole Surah');
    const last=(s.custom_items||[]).filter(x=>x.label==='بقرہ کی آخری آیات');
    assert.equal(last.length,1,'one line for every spelling');assert.equal(c[last[0].id],12);
  }finally{await store.pool.end();}
});
test('A message naming a Surah is never dropped silently',async()=>{
  const ai2=new OpenAIExtractor('fake');(ai2 as any).call=async()=>({intent:'ignore',updates:[]});
  const cur={group_id:'g',period:1,seeded:true,counts:zeroCounts(),custom_items:[]} as any;
  const a:any=await decideText({text:'سورہ کوئی نامعلوم',explicit:false,custom:[],current:cur,ai:{extract:async()=>({intent:'ignore',updates:[]}) as any}});
  assert.equal(a?.type,'reply');
});
