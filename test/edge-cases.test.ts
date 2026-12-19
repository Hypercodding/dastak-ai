import test from 'node:test';
import assert from 'node:assert/strict';
import {structured,OpenAIExtractor} from '../src/extraction.ts';
import {acceptReceipt,RECOVERY_WINDOW_MS} from '../src/receipt-policy.ts';
test('Dastak test screenshots and mixed-script reporting',()=>{
  for(const [text,id,count] of [
    ['Surah yusuf','surah_012',1],['surah baqra','surah_002',1],
    ['11 تلبیہ','talbiyah',11],['تلبیہ ۱۱','talbiyah',11],
    ['\u206711\u2069 تلبیہ','talbiyah',11],['11: تلبیہ','talbiyah',11],
    ['surah baqra 2 baar','surah_002',2],['darood 2000 times','durood_pak',2000],
    ['درود پاک 4,58,671','durood_pak',458671],
  ] as const)assert.deepEqual(structured(text)?.updates,[{id,count}],text);
  const range=structured('surah baqra sa la kr surah yaseen tk 1 bar')!;
  assert.equal(range.updates.length,35);assert.equal(range.updates[0].id,'surah_002');assert.equal(range.updates.at(-1)?.id,'surah_036');
  assert.equal(structured('تلبیہ 1,2')?.intent,'clarify');
  assert.equal(structured('تلبیہ 0')?.intent,'clarify');
});
test('Offline deliveries can recover once, without importing old weeks or replaying admin commands',()=>{
  const now=1_000_000_000,week=now-86400000;
  assert.equal(acceptReceipt('append',now-120000,now,week,'11 تلبیہ'),true);
  assert.equal(acceptReceipt('append',now-120000,now,week,'/add 11 تلبیہ'),true);
  assert.equal(acceptReceipt('append',now-120000,now,week,'/reset'),false);
  assert.equal(acceptReceipt('append',now-RECOVERY_WINDOW_MS-1,now,week,'Surah Yusuf'),false);
  assert.equal(acceptReceipt('append',0,now,week,'Surah Yusuf'),false);
  assert.equal(acceptReceipt('append',now-1000,now,undefined,'Surah Yusuf'),false);
  assert.equal(acceptReceipt('notify',now-3000,now,now-1000,'/reset'),false);
  assert.equal(acceptReceipt('notify',now-1000,now,week,'/total'),true);
  assert.equal(acceptReceipt('append',now+120000,now,week,'Surah Yusuf'),false);
});
test('Exact inputs do not call OpenAI; free-form text uses constrained extraction',async()=>{
  const ai=new OpenAIExtractor('test');
  let calls=0;const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'add',updates:[{id:'talbiyah',count:11}],newItems:[],ranges:[]})}}]}));};
    assert.equal((await ai.extract('11 تلبیہ')).updates[0].count,11);
    assert.equal(calls,0);
    assert.equal((await ai.extract('آج میرا تلبیہ گیارہ مرتبہ مکمل ہوا')).updates[0].count,11);
    assert.equal(calls,1);
  }finally{globalThis.fetch=original;}
});
