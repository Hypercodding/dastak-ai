// 28 Dec 10:36 PM: «سورہ ابراھیم۔ سورہ الحجر۔» vanished from a list with no reply.
// Every Surah sent must be counted or mentioned back: nothing may disappear.
import test from 'node:test';
import assert from 'node:assert/strict';
import {OpenAIExtractor} from '../src/extraction.ts';
import {decideText} from '../src/text-decision.ts';
import {zeroCounts,entries,closeSurah,resolveName,mergeNewZikr} from '../src/catalog.ts';
const ai=new OpenAIExtractor('fake');(ai as any).call=async()=>{throw Error('AI_CALLED');};
const current={group_id:'g',period:1,seeded:true,counts:zeroCounts(),custom_items:[],weekly_zikr:null,weekly_period:1} as any;
const send=async(text:string)=>await decideText({text,explicit:false,custom:[],current,ai}) as any;
const surahs=entries.filter(e=>e.id.startsWith('surah_')).map(e=>({id:e.id,name:e.prefix.replace(/^\s*\d+\.\s*/u,'').replace(/[=۔\s]+$/u,'')}));
test('The exact message: all six Surahs',async()=>{
  const a=await send('سورہ یونس سورہ ھود  ۔سورہ یوسف سورہ الرعد\nسورہ ابراھیم۔ سورہ الحجر۔');
  assert.deepEqual(a.updates,['010','011','012','013','014','015'].map(i=>({id:'surah_'+i,count:1})));assert.equal(a.note,undefined);
});
test('All 114 Surahs, in every no-count shape, are counted once each',async()=>{
  assert.equal(surahs.length,114);
  const shapes:[string,(n:string[])=>string][]=[
    ['one per line',n=>n.join('\n')],['full stop on each line',n=>n.map(x=>x+'۔').join('\n')],['space then stop',n=>n.map(x=>x+' ۔').join('\n')],
    ['two per line with stops',n=>n[0]+'۔ '+n[1]+'۔\n'+n[2]+'۔ '+n[3]+'۔'],['two per line, no separator',n=>n[0]+' '+n[1]+'\n'+n[2]+' '+n[3]],
    ['all on one line',n=>n.join(' ')],['commas',n=>n.join('، ')],['=1',n=>n.map(x=>x+'=1').join('\n')],['۔1',n=>n.map(x=>x+'۔1').join('\n')],['stop before next',n=>n.join(' ۔')]];
  const bad:string[]=[];
  for(const [label,make] of shapes)for(let i=0;i<114;i++){
    const four=[0,1,2,3].map(k=>surahs[(i+k*7)%114]);
    const a=await send(make(four.map(s=>s.name)));
    const got=(a?.updates||[]).map((u:any)=>u.id+':'+u.count).sort().join(),want=four.map(s=>s.id+':1').sort().join();
    if(got!==want)bad.push(label+' | '+four.map(s=>s.name).join(', ')+' | '+(a?.type||'silent')+' '+got+(a?.note?' (member told)':''));
  }
  assert.deepEqual(bad.slice(0,15),[],bad.length+' wrong');
});
test('A list line naming an unknown Surah is mentioned back; blank template lines still read nothing',async()=>{
  const a=await send('سورہ یس 1\nسورہ کوئی نامعلوم نام۔');
  assert.equal(a.type,'add');assert.match(a.note,/نامعلوم/u);
  const b=await send('سورہ یس=\nسورہ ملک=3\nتلبیہ۔\nدرود پاک۔ 100');
  assert.deepEqual(b.updates.map((u:any)=>u.id+':'+u.count).sort(),['durood_pak:100','surah_067:3']);
});
test('v1.1.40: «سوہ المنفقون» and one-letter Surah typos are read; a typo never becomes a different Surah by guess',async()=>{
  const one=async(t:string)=>((await send(t))?.updates||[]).map((u:any)=>u.id+':'+u.count).join();
  assert.equal(await one('سوہ المنفقون'),'surah_063:1');assert.equal(await one('سورہ المنفقون 3'),'surah_063:3');
  assert.equal(await one('سوہ یس\nسروہ ملک\nدرود پاک 5'),'surah_036:1,surah_067:1,durood_pak:5');
  assert.equal(await send('صورت حال'),null);
  assert.equal((await send('سورہ انساء')).type,'reply','fits two Surahs: asked, not guessed');
  const wrong:string[]=[];
  for(const s of surahs){const name=s.name.replace(/^سور[ہۃ]\s*/u,'').replace(/\d|\(.*?\)/gu,'').trim();
    for(let i=0;i<name.length;i++)for(const v of [name.slice(0,i)+name.slice(i+1),name.slice(0,i)+name[i]+name.slice(i)]){const r=resolveName('سورہ '+v)?undefined:closeSurah(v);if(r&&r!==s.id)wrong.push(name+' → '+v+' = '+r);}}
  assert.deepEqual(wrong,[]);
});
test('31 Dec 9:30 AM: the three forwards that were refused, and a Surah with its second name counts once',async()=>{
  const H='إِنَّ رَبِّي عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ',Q='إِنَّ رَبِّي عَلَى كُلِّ شَيْءٍ قَدِيرٌ';
  const custom=mergeNewZikr([],[{label:H,sourceName:H,count:1},{label:Q,sourceName:Q,count:1}]).custom;
  const id=(l:string)=>custom.find(c=>c.label===l)!.id;
  const go=async(text:string)=>(await decideText({text,explicit:false,custom,current:{...current,custom_items:custom},ai}) as any);
  const both=(n:number)=>[{id:id(Q),count:n},{id:id(H),count:n}];
  assert.deepEqual((await go('ان ربّی علی کل شئٍ قدیر۔ ۱۱\nان ربّی علی کل شئٍ حفیظ۔۱۱')).updates,both(11));
  assert.deepEqual((await go('ان ربّی علی کل شئٍ قدیر۔ ۳۰\nان ربّی علی کل شئٍ حفیظ۔۳۰')).updates,both(30));
  assert.deepEqual((await go('سورہ اسرائیل۔ سورہ کہف')).updates,[{id:'surah_017',count:1},{id:'surah_018',count:1}]);
  assert.deepEqual((await go('اسما الحسنی 2')).updates,[{id:'asma',count:2}]);
  assert.deepEqual((await go('یا حفیظ 10')).updates,[{id:'ya_hafiz',count:10}],'«یا حفیظ» stays its own line');
  for(const [t,s] of [['سورہ فصلت (حم سجدہ) 11','surah_041'],['سورۃ المؤمن (غافر) 11','surah_040'],['سورۃ الدہر (الانسان) 11','surah_076']])assert.deepEqual((await go(t)).updates,[{id:s,count:11}],t);
});
