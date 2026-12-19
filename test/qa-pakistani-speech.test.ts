// 1.1.16 QA corpus: Punjabi/Urdu mixed speech, village spellings, greetings,
// cut-off voice notes and chat that mentions a zikr. Each case is locked to
// the reviewed result; AI is not available here, so anything that would need
// it fails loudly instead of passing by accident.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OpenAIExtractor} from '../src/extraction.ts';
import {decideVoice} from '../src/voice.ts';
const cases=JSON.parse(readFileSync(new URL('./fixtures/qa-pakistani-speech.json',import.meta.url),'utf8'));
const fmt=(x:any,d?:any)=>{
  if(x.intent==='ignore')return 'silent';
  if(x.intent==='add'){const all=[...x.updates.map((u:any)=>u.id+':'+u.count),...(x.newItems||[]).map((n:any)=>'new['+n.label+']:'+n.count)];return all.length>6?all.length+' items '+all.slice(0,2).join(',')+'…':all.join(',');}
  if(d?.pending)return 'ask-count';
  return 'ask'+(x.reason?'('+x.reason+')':'');
};
test('QA corpus: everyday Pakistani reports, chat and cut-off voice notes',async()=>{
  const ex=new OpenAIExtractor('fake');
  (ex as any).call=async()=>{throw Error('AI_CALLED');};
  for(const c of cases){
    let got:string;
    if(c.v){const d=await decideVoice(ex as any,c.v);got=fmt(d.extraction,d);}
    else got=fmt(await ex.extract(c.t));
    assert.equal(got,c.want,(c.t||c.v.join(' ‖ '))+' ['+c.cat+']');
  }
  assert.ok(cases.length>200);
});

// 1.1.16: a member sends only "1000" (no voice note waiting), then edits it to
// "استغفار 1000". The edit is a normal report and must be counted once.
test('PostgreSQL: a bare number later edited into a full report is accepted',{skip:!process.env.TEST_DATABASE_URL},async()=>{
  const {Store}=await import('../src/db.ts');
  const {randomBytes}=await import('node:crypto');
  const {entries}=await import('../src/catalog.ts');
  const store=new Store(process.env.TEST_DATABASE_URL!),group='bare-edit-'+randomBytes(6).toString('hex');
  try{
    await store.init();
    const zero=Object.fromEntries(entries.map(e=>[e.id,0]));
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zero} as any});
    await store.record({group,id:'num',actor:'bary',admin:false,action:{type:'voice_confirm',count:1000}});
    assert.equal((await store.current(group)).counts.durood_pak,0);
    await store.record({group,id:'e1',actor:'bary',admin:false,action:{type:'edit',target:'num',version:Date.now(),updates:[{id:'durood_pak',count:1000}]}});
    assert.equal((await store.current(group)).counts.durood_pak,1000);
    const rejected=(await store.pool.query("SELECT count(*)::int n FROM dastak_outbox WHERE group_id=$1 AND convert_from(body::bytea,'UTF8') LIKE '%قابلِ ترمیم نہیں%'",[group]).catch(()=>({rows:[{n:0}]}))).rows[0].n;
    assert.equal(rejected,0);
    await store.record({group,id:'e2',actor:'bary',admin:false,action:{type:'edit',target:'num',version:Date.now()+1000,updates:[{id:'durood_pak',count:1200}]}});
    assert.equal((await store.current(group)).counts.durood_pak,1200,'second edit replaces, not adds');
  }finally{await store.pool.end();}
});
