import test from 'node:test';
import assert from 'node:assert/strict';
import {stripSender,applyWeekly,weeklyGeneric} from '../src/list-confirm.ts';
import {OpenAIExtractor} from '../src/extraction.ts';
const ai=new OpenAIExtractor('');
const ups=async(t:string)=>(await ai.extract(stripSender(t,[]),false,[])).updates;
test('v1.1.30: a forwarded report\'s sender name is dropped',async()=>{
  for(const t of ['ذاکرہ خاتون\nدرود پاک 100','*ذاکرہ خاتون*\nدرود پاک 100','Ami\nDurood 500','نام: فاطمہ\nدرود پاک 100','از طرف فاطمہ\nدرود پاک 100','ذاکرہ خاتون: درود پاک 100','ذاکرہ خاتون - درود پاک 100','درود پاک 100\nفاطمہ','الحمدللہ\nدرود پاک 100','درود پاک 100\nالحمدللہ 🌹'])
    assert.equal((await ups(t)).find(u=>u.id==='durood_pak')?.count,t.includes('500')?500:100,t);
  assert.equal(stripSender('فاطمہ\n3200',[]),'3200');assert.equal(stripSender('Ami: 3200',[]),'3200');
  // Names of zikr, Surahs, «ذکر» and greetings are never taken for a sender.
  assert.deepEqual(await ups('سورہ یس\nسورہ رحمن'),[{id:'surah_036',count:1},{id:'surah_055',count:1}]);
  assert.deepEqual(await ups('سبحان اللہ 100\nدرود پاک 100'),[{id:'subhanallah',count:100},{id:'durood_pak',count:100}]);
  assert.equal(stripSender('درود پاک\n100',[]),'درود پاک\n100');
  assert.equal(stripSender('ذکر\n3200',[]),'ذکر\n3200');
  assert.equal(stripSender('درود پاک: 100',[]),'درود پاک: 100');
  assert.equal(stripSender('یا ولی یا نصیر - 500',[]),'یا ولی یا نصیر - 500');
});
test('v1.1.30: «آج کا ذکر 3200», «ذکر مکمل 3200» are the weekly zikr',()=>{
  for(const t of ['آج کا ذکر 3200','ذکر مکمل 3200','میرا ذکر 3200 الحمدللہ'])assert.equal(applyWeekly(t,'یا سلام'),'یا سلام 3200',t);
  assert.equal(weeklyGeneric('آج سورہ 36'),false);
});
