import test from 'node:test';
import assert from 'node:assert/strict';
import {OpenAIExtractor,structured} from '../src/extraction.ts';
import {decideVoice} from '../src/voice.ts';
const ai=new OpenAIExtractor('');
const expected=(start:number,end:number,count:number)=>Array.from({length:end-start+1},(_,i)=>({id:'surah_'+String(start+i).padStart(3,'0'),count}));
test('Numbered Surahs: ordinal is never the quantity, including spoken Urdu numbers',async()=>{
  const cases:[string,number,number][]=[
    ['سورہ دو',2,1],['سورہ نمبر ۲',2,1],['surah no. 2',2,1],['sorah number 114',114,1],
    ['surah 2 3 bar',2,3],['سورہ نمبر چھ پانچ دفعہ',6,5],['surah 36 36 times',36,36],
  ];
  for(const [t,id,n] of cases){
    assert.deepEqual(structured(t)?.updates,expected(id,id,n),t);
    assert.deepEqual((await decideVoice(ai,[t,t])).extraction.updates,expected(id,id,n),t);
  }
  for(const t of ['surah 0','surah number 115','surah 2 0 times','surah 2 -1 times','surah 2 1.2 times'])assert.equal(structured(t)?.intent,'clarify',t);
  for(const pair of [['surah 2','surah 2 2 bar'],['surah 2 2 bar','surah 2 3 bar'],['surah 2','surah 3']]){
    assert.equal((await decideVoice(ai,pair as [string,string])).extraction.intent,'clarify',pair.join(' / '));
  }
});
test('Conjunctions, completed Urdu sentences and spoken compound quantities retain each count',async()=>{
  const inputs:[string,Array<{id:string;count:number}>][]=[
    ['سورہ فاتحہ دو بار اور درود پاک 100',[{id:'surah_001',count:2},{id:'durood_pak',count:100}]],
    ['Surah Fatiha 2 and Surah Fatiha 3',[{id:'surah_001',count:5}]],
    ['sorah fatiha aur sorah naas',[...expected(1,1,1),...expected(114,114,1)]],
    ['آج میں نے سورہ فاتحہ پڑھی ہے',expected(1,1,1)],
    ['Aaj maine baqarah se yaseen tak ki saari suratein ek baar parhi hain',expected(2,36,1)],
    ['سورہ بقرہ سے سورہ ناس تک اور تلبیہ 11',[...expected(2,114,1),{id:'talbiyah',count:11}]],
    ['darood two hundred and fifty',[{id:'durood_pak',count:250}]],
    ['پہلا کلمہ 52,500',[{id:'kalima_1',count:52500}]],
  ];
  for(const [t,deltas] of inputs){
    assert.deepEqual(structured(t)?.updates,deltas,t);
    assert.deepEqual((await decideVoice(ai,[t,t])).extraction.updates,deltas,t);
  }
  // v1.1.13: a zikr reported without a count asks for the count instead of guessing 1.
  assert.deepEqual(structured('میں نے درود پاک پڑھا ہے'),{intent:'clarify',updates:[],reason:'needs_count'});
});
test('Voice missing count defaults to 1 for marked Surahs and Qul sets only; mismatches remain uncounted',async()=>{
  assert.deepEqual((await decideVoice(ai,['سورہ فاتحہ','sorah fatiha 1 bar'])).extraction.updates,expected(1,1,1));
  assert.equal((await decideVoice(ai,['sorah fatiha','sorah fatiha 100'])).extraction.intent,'clarify');
  const quls=[109,112,113,114].map(n=>expected(n,n,1)[0]);
  assert.deepEqual((await decideVoice(ai,['چاروں قل','four quls 1'])).extraction.updates,quls);
  assert.equal((await decideVoice(ai,['four quls','four quls 4'])).extraction.intent,'clarify');
  assert.equal((await decideVoice(ai,['درود پاک پڑھا ہے اور سورہ فاتحہ 1','درود پاک پڑھا ہے اور سورہ فاتحہ 1'])).extraction.intent,'clarify');
  assert.equal((await decideVoice(ai,['تلبیہ 0','تلبیہ 0'])).extraction.intent,'clarify');
  // v1.1.13: speech-to-text adds ؟ to statements. Without a question word it is a report;
  // with one ("کیا … پڑھی؟") it is a question and gets no reply.
  assert.deepEqual((await decideVoice(ai,['سورہ فاتحہ؟','سورہ فاتحہ؟'])).extraction.updates,expected(1,1,1));
  assert.equal((await decideVoice(ai,['کیا آپ نے سورہ فاتحہ پڑھی؟','کیا آپ نے سورہ فاتحہ پڑھی؟'])).extraction.intent,'ignore');
});
test('Adversarial AI range response must preserve independently recognized boundaries and count',async()=>{
  const old=globalThis.fetch,extractor=new OpenAIExtractor('fake');
  let response:unknown;
  globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]}));
  try{
    const text='surah baqra se surah yaseenx tak 2 bar';
    const range=(startId:string,endId:string,count:number)=>({intent:'add',updates:[],newItems:[],ranges:[{startId,endId,count}]});
    response=range('surah_002','surah_036',2);
    assert.deepEqual((await extractor.extract(text)).updates,expected(2,36,2));
    response=range('surah_001','surah_036',2);
    assert.equal((await extractor.extract(text)).intent,'clarify');
    response=range('surah_002','surah_036',1);
    assert.equal((await extractor.extract(text)).intent,'clarify');
    response={intent:'add',updates:[{id:'surah_002',count:2}],newItems:[],ranges:[]};
    assert.equal((await extractor.extract(text)).intent,'clarify');
    response=range('surah_002','surah_036',1);
    assert.deepEqual((await extractor.extract('surah baqra se surah yaseenx tak')).updates,expected(2,36,1));
    // 1.1.16: a future plan is ordinary chat: silent, never counted.
    assert.equal((await extractor.extract('sorah baqra se surah yaseenx tak پڑھوں گا')).intent,'ignore');
  }finally{globalThis.fetch=old;}
});
test('AI cannot change single explicit amount, invent a count, or overwrite separately parsed known clauses',async()=>{
  const old=globalThis.fetch,extractor=new OpenAIExtractor('fake');
  let response:unknown, calls=0;
  globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]}));};
  try{
    const result=(count:number)=>({intent:'add',updates:[{id:'surah_002',count}],newItems:[],ranges:[]});
    response=result(1);assert.equal((await extractor.extract('sorah baqaraahz 11')).intent,'clarify');
    response=result(11);assert.deepEqual((await extractor.extract('sorah baqaraahz 11')).updates,expected(2,2,11));
    response=result(100);assert.equal((await extractor.extract('sorah baqaraahz')).intent,'clarify');
    response={intent:'add',updates:[{id:'durood_pak',count:11}],newItems:[],ranges:[]};
    assert.equal((await extractor.extract('sorah baqaraahz 11')).intent,'clarify');
    response=result(11);assert.equal((await extractor.extract('sorah baqaraahz 11 or 12')).intent,'clarify');
    response={intent:'add',updates:[{id:'surah_002',count:100},{id:'talbiyah',count:11}],newItems:[],ranges:[]};
    assert.equal((await extractor.extract('baqaraahz 100 talbiyya 11')).intent,'add');
    response={intent:'add',updates:[{id:'surah_002',count:100},{id:'talbiyah',count:100}],newItems:[],ranges:[]};
    assert.equal((await extractor.extract('baqaraahz 100 talbiyya 11')).intent,'clarify');
    response=result(11);calls=0;
    assert.deepEqual((await extractor.extract('darood 100 اور sorah baqaraahz 11')).updates,[{id:'durood_pak',count:100},...expected(2,2,11)]);
    assert.equal(calls,1);
    response=result(100);
    assert.equal((await extractor.extract('darood 100 اور sorah baqaraahz 11')).intent,'clarify');
    calls=0;assert.equal((await extractor.extract('surah fatiha 100?')).intent,'ignore');assert.equal(calls,0);
  }finally{globalThis.fetch=old;}
});
