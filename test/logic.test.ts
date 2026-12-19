import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {entries,render,sampleCounts,zeroCounts,parseSeed,resolveName,applyDeltas,isSnapshot} from '../src/catalog.ts';
import {structured,validateExtraction,OpenAIExtractor,expandSurahRange} from '../src/extraction.ts';
import {command} from '../src/commands.ts';
import {seal,unseal,encryptionKey} from '../src/auth.ts';
import {randomBytes} from 'node:crypto';
test('143 fixed entries; 114 Quran Surahs in numerical order',()=>{
  assert.equal(entries.length,143);
  assert.equal(new Set(entries.map(e=>e.id)).size,143);
  assert.equal(entries.filter(e=>e.id.startsWith('surah_')).length,114);
  const s=render(sampleCounts());
  assert.equal(s,readFileSync(new URL('../data/example-old-totals.txt',import.meta.url),'utf8').trimEnd());
  assert.deepEqual(parseSeed(s),sampleCounts());
  assert.deepEqual(parseSeed(render(zeroCounts())),zeroCounts());
  assert.match(s,/درود پاک۔ 4,58,671/);
  assert.match(s,/114\. سورۃ الناس=204$/);
});
test('strict seed, no missing lines or silently invalid counts',()=>{
  assert.throws(()=>parseSeed('درود پاک 500'));
  assert.throws(()=>parseSeed(render(sampleCounts()).replace('اللہ=1299','اللہ=-1')));
  assert.throws(()=>parseSeed(render(sampleCounts()).replace('پہلا کلمہ=52,900','پہلا کلمہ=')));
});
test('user example Surahs; bare Fatir is one',()=>{
  const message='سورۃ سبا 1\nسورہ المومنون ۔1\nسورہ النور ۔1\nسورہ الفرقان ۔1\nسورہ شعراء ۔1\nسورہ النمل ۔1\nسورہ القصص۔ 1\nسورہ العنکبوت۔1\nسورہ فاطر';
  const result=structured(message);
  assert.equal(result?.intent,'add');
  assert.equal(result?.updates.length,9);
  const c=applyDeltas(sampleCounts(),result!.updates);
  for(const id of ['surah_034','surah_023','surah_024','surah_025','surah_026','surah_027','surah_028','surah_029','surah_035'])assert.equal(c[id],3);
  assert.equal(c.durood_pak,458671);
});
test('Urdu, Roman and Arabic numeral counts with aliases',()=>{
  assert.deepEqual(structured('۵۰۰ درود پاک\nAllahus Samad 100\nسورہ یاسین ۲')?.updates,[{id:'durood_pak',count:500},{id:'allahus_samad',count:100},{id:'surah_036',count:2}]);
  assert.equal(resolveName('سورہ بنی اسرائیل'),'surah_017');
  assert.equal(resolveName('سورۃ الرحمن'),'surah_055');
  assert.equal(resolveName('سورہ غافر'),'surah_040');
  assert.equal(resolveName('سورہ الم نشرح'),'surah_094');
  assert.equal(resolveName('سورہ الناس'),'surah_114');
});
test('overlapping azkar must be independent',()=>{
  const a=structured('اللہ الصمد 100\nسبحان اللہ وبحمدہ 50\nدرود تاج 3')!;
  const c=applyDeltas(sampleCounts(),a.updates);
  assert.equal(c.allah,1299);assert.equal(c.allahus_samad,18756);assert.equal(c.subhanallah,411);
  assert.equal(c.subhan_bihamdihi,150);assert.equal(c.durood_pak,458671);assert.equal(c.durood_taj,25);
});
test('counts are validated and bare common praise does not fast-path',()=>{
  assert.equal(structured('سبحان اللہ'),null);
  // v1.1.13: a spaced dash is a separator, not a minus sign; '-500' stays negative.
  assert.deepEqual(structured('درود پاک - 500')?.updates,[{id:'durood_pak',count:500}]);
  assert.equal(structured('درود پاک -500')?.intent,'clarify');
  assert.equal(structured('درود پاک 1.5')?.intent,'clarify');
  assert.throws(()=>validateExtraction({intent:'add',updates:[{id:'bogus',count:2}]}));
  assert.throws(()=>validateExtraction({intent:'add',updates:[{id:'durood_pak',count:-2}]}));
  assert.deepEqual(validateExtraction({intent:'add',updates:[{id:'durood_pak',count:2},{id:'durood_pak',count:3}]}).updates,[{id:'durood_pak',count:5}]);
});
test('full copied totals are detected, ordinary small report is not',()=>{
  assert.equal(isSnapshot(render(sampleCounts())),true);
  assert.equal(isSnapshot('درود پاک 500\nسورہ یاسین 2'),false);
});
test('commands separate admin mutations from extraction',()=>{
  assert.deepEqual(command('/set درود پاک=۵۰'),{type:'set',id:'durood_pak',count:50});
  assert.deepEqual(command('/reset abc123'),{type:'reset_confirm',token:'abc123'});
  assert.deepEqual(command('/undo',undefined,'original'),{type:'undo',target:'original'});
  assert.deepEqual(command('/seed',render(sampleCounts())),{type:'seed',counts:sampleCounts()});
  assert.deepEqual(command('/seed zero'),{type:'seed',counts:zeroCounts()});
  assert.equal(command('/blah').type,'reply');
});
test('encrypted auth values round-trip and tampering is rejected',()=>{
  const key=randomBytes(32);
  assert.deepEqual(encryptionKey(key.toString('base64')),key);
  const encoded=seal({sample:Buffer.from('test')},key,'session');
  assert.deepEqual(unseal(encoded,key,'session'),{sample:Buffer.from('test')});
  assert.throws(()=>unseal(encoded,key,'different'));
  assert.throws(()=>unseal(encoded,randomBytes(32),'session'));
});
test('OpenAI fallback validates structured output; no live API call',async()=>{
  const ai=new OpenAIExtractor('fake');
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async (_url,init)=>{
      const body=JSON.parse(String(init?.body));
      assert.equal(body.response_format.type,'json_schema');
      return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'add',updates:[{id:'durood_pak',count:250}]})}}]}));
    };
    assert.deepEqual(await ai.extract('میں نے ڈھائی سو درود شریف پڑھے ہیں'),{intent:'add',updates:[{id:'durood_pak',count:250}]});
    assert.equal((await ai.extract(render(sampleCounts()))).intent,'ignore');
  }finally{globalThis.fetch=original;}
});
test('voice note conversion reaches transcription API as MP3 (mocked HTTP)',async()=>{
  // Small valid PCM WAV, 0.1 sec silence. No original voice audio stored.
  const pcm=Buffer.alloc(3200), wav=Buffer.alloc(44+pcm.length);
  wav.write('RIFF',0);wav.writeUInt32LE(36+pcm.length,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);
  const ai=new OpenAIExtractor('fake','gpt-4.1-mini','gpt-4o-mini-transcribe');
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async (url,init)=>{
      assert.match(String(url),/audio\/transcriptions$/);
      assert.ok(init?.body instanceof FormData);
      const file=init.body.get('file') as File;
      assert.equal(file.type,'audio/mpeg');assert.ok(file.size>0);
      assert.equal(init.body.get('model'),'gpt-4o-mini-transcribe');
      return new Response(JSON.stringify({text:'درود پاک 100'}));
    };
    assert.equal(await ai.transcribe(wav),'درود پاک 100');
  }finally{globalThis.fetch=original;}
});

