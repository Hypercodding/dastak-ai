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
