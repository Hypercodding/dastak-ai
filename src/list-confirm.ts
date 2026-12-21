// A member's complete list ("ذاکرہ خاتون / ذکر 10000 / سورہ اخلاص 23500") is
// never added straight away. The bot shows what it understood, line by line,
// and adds it only after the same member answers «ہاں». Lines it could not
// understand are named in the question and are never added.
import {byId,isSnapshot,normalize,digits,type CustomZikr,type Delta,type NewZikr} from './catalog.ts';
import type {Extraction} from './extraction.ts';
import {contributionLines} from './member-reports.ts';

export type PendingList={updates:Delta[];newItems:NewZikr[];skipped:string[]};
export const LIST_MIN_LINES=3;
export const LIST_MAX_LINES=60;
export const LIST_CONFIRM_MINUTES=15;

export function listLines(text:string):string[]{
  return text.split(/\r?\n/u).map(l=>l.trim()).filter(l=>l&&!/^[\p{P}\p{S}\s]+$/u.test(l));
}
// Three or more written lines is a list. Copies of the bot's own full list
// stay excluded: adding them would double the totals.
export function isMemberList(text:string):boolean{
  const lines=listLines(text);
  return lines.length>=LIST_MIN_LINES&&lines.length<=LIST_MAX_LINES&&!isSnapshot(text);
}
// "ذکر 10000", "تسبیح 33": a count with only a generic word does not say which
// zikr was read, so it is never guessed.
const generic=/^(?:ذکر|اذکار|زکر|zikr|zikar|azkar|تسبیح|تسبیحات|tasbeeh|tasbih|وظیفہ|وظائف|wazifa|ورد|wird|سورہ|سورۃ|سورت|سورتیں|surah|surat|sura)$/iu;
export function genericOnly(line:string):boolean{
  const name=digits(line).replace(/[0-9][0-9,،٬]*/gu,' ').replace(/(?:بار|مرتبہ|دفعہ|دفعا|times?|bar|baar|dafa|martaba)/giu,' ').replace(/[=:؛;\-–—.,،۔!*_~]+/gu,' ').trim();
  // "سورہ 2 3 بار" names Surah 2: only a single count with a generic word is unclear.
  return !!name&&generic.test(name)&&(digits(line).match(/[0-9][0-9,،٬]*/gu)||[]).length===1;
}
type Extract=(line:string)=>Promise<Extraction>;
// Each line is read on its own, so one unclear line does not block the rest.
// Lines with no number that read as chat (a name heading, a greeting) are
// skipped quietly; a line that looked like a report but was unclear is named.
export async function readList(text:string,extract:Extract):Promise<PendingList>{
  const updates:Delta[]=[],newItems:NewZikr[]=[],skipped:string[]=[];
  for(const line of listLines(text)){
    if(genericOnly(line)){skipped.push(line);continue;}
    let r:Extraction;
    try{r=await extract(line);}catch{skipped.push(line);continue;}
    if(r.intent==='add'&&(r.updates.length||r.newItems?.length)){updates.push(...r.updates);newItems.push(...(r.newItems||[]));}
    else if(r.intent==='clarify'||/[0-9]/u.test(digits(line)))skipped.push(line);
  }
  const merged=new Map<string,number>();
  for(const u of updates)merged.set(u.id,(merged.get(u.id)||0)+u.count);
  const items=new Map<string,NewZikr>();
  for(const n of newItems){const k=normalize(n.label);const o=items.get(k);items.set(k,o?{...o,count:o.count+n.count}:n);}
  return {updates:[...merged].map(([id,count])=>({id,count})),newItems:[...items.values()],skipped};
}
export function hasItems(p:PendingList){return p.updates.length>0||p.newItems.length>0;}
const cut=(s:string)=>s.length>60?s.slice(0,57)+'…':s;
export function listQuestion(p:PendingList,custom:CustomZikr[]):string{
  const counts=Object.fromEntries(p.updates.map(u=>[u.id,u.count]));
  const lines=contributionLines(counts,custom);
  for(const n of p.newItems)lines.push('🆕 '+n.label+': '+n.count.toLocaleString('en-IN')+' (نئی لائن)');
  let text='📋 *آپ کی فہرست — تصدیق کریں*\n\nیہ تعداد شامل ہوگی:\n'+lines.join('\n');
  if(p.skipped.length)text+='\n\n⚠️ یہ سطریں سمجھ نہیں آئیں، شامل *نہیں* ہوں گی:\n'+p.skipped.slice(0,10).map(l=>'• '+cut(l)).join('\n')+(p.skipped.length>10?'\n• …اور '+(p.skipped.length-10):'');
  text+='\n\n✅ درست ہے تو '+LIST_CONFIRM_MINUTES+' منٹ کے اندر «ہاں» لکھیں۔\n❌ شامل نہیں کرنا تو «نہیں» لکھیں۔\nکچھ غلط ہے تو درست فہرست نئے پیغام میں بھیجیں۔\n_ابھی کوئی تعداد شامل نہیں ہوئی۔_';
  return text;
}
const yes=new Set(['ہاں','ہان','ہا','جی','جی ہاں','جی ہان','ہاں جی','ہان جی','جی جی','haan','han','haa','ha','ji','jee','g','ji haan','haan ji','yes','yess','yes please','yup','yeah','ok','okay','ok ji','اوکے','اوکے جی','ٹھیک ہے','ٹھیک','theek hai','thik hai','theek','sahi','صحیح','صحیح ہے','درست','درست ہے','confirm','confirmed','کنفرم','add','add karen','add kar dein','شامل کریں','شامل کر دیں','کر دیں','ہاں شامل کریں','جی شامل کریں','👍','✅']);
const no=new Set(['نہیں','نہی','نا','نہ','nahi','nahin','nai','na','no','nope','cancel','منسوخ','منسوخ کریں','رہنے دیں','rehne dein','mat karen','نہیں کرنا','❌']);
// A one-word answer only; anything longer is an ordinary message.
export function listAnswer(text:string):'yes'|'no'|null{
  const t=text.normalize('NFKC').toLowerCase().replace(/[.,،۔!؟?]+/gu,' ').replace(/\s+/gu,' ').trim();
  if(!t||t.length>24)return null;
  if(yes.has(t))return 'yes';
  if(no.has(t))return 'no';
  return null;
}
export function knownUpdates(p:PendingList,custom:CustomZikr[]){
  return p.updates.every(u=>byId.has(u.id)||custom.some(c=>c.id===u.id));
}
