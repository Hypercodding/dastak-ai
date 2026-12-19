import test from 'node:test';
import assert from 'node:assert/strict';
import {OpenAIExtractor,structured,validateExtraction} from '../src/extraction.ts';
import {decideVoice,verifyVoice,countOnly,applyVoiceCount} from '../src/voice.ts';
import {zeroCounts,mergeNewZikr,applyDeltas,HAFIZ_VERSE,QADIR_PHRASE,resolveName,validNewZikr,type NewZikr} from '../src/catalog.ts';
const ai=new OpenAIExtractor('');
const label='إِنَّ رَبِّي عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ';
test('Distinct typed devotional phrases preserve their exact name and count',()=>{
  let custom:ReturnType<typeof mergeNewZikr>['custom']=[];
  for(const [text,expected,count] of [
    ['ان ربی علی کل شیء حفیظ سو دفعہ پڑھا ہے',HAFIZ_VERSE,100],
    ['ان ربی علی کل شئی قدیر 100',QADIR_PHRASE,100],
    ['ya muhayyu 100 bar','یا محیی',100],
    ['یا محیی 1','یا محیی',1],
    ['یا محیی','یا محیی',1],
    ['یا محیی، سو بار','یا محیی',100],
  ] as const){
    const e=structured(text,false,custom);
    assert.equal(e?.intent,'add',text);
    const merged=mergeNewZikr(custom,e?.newItems||[]);
    custom=merged.custom;
    const updates=[...e!.updates,...merged.updates];
    assert.equal(updates.length,1);
    assert.equal(custom.find(x=>x.id===updates[0].id)?.label,expected);
    assert.equal(updates[0].count,count);
  }
  assert.equal(custom.length,3);
  assert.notEqual(resolveName(HAFIZ_VERSE,custom),resolveName(QADIR_PHRASE,custom));
  assert.equal(resolveName('یا حی یا قیوم',custom),'hayy_qayyum');
});
test('Known individual voice invocation has correct explicit count and separate entry',async()=>{
  const d=await decideVoice(ai,['یا محیی سو دفعہ','یا محیو 100 بار']);
  assert.equal(d.extraction.intent,'add');
  assert.equal(d.extraction.newItems?.[0].label,'یا محیی');
  assert.equal(d.extraction.newItems?.[0].count,100);
  assert.equal((await decideVoice(ai,['یا محیی 1 بار','یا محیی 1 دفعہ'])).extraction.newItems?.[0].count,1);
  const missing=await decideVoice(ai,['یا محیی','یا محیو']);
  assert.equal(missing.extraction.intent,'clarify');assert.ok(missing.pending);
  assert.equal(applyVoiceCount(missing.pending!,100).newItems?.[0].count,100);
  const mismatch=await decideVoice(ai,['یا محیی 100','یا حی یا قیوم 100']);
  assert.equal(mismatch.extraction.intent,'clarify');
});
test('A known specific name without a reliable number yields a confirmation candidate',async()=>{
  const decision=await decideVoice(ai,['تلبیہ گیارہ دفعہ','تلبیہ ایک دفعہ']);
  assert.equal(decision.extraction.intent,'clarify');assert.ok(decision.pending);
  assert.equal(applyVoiceCount(decision.pending!,11).updates[0].count,11);
  assert.equal((await decideVoice(ai,['الحمدللہ','الحمدللہ'])).pending,undefined);
  assert.equal(countOnly('سو دفعہ'),100);assert.equal(countOnly('100'),100);assert.equal(countOnly('درود 100'),null);
  assert.equal(countOnly('100 200'),null);assert.equal(countOnly('-100'),null);assert.equal(countOnly('0'),null);assert.equal(countOnly('0',true),0);
});
test('Historical mislabeled aliases cannot cross protected zikr boundaries',()=>{
  const old=[{id:'custom_hafiz',label:HAFIZ_VERSE,aliases:[QADIR_PHRASE]},{id:'custom_hayy',label:'یا حی',aliases:['ya muhayyu']}];
  const e=structured('ya muhayyu 100 bar',false,old)!;
  assert.equal(e.newItems?.[0].label,'یا محیی');
  assert.equal(structured(QADIR_PHRASE+' 100',false,old)?.newItems?.[0].label,QADIR_PHRASE);
  assert.ok(!validNewZikr({label:HAFIZ_VERSE,sourceName:QADIR_PHRASE,count:100}));
  assert.ok(!validNewZikr({label:'یا حی یا قیوم',sourceName:'ya muhayyu',count:100}));
  assert.ok(!validNewZikr({label:'یا محیی',sourceName:'یا حی',count:100}));
});
test('AI fallback cannot invent compound name or swap protected names',()=>{
  const wrong={intent:'add',updates:[{id:'hayy_qayyum',count:100}]};
  assert.equal(validateExtraction(wrong,[],'یا محیی 100').intent,'clarify');
  assert.equal(validateExtraction(wrong,[],'یا حی 100').intent,'clarify');
  assert.equal(validateExtraction(wrong,[],'یا حی یا قیوم 100').intent,'add');
  const custom=[{id:'custom_hafiz',label:HAFIZ_VERSE,aliases:[QADIR_PHRASE]}];
  assert.equal(validateExtraction({intent:'add',updates:[{id:'custom_hafiz',count:100}]},custom,QADIR_PHRASE+' 100').intent,'clarify');
});
test('Joint AI resolves alternate spellings only when both audio counts agree',async()=>{
  const mock={extract:async()=>({intent:'clarify' as const,updates:[]}),reconcileVoice:async()=>({newItem:{label:'سبحان اللہ العظیم',sourceName:'سبحان اللہ العظیم'}})};
  const ok=await verifyVoice(mock,['سبحان اللہ العظیم 100','سبحان الله العظیم 100']);
  assert.equal(ok.intent,'add');assert.equal(ok.newItems?.[0].count,100);
  assert.equal((await verifyVoice(mock,['سبحان اللہ العظیم 100','سبحان الله العظیم 1'])).intent,'clarify');
  assert.equal((await verifyVoice(mock,['سبحان اللہ العظیم','سبحان الله العظیم 100'])).intent,'clarify');
});
test('Joint fallback cannot override contradictory known Surah names',async()=>{
  let calls=0;const mock={extract:ai.extract.bind(ai),reconcileVoice:async()=>{calls++;return {id:'surah_001'};}};
  assert.equal((await verifyVoice(mock,['surah fatiha 100','surah baqara 100'])).intent,'clarify');assert.equal(calls,0);
});
test('Reconciliation response must cite fragments from both transcripts; actual count stays outside AI',async()=>{
  const old=globalThis.fetch,extractor=new OpenAIExtractor('fake');
  try{
    const reply=(firstSource:string,secondSource:string)=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({match:true,id:'',label,firstSource,secondSource})}}]}));
    globalThis.fetch=async()=>reply('ان ربی علی کل شئی حفیز','ان ربی علی کل شئی حفیظ');
    assert.ok(await extractor.reconcileVoice(['ان ربی علی کل شئی حفیز 100','ان ربی علی کل شئی حفیظ 100']));
    globalThis.fetch=async()=>reply('ان ربی علی کل شئی حفیز','fabricated fragment');
    assert.equal(await extractor.reconcileVoice(['ان ربی علی کل شئی حفیز 100','ان ربی علی کل شئی حفیظ 100']),null);
  }finally{globalThis.fetch=old;}
});

