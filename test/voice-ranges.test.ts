import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSurahRange,structured,OpenAIExtractor} from '../src/extraction.ts';
import {decideVoice,strictVoiceTranscript} from '../src/voice.ts';
import {applyDeltas,zeroCounts,render} from '../src/catalog.ts';
import {replaceContribution} from '../src/edits.ts';
const ai=new OpenAIExtractor('');
const expected=(start:number,end:number,count:number)=>Array.from({length:end-start+1},(_,i)=>({id:'surah_'+String(start+i).padStart(3,'0'),count}));
const exact='سورہ بقرہ سے سورہ ناس تک';

test('Reported voice issue reproduced and fixed: missing range quantity defaults to exactly one per Surah',async()=>{
  let calls=0;
  const neverAI={extract:async()=>{calls++;throw Error('Unexpected AI fallback');},reconcileVoice:async()=>{calls++;throw Error('Unexpected reconciliation');}};
  const variants=[
    exact,'سورۃ البقرۃ سے سورۃ الناس تک','سورہ بقرہ سے ناس تک',
    'سورہ بقرہ سے لے کر سورہ ناس تک','سورہ بقرہ سے لے کے سورہ ناس تک',
    'سورہ بقرہ سے، سورہ ناس تک۔','سورہ بقرہ سے\nسورہ ناس تک','سورہ بقرہ سے سورہ ناس تک پڑھا ہے',
    'آج میں نے سورۂ بقرہ سے لے کے سورہ ناس تک پڑھ لی ہیں',
    'سورے بکرہ سے سورہ ناس تک','بقرہ سے ناس تک',
    'surah baqra se surah naas tak','surah baqra sa la kr surah nas tk',
    'sorah bakra to an nas','Surah Baqarah through Surah Nas','Surah Baqarah till Surah Nas','سورہ بقرہ تا سورہ ناس',
    'surah 2 to 114','سورہ ۲ سے سورہ ۱۱۴ تک','بقرہ سے سورہ ناس تک',
  ];
  for(const text of variants){
    const parsed=parseSurahRange(text);
    assert.equal(parsed?.kind,'valid',text);
    if(parsed?.kind==='valid')assert.equal(parsed.report.explicitCount,false,text);
    assert.deepEqual(structured(text)?.updates,expected(2,114,1),text);
    const d=await decideVoice(neverAI,[exact,text]);
    assert.equal(d.extraction.intent,'add',text);assert.equal(d.pending,undefined,text);
    assert.deepEqual(d.extraction.updates,expected(2,114,1),text);
  }
  assert.equal(calls,0);
  assert.deepEqual((await strictVoiceTranscript(ai,exact)).updates,expected(2,114,1));
});

test('Explicit counts apply per Surah; numeric endpoints are not quantity evidence',async()=>{
  const cases:[string,number,number,number][]=[
    [exact+' ایک بار',2,114,1],[exact+' دو دفعہ',2,114,2],
    [exact+'، سو بار',2,114,100],['دو بار '+exact,2,114,2],
    ['میں نے '+exact+' 3 بار پڑھی ہیں',2,114,3],
    ['surah 2 to 114 2 bar',2,114,2],['surah 2 to 114 114 bar',2,114,114],
    ['surah 1 to 114',1,114,1],['surah 36 to 36',36,36,1],
    ['surah 108 to 114 ۵ بار',108,114,5],
  ];
  for(const [text,start,end,n] of cases){
    const result=await decideVoice(ai,[text,text]);
    assert.deepEqual(result.extraction.updates,expected(start,end,n),text);
  }
  // One ASR may drop "one time", which does not change the semantic quantity.
  assert.deepEqual((await decideVoice(ai,[exact,exact+' ایک بار'])).extraction.updates,expected(2,114,1));
});

test('Range endpoint or quantity disagreements never become partial updates or numeric confirmation',async()=>{
  const pairs:[string,string][]=[
    [exact,'سورہ بقرہ سے سورہ فلق تک'],
    [exact,'سورہ آل عمران سے سورہ ناس تک'],
    [exact,exact+' دو بار'],
    [exact+' 100 بار',exact+' 1 بار'],
    ['surah 2 to 114','surah 2 to 114 114 bar'],
    ['surah 2 to 114','surah 2 to 114 2 bar'],
    [exact,'سورہ ناس'],
    [exact,''],
    [exact,'سورہ بقرہ سے سورہ ناس'],
    [exact,'سورہ بقرہ سے سورہ ناص تک'],
    [exact,'سورہ بقرہ سے سورہ ناس تک پڑھوں گا'],
    [exact,'سورہ بقرہ سے سورہ ناس تک نہیں پڑھا'],
  ];
  let calls=0;const misleading={extract:async()=>{calls++;return {intent:'add' as const,updates:expected(2,114,1)};}};
  for(const pair of pairs){
    const d=await decideVoice(misleading,pair);
    assert.deepEqual(d.extraction,{intent:'clarify',updates:[]},pair.join(' / '));
    assert.equal(d.pending,undefined);assert.ok(d.clarification);
  }
  assert.equal(calls,0);
});