test('Basic mode parses structured counts without an API key and avoids unclear additions',async()=>{const ai=new OpenAIExtractor('');assert.deepEqual((await ai.extract('درود پاک 100')).updates,[{id:'durood_pak',count:100}]);assert.equal((await ai.extract('کیا میں سو درود پڑھوں؟',false)).intent,'ignore');assert.equal((await ai.extract('مبہم تعداد',true)).intent,'clarify');});

test('Common Roman and Urdu Surah Baqarah spellings count exactly one if quantity omitted',()=>{
  for(const name of ['surah baqara','surah baqarah','surah bakara','sura baqara','سورہ بقرہ','سورۃ البقرۃ'])assert.deepEqual(structured(name)?.updates,[{id:'surah_002',count:1}],name);
  assert.deepEqual(structured('surah baqara 3')?.updates,[{id:'surah_002',count:3}]);
  assert.deepEqual(structured('surah fatehah')?.updates,[{id:'surah_001',count:1}]);
  assert.equal(structured('surah xyz'),null);
});

test('Inclusive Surah ranges expand deterministically, one count per Surah',()=>{
  const expected=Array.from({length:35},(_,i)=>({id:'surah_'+String(i+2).padStart(3,'0'),count:1}));
  for(const text of ['surah baqra sa la kr surah yaseen tk 1 bar','surah baqarah se surah yaseen tak','سورۃ البقرۃ سے لے کر سورۃ یٰسٓ تک ایک بار','from surah baqarah to surah yaseen once'])assert.deepEqual(structured(text)?.updates,expected,text);
  assert.deepEqual(structured('surah baqra se surah yaseen tak 2 bar')?.updates,expected.map(k=>({...k,count:2})));
  // 1.1.15: backwards range = Baqara..Yaseen (2..36), once each.
  assert.equal(structured('surah yaseen se surah baqra tak 1 bar')?.updates.length,35);
  assert.equal(structured('Kal surah baqra se surah yaseen tak 1 bar parhunga'),null);
  assert.equal(structured('surah baqra se surah xyz tak 1 bar'),null);
  assert.equal(expandSurahRange('surah_001','surah_114',1)?.length,114);
  assert.deepEqual(validateExtraction({intent:'add',updates:[],ranges:[{startId:'surah_002',endId:'surah_036',count:1}]}).updates,expected);
  assert.equal(validateExtraction({intent:'add',updates:[],ranges:[{startId:'surah_036',endId:'surah_002',count:1}]}).updates.length,35);
  assert.equal(structured('surah fatiha to surah nas 1\nsurah fatiha to surah nas 1')?.updates.length,114);
  assert.equal(structured('surah fatiha to surah nas 1\nsurah fatiha to surah nas 1')?.updates[0].count,2);
});

test('AI emits range endpoints and server expands rather than trusting an AI-enumerated set',async()=>{const ai=new OpenAIExtractor('fake');const old=globalThis.fetch;try{globalThis.fetch=async (_url,init)=>{const body=JSON.parse(String(init?.body));assert.ok(body.response_format.json_schema.schema.required.includes('ranges'));return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'add',updates:[],ranges:[{startId:'surah_002',endId:'surah_036',count:1}]})}}]}));};const result=await ai.extract('surah baqra se surah yaseenx tak ek baar');assert.equal(result.updates.length,35);assert.equal(result.updates[0].id,'surah_002');assert.equal(result.updates.at(-1)?.id,'surah_036');}finally{globalThis.fetch=old;}});
