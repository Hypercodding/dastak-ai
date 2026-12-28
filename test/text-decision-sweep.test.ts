// Locked results of the 26 Dec sweep through the bot's real decision code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {OpenAIExtractor} from '../src/extraction.ts';
import {decideText} from '../src/text-decision.ts';
import {zeroCounts,mergeNewZikr} from '../src/catalog.ts';
const ai=new OpenAIExtractor('fake');(ai as any).call=async()=>{throw Error('AI_CALLED');};
const custom=mergeNewZikr([],[{label:'استغفار',sourceName:'استغفار',count:1}]).custom;
const ist=custom[0].id;
const cur=(weekly:string|null)=>({group_id:'g',period:1,seeded:true,counts:zeroCounts(),custom_items:custom,weekly_zikr:weekly,weekly_period:1}) as any;
const d=async(t:string,weekly:string|null='آیت کریمہ')=>{
  const a:any=await decideText({text:t,explicit:false,custom,current:cur(weekly),ai});
  if(!a)return 'silent';
  if(a.type==='add')return [...a.updates.map((u:any)=>(u.id===ist?'istighfar':u.id)+':'+u.count),...(a.newItems||[]).map((n:any)=>'new['+n.label+']:'+n.count)].join(',');
  if(a.type==='voice_confirm')return 'bare:'+a.count+(a.weekly?'→weekly':'');
  if(a.type==='voice_pending')return 'ask-count';
  return a.type==='reply'?(a.text.includes('ٹوٹل')?'ask-total':'ask'):a.type;
};
test('Sweep: praise and condolence alone stay silent; a durood alone is one',async()=>{
  for(const t of ['سبحان اللہ','الحمدللہ','بسم اللہ','انا للہ و انا الیہ راجعون','اللہ اکبر','ماشاءاللہ','جزاک اللہ','آمین','کل نشست ہے؟'])assert.equal(await d(t),'silent',t);
  assert.equal(await d('درود پاک'),'durood_pak:1');assert.equal(await d('درود شریف'),'durood_pak:1');assert.equal(await d('Darood pak'),'durood_pak:1');
  assert.equal(await d('درود تاج'),'durood_taj:1');assert.equal(await d('آیت الکرسی'),'ask-count');
});
test('Sweep: counts, tasbeeh, totals and the weekly zikr',async()=>{
  assert.equal(await d('10٫000'),'bare:10000→weekly');
  assert.equal(await d('3 Tasbeeh Ya Salaam Ya Allah'),'ya_salam:300');
  assert.equal(await d('2 tasbeeh durood pak'),'durood_pak:200');
  assert.equal(await d('استغفار ٹوٹل 4,40,144'),'ask-total');assert.equal(await d('Total: 5000'),'ask-total');
  assert.equal(await d('3200\nدرود پاک 100'),'ayat_karima:3200,durood_pak:100');
  assert.equal(await d('درود پاک\n100'),'durood_pak:100');
  assert.equal(await d('Zikar\n3200'),'ayat_karima:3200');
  assert.equal(await d('3200',null),'bare:3200','no weekly zikr: the bot asks (in the database step)');
  assert.equal(await d('سورہ 36'),'ask');
});
test('Sweep: forwarded report shapes',async()=>{
  assert.equal(await d('ذاکرہ خاتون\nدرود پاک 100\nاستغفار 200'),'durood_pak:100,istighfar:200');
  assert.equal(await d('*Asma*\n*Durood pak 500*'),'durood_pak:500');
  assert.equal(await d('السلام علیکم\nدرود پاک 100'),'durood_pak:100');
  assert.equal(await d('١- درود پاک 100\n٢- استغفار 200'),'durood_pak:100,istighfar:200');
  assert.equal(await d('درود پاک 100\nدرود پاک 50'),'durood_pak:150');
  assert.equal(await d('Fatima: durood 100'),'durood_pak:100');
  assert.equal(await d('Astaghfirullah 500'),'new[استغفار]:500','merged into the existing line when saved');
});
test('28 Dec 11:09: «بسم اللہ الرحمان الرحیم۔ ۱۱۱» in every spelling; as a heading it is not a reading',async()=>{
  for(const t of ['بسم اللہ الرحمان الرحیم۔ ۱۱۱','بسم اللہ الرحمن الرحیم=111','بسم اللہ الرحمٰن الرحیم 111','بسم الله الرحمن الرحيم 111','بسم اللہ شریف 111','Bismillah hir rahman nir raheem 111','bismillah 111'])assert.equal(await d(t),'bismillah:111',t);
  assert.equal(await d('بسم اللہ الرحمن الرحیم\nدرود پاک 100'),'durood_pak:100');
  assert.equal(await d('بسم اللہ الرحمان الرحیم\nسورہ یس\nسورہ ملک'),'surah_036:1,surah_067:1');
  assert.equal(await d('بسم اللہ الرحمن الرحیم 100\nدرود پاک 100'),'bismillah:100,durood_pak:100');
  assert.equal(await d('بسم اللہ الرحمان الرحیم'),'silent');
  assert.equal(await d('بسم اللہ سورہ رحمان 2'),'surah_055:2');
});
test('28 Dec 10:23 PM: a short list equal to the current totals is not a copy; first three kalimas; «1,42000»',async()=>{
  const counts:any=zeroCounts();const six=['036','055','056','067','073','018'];for(const i of six)counts['surah_'+i]=1;
  const text='سورہ یس\nسورہ رحمن\nسورہ واقعہ\nسورہ ملک\nسورہ مزمل\nسورہ کہف';
  const a:any=await decideText({text,explicit:false,custom,current:{...cur(null),counts},ai});
  assert.equal(a.type,'add');assert.equal(a.updates.length,6);
  // The group's own full total pasted back is still refused.
  const full:any=zeroCounts();for(let i=1;i<=30;i++)full['surah_'+String(i).padStart(3,'0')]=i+1;
  const copy=Array.from({length:30},(_,i)=>'سورہ نمبر '+(i+1)+' = '+(i+2)).join('\n');
  const b:any=await decideText({text:copy,explicit:false,custom,current:{...cur(null),counts:full},ai});
  assert.equal(b.type,'reply');assert.match(b.text,/کاپی/u);
  assert.equal(await d('پھلے تین کلمے 100 100 دفعہ'),'kalima_1:100,kalima_2:100,kalima_3:100');
  assert.equal(await d('درود پاک 5\nپہلے چار کلمے 10'),'durood_pak:5,kalima_1:10,kalima_2:10,kalima_3:10,kalima_4:10');
  assert.equal(await d('تیسرا کلمہ 100'),'kalima_3:100');
  assert.equal(await d('Astagfirullah  1,42000'),'new[استغفار]:142000');
  assert.equal(await d('درود پاک 1,00'),'ask');
});