test('Invalid ranges, incomplete ranges, plans, questions, ambiguous numbers and negation cannot reach AI',async()=>{
  const rejected=[
    'surah 0 to 114','surah 2 to 115',
    'surah 2 to zero','surah 2 to 114 0 بار','surah 2 to 114 -2 بار',
    'surah 2 to 114 1.5 times','surah 2 to 114 1,2 times',
    exact+' 1 یا 2 بار','دو بار '+exact+' تین بار',exact+' تک',
    exact+'؟','کیا '+exact+' پڑھنا ہے؟',exact+' نہیں پڑھا',
    exact+' پڑھوں گا',exact+' پڑھنا ہے','سورہ بقرہ سے',
    'سورہ بقرہ سے سورہ نامعلوم تک','سورہ نامعلوم سے سورہ ناس تک',
  ];
  let calls=0;const misleading={extract:async()=>{calls++;return {intent:'add' as const,updates:expected(2,114,1)};}};
  for(const text of rejected){
    const d=await decideVoice(misleading,[text,text]);
    // 1.1.16: plans, questions and "did not read" are silent; the rest ask. Neither counts.
    assert.ok(['clarify','ignore'].includes(d.extraction.intent),text);assert.equal(d.extraction.updates.length,0,text);
  }
  assert.equal(calls,0);
  assert.equal(parseSurahRange('2 سے 114 تک'),null);
  assert.equal(parseSurahRange('محمد سے نوح تک'),null);
});

test('Mixed ranges and other readings preserve separate amounts and require full agreement',async()=>{
  const text=exact+'؛ درود 100';
  const d=await decideVoice(ai,[text,'سورۃ بقرہ سے سورۃ ناس تک\nدرود پاک سو بار']);
  assert.deepEqual(d.extraction.updates,[...expected(2,114,1),{id:'durood_pak',count:100}]);
  const bareMixed=await decideVoice(ai,['بقرہ سے ناس تک\nدرود 100','بقرہ سے ناس تک؛ درود پاک 100']);
  assert.deepEqual(bareMixed.extraction.updates,[...expected(2,114,1),{id:'durood_pak',count:100}]);
  const wrapped=await decideVoice(ai,[exact+' ایک بار',exact+'\n۱ بار']);
  assert.deepEqual(wrapped.extraction.updates,expected(2,114,1));
  const multiple=await decideVoice(ai,['سورہ فاتحہ سے سورہ بقرہ تک؛ سورہ بقرہ سے سورہ نساء تک 2 بار','surah 1 to 2; surah 2 to 4 2 bar']);
  assert.deepEqual(multiple.extraction.updates,[{id:'surah_001',count:1},{id:'surah_002',count:3},{id:'surah_003',count:2},{id:'surah_004',count:2}]);
  for(const pair of [[text,exact+'؛ درود 10'],[exact+'؛ درود',exact+'؛ درود'],[text,exact],[text,exact+'؛ سورہ اخلاص 100']]){
    assert.equal((await decideVoice(ai,pair as [string,string])).extraction.intent,'clarify',pair.join(' / '));
  }
});

test('Range application leaves other categories and Fatiha unchanged; edit and revoke reverse exactly its contribution',async()=>{
  let counts=applyDeltas(zeroCounts(),[{id:'surah_001',count:5},{id:'surah_002',count:9},{id:'surah_114',count:7},{id:'durood_pak',count:50}]);
  const before={...counts};
  const {extraction}=await decideVoice(ai,[exact,exact]);
  counts=applyDeltas(counts,extraction.updates);
  assert.equal(counts.surah_001,5);assert.equal(counts.surah_002,10);assert.equal(counts.surah_114,8);assert.equal(counts.durood_pak,50);
  assert.equal(render(counts).split('\n').filter(s=>/^\d+\. سورۃ/u.test(s)).length,114);
  const contribution=Object.fromEntries(extraction.updates.map(u=>[u.id,u.count]));
  counts=replaceContribution(counts,contribution,expected(2,114,2));
  assert.equal(counts.surah_002,11);assert.equal(counts.surah_114,9);
  counts=replaceContribution(counts,Object.fromEntries(expected(2,114,2).map(u=>[u.id,u.count])),[]);
  assert.deepEqual(counts,before);
});