test('Observed correlated ASR endings demand explicit NAME plus quantity, even when both transcripts agree',async()=>{
  const names=['ان ربی علی کل شیء قدیر','ان ربی علی کل شیء حفیظ','ان ربی علی کل شیء نفیس'];
  let calls=0;
  const misleading={extract:async()=>{calls++;return {intent:'add' as const,updates:[],newItems:[{label:HAFIZ_VERSE,sourceName:HAFIZ_VERSE,count:100}]};}};
  for(const first of names)for(const second of names){
    const d=await decideVoice(misleading,[first+' 100',second+' 100']);
    assert.equal(d.extraction.intent,'clarify');
    assert.equal(d.pending,undefined);
    assert.ok(d.clarification?.includes(QADIR_PHRASE));
    assert.ok(d.clarification?.includes(HAFIZ_VERSE));
  }
  assert.equal(calls,0);
  assert.equal((await decideVoice(misleading,[names[0],'سورہ فاتحہ 100'])).pending,undefined);
});
test('ASR prompts use distinct glossary and independent transcription paths without invented number examples',async()=>{
  const prompts:string[]=[];
  const old=globalThis.fetch;
  try{
    globalThis.fetch=async(_url,opts)=>{
      const form=opts?.body as FormData;
      prompts.push(String(form.get('prompt')));
      return new Response(JSON.stringify({text:'ان ربی علی کل شیء حفیظ'}));
    };
    const extractor=new OpenAIExtractor('fake','gpt-4.1-mini','gpt-4o-mini-transcribe');
    extractor.audioMp3=async()=>Buffer.from('fixture');
    await extractor.transcribeTwice(Buffer.from('fixture'));
    assert.equal(prompts.length,2);
    assert.equal(prompts.filter(p=>p.includes('یا محیی')).length,1);
    assert.ok(prompts.every(p=>!p.includes('11')&&!p.includes('100')));
  }finally{globalThis.fetch=old;}
});

