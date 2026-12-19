import test from 'node:test';
import assert from 'node:assert/strict';
import {render,zeroCounts,applyDeltas,mergeNewZikr,resolveName,validNewZikr,sampleCounts,MAX_CUSTOM_ZIKR,type CustomZikr} from '../src/catalog.ts';
import {structured,validateExtraction,OpenAIExtractor} from '../src/extraction.ts';
import {command} from '../src/commands.ts';
test('New zikr is created only on a valid reading, stored separately and repeats reuse the same item',()=>{
  const first=structured('astaghfar 100')!;assert.equal(first.intent,'add');assert.deepEqual(first.newItems,[{label:'استغفار',sourceName:'astaghfar',count:100}]);
  const merged=mergeNewZikr([],first.newItems!);assert.equal(merged.custom.length,1);const id=merged.custom[0].id;
  let counts=applyDeltas(zeroCounts(merged.custom),merged.updates,merged.custom);assert.equal(counts[id],100);
  const second=structured('astaghfirullah 50',false,merged.custom)!;const reused=mergeNewZikr(merged.custom,second.newItems||[]);assert.equal(reused.custom.length,1);assert.equal(reused.custom[0].id,id);counts=applyDeltas(counts,[...second.updates,...reused.updates],reused.custom);assert.equal(counts[id],150);
  assert.equal(resolveName('astaghfar',reused.custom),id);assert.equal(resolveName('astaghfirullah',reused.custom),id);
  assert.equal(structured('استغفار 20',false,reused.custom)?.updates[0].id,id);
  assert.equal(structured('astaghfar'),null);
  const formatted=render(counts,reused.custom);assert.match(formatted,/رب انی لما انزلت۔ 0\nاستغفار=150\n\nدرود پاک۔ 0/);assert.match(formatted,/114\. سورۃ الناس=0$/);
  assert.equal(zeroCounts(reused.custom)[id],0);assert.deepEqual(command('/set استغفار=25',undefined,undefined,reused.custom),{type:'set',id,count:25});
});
test('Custom zikr prevents duplicate fixed items, invalid aliases, and unknown Surahs',()=>{
  const fixed=mergeNewZikr([],[{label:'درود شریف',sourceName:'darood',count:10}]);assert.deepEqual(fixed,{custom:[],updates:[{id:'durood_pak',count:10}]});
  assert.throws(()=>mergeNewZikr([],[{label:'سورہ نامعلوم',sourceName:'surah unknown',count:1}]));
  assert.equal(validNewZikr({label:'استغفار',sourceName:'astaghfar',count:100},'unrelated message'),false);
  assert.equal(validNewZikr({label:'hello',sourceName:'hello',count:100}),false);
  assert.equal(validNewZikr({label:'استغفار ۱',sourceName:'astaghfar',count:100}),false);
  assert.throws(()=>validateExtraction({intent:'add',updates:[],newItems:[{label:'استغفار',sourceName:'not in the text',count:100}]},[],'astaghfar 100'));
});
test('AI can classify a legitimate previously unlisted zikr but must provide the reported source name',async()=>{
  const ai=new OpenAIExtractor('fake'),old=globalThis.fetch;try{
    globalThis.fetch=async (_url,init)=>{const body=JSON.parse(String(init?.body));assert.ok(body.response_format.json_schema.schema.required.includes('newItems'));return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'add',updates:[],ranges:[],newItems:[{label:'یا لطیف',sourceName:'ya lateef',count:125}]})}}]}));};
    const result=await ai.extract('I recited ya lateef 125 times');assert.equal(result.newItems?.[0].label,'یا لطیف');const x=mergeNewZikr([],result.newItems!);assert.equal(render(applyDeltas(zeroCounts(x.custom),x.updates,x.custom),x.custom).includes('یا لطیف=125'),true);
  }finally{globalThis.fetch=old;}
});
