// The exact forwarded messages from the Dastak test group (26 Dec 2026) that were
// not read correctly before v1.1.31. Each is locked to its result.
import test from 'node:test';
import assert from 'node:assert/strict';
import {OpenAIExtractor} from '../src/extraction.ts';
import {readList,isMemberList,stripSender} from '../src/list-confirm.ts';
const ai=new OpenAIExtractor('fake');(ai as any).call=async()=>{throw Error('AI_CALLED');};
const read=async(t:string)=>{
  t=stripSender(t,[]);
  const r=isMemberList(t)?await readList(t,x=>ai.extract(x,false,[]),[]):{...(await ai.extract(t,false,[])),skipped:[] as string[]};
  return [...r.updates.map(u=>u.id+':'+u.count),...(r.newItems||[]).map(n=>'new['+n.label+']:'+n.count)].sort().join(',')+(r.skipped.length?' SKIPPED':'');
};
test('Real forwards 26 Dec: every one is now read without the AI',async()=>{
  assert.equal(await read('1 Tasbeeh Ya Salaam Ya Allah\n1 Tasbeeh Ya Wali Ya Nasir\n1 Tasbeeh Ya Zul Jalali Wal Ikram'),'dhul_jalal:100,new[یا ولی یا نصیر]:100,ya_salam:100');
  assert.equal(await read('Surah rehman\nDarod taj'),'durood_taj:1,surah_055:1');
  assert.equal(await read('استغفار 10٫000\nدرود ابراہیم 200\nدرود تاج 200'),'durood_pak:200,durood_taj:200,new[استغفار]:10000');
  assert.equal(await read('سورہ الکہف\nسورہ مزمل\nسورہ فاتحہ 11\nدرود تاج\nدرود تنجینا'),'durood_taj:1,durood_tanjina:1,surah_001:11,surah_018:1,surah_073:1');
  assert.equal(await read('Ya Wali Ya Nasir 100'),'new[یا ولی یا نصیر]:100');
});
test('Real message 26 Dec 10:02 PM: «سورہ نباء سے سورہ والناس تک» and recited «و…» Surah names',async()=>{
  const ids=async(t:string)=>(await ai.extract(t,false,[])).updates.map(u=>u.id+':'+u.count);
  const range=await ids('سورہ نباء سے سورہ والناس تک۔');
  assert.equal(range.length,37);assert.equal(range[0],'surah_078:1');assert.equal(range[36],'surah_114:1');
  assert.deepEqual(await ids('سورہ والعصر 3'),['surah_103:3']);
  for(const [t,id] of [['سورہ والضحی','surah_093'],['سورہ والتین','surah_095'],['سورہ والشمس','surah_091'],['سورہ والفجر','surah_089'],['سورہ والطور','surah_052']])assert.deepEqual(await ids(t),[id+':1'],t);
  assert.deepEqual(await ids('سورہ واقعہ'),['surah_056:1'],'«واقعہ» is not «و» + «اقعہ»');
});
test('Real messages 26 Dec 10:28 & 10:53 PM: «1 kalma 3», «2 kalma3», «سورہ الشعرا»',async()=>{
  const l=await readList('1 kalma 3\n2 kalma3\nدرود پاک 100',x=>ai.extract(x,false,[]),[]);
  assert.deepEqual(l.updates,[{id:'kalima_1',count:3},{id:'kalima_2',count:3},{id:'durood_pak',count:100}]);assert.equal(l.skipped.length,0);
  const ids=async(t:string)=>(await ai.extract(t,false,[])).updates.map(u=>u.id+':'+u.count).join(',');
  for(const [t,id] of [['سورہ الشعرا','surah_026'],['سورہ النسا','surah_004'],['سورہ الاسرا','surah_017'],['سورہ الانبیا','surah_021']])assert.equal(await ids(t),id+':1',t);
  assert.equal(await ids('1 کلمہ 3'),'kalima_1:3');assert.equal(await ids('teesra kalma 33'),'kalima_3:33');assert.equal(await ids('کلمہ 100'),'kalima_1:100');
});