test('Actual bilingual transcripts: even apparently exact Hafiz cannot auto-count an ambiguous recording',async()=>{
  const transcripts:[string,string]=[
    'إِنَّ رَبِّي عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ، سو بار۔',
    'إِنَّ رَبِّي عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ. سو بار۔'
  ];
  const d=await decideVoice(ai,transcripts);
  assert.equal(d.extraction.intent,'clarify');assert.equal(d.pending,undefined);
  const typed=structured(QADIR_PHRASE+' 100',false)!;
  const merged=mergeNewZikr([],typed.newItems!);
  assert.equal(merged.custom[0].label,QADIR_PHRASE);
  assert.equal(applyDeltas(zeroCounts(merged.custom),merged.updates,merged.custom)[merged.custom[0].id],100);
});
test('Missing count on a confusable ending cannot enable bare-number confirmation',async()=>{
  const d=await decideVoice(ai,['إِنَّ رَبِّيَ عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ.','إِنَّ رَبِّي عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ.']);
  assert.equal(d.extraction.intent,'clarify');assert.equal(d.pending,undefined);
});
test('New default ASR submits original Opus and processed PCM with Arabic+Urdu hints, no target phrase or count',async()=>{
  const extractor=new OpenAIExtractor('fake');
  const original=Buffer.from('OggSfixture');
  extractor.audioWav=async bytes=>{assert.deepEqual(bytes,original);return Buffer.from('RIFFfixture');};
  const forms:FormData[]=[];
  const old=globalThis.fetch;
  try{
    globalThis.fetch=async(_url,opts)=>{
      const form=opts?.body as FormData;forms.push(form);
      const file=form.get('file') as File;
      const text=file.type==='audio/ogg'?'إِنَّ رَبِّي عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ، سو بار۔':'إِنَّ رَبِّي عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ. سو بار۔';
      return new Response(JSON.stringify({text}));
    };
    const transcripts=await extractor.transcribeTwice(original);
    assert.equal(forms.length,2);
    for(const f of forms){
      assert.equal(f.get('model'),'gpt-transcribe');
      assert.deepEqual(f.getAll('languages[]'),['ur','ar']);
      assert.equal(f.has('language'),false);
      assert.equal(f.has('keywords[]'),false);
      assert.ok(!String(f.get('prompt')).includes(label));
      assert.ok(!String(f.get('prompt')).includes('100'));
    }
    assert.equal((forms[0].get('file') as File).type,'audio/ogg');
    assert.equal((forms[1].get('file') as File).type,'audio/wav');
    assert.equal((await decideVoice(ai,transcripts)).extraction.intent,'clarify');
  }finally{globalThis.fetch=old;}
});
