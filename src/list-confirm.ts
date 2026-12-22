import type {VoiceCandidate} from './voice.ts';
// A member's complete list ("ذاکرہ خاتون / ذکر 10000 / سورہ اخلاص 23500") is
// never added straight away. The bot shows what it understood, line by line,
// and adds it only after the same member answers «ہاں». Lines it could not
// understand are named in the question and are never added.
import {byId,entries,isSnapshot,isChatExport,normalize,digits,resolveName,parseIntegerCount,MAX_COUNT,type CustomZikr,type Delta,type NewZikr} from './catalog.ts';
import type {Extraction} from './extraction.ts';
import {contributionLines} from './member-reports.ts';

export type PendingList={updates:Delta[];newItems:NewZikr[];skipped:string[];full?:boolean};
export const LIST_MIN_LINES=3;
export const LIST_MAX_LINES=220;
export const LIST_CONFIRM_MINUTES=15;

export function listLines(text:string):string[]{
  return text.split(/\r?\n/u).map(l=>l.trim()).filter(l=>l&&!/^[\p{P}\p{S}\s]+$/u.test(l));
}
// Three or more written lines is a list, including a member's own copy of the
// full template filled with their readings. A pasted chat export is history.
// (An exact copy of the group totals is refused when the list is recorded.)
export function isMemberList(text:string):boolean{
  const lines=listLines(text);
  return lines.length>=LIST_MIN_LINES&&lines.length<=LIST_MAX_LINES&&!isChatExport(text);
}
export function looksLikeFullList(text:string){return isSnapshot(text);}
// One line of the group's template: "درود پاک۔ 47,137", "1. سورۃ الفاتحہ=105",
// "سورۃ النساء=" (blank: nothing read). Returns null when it is not that shape.
const templateLabel=(prefix:string)=>normalize(prefix.replace(/[=۔]\s*$/u,'').replace(/^\d+\.\s*/u,''));
export function templateLine(line:string,custom:CustomZikr[]=[]):{id:string;count:number}|'blank'|'unclear'|null{
  const m=/^(?:([0-9]{1,3})\s*[.)]\s*)?(.+?)\s*[=۔:]\s*([0-9][0-9,،٬]*)?\s*$/u.exec(digits(line).trim());
  if(!m)return null;
  const key=normalize(m[2]);
  let id=entries.find(e=>templateLabel(e.prefix)===key)?.id||custom.find(c=>normalize(c.label)===key)?.id||resolveName(m[2],custom)||undefined;
  // A named Surah wins over the line number: members number their own lists
  // (1. سورۃ الزخرف, 2. سورۃ الدخان). The number is used only when the name is unclear.
  if(!id&&m[1]&&/سور[ہۃةت]/u.test(m[2])){
    const n=Number(m[1]);
    if(n>=1&&n<=114)id='surah_'+String(n).padStart(3,'0');
  }
  if(!id)return null;
  if(!m[3])return 'blank';
  const count=parseIntegerCount(m[3]);
  if(!Number.isSafeInteger(count)||count<0||count>MAX_COUNT)return 'unclear';
  return count===0?'blank':{id,count};
}
// "ذکر 10000", "تسبیح 33": a count with only a generic word does not say which
// zikr was read, so it is never guessed.
const generic=/^(?:ذکر|اذکار|زکر|zikr|zikar|azkar|تسبیح|تسبیحات|tasbeeh|tasbih|وظیفہ|وظائف|wazifa|ورد|wird|سورہ|سورۃ|سورت|سورتیں|surah|surat|sura)$/iu;
export function genericOnly(line:string):boolean{
  const name=digits(line).replace(/[0-9][0-9,،٬]*/gu,' ').replace(/(?:بار|مرتبہ|دفعہ|دفعا|times?|bar|baar|dafa|martaba)/giu,' ').replace(/[=:؛;\-–—.,،۔!*_~]+/gu,' ').trim();
  // "سورہ 2 3 بار" names Surah 2: only a single count with a generic word is unclear.
  return !!name&&generic.test(name)&&(digits(line).match(/[0-9][0-9,،٬]*/gu)||[]).length===1;
}
// "درود پاک" or "ذکر" with no count: which item is meant, so the next bare number can complete it.
const genericWord=/^(?:ذکر|اذکار|زکر|zikr|zikar|azkar|تسبیح|tasbeeh|tasbih|وظیفہ|wazifa|ورد|wird)$/iu;
export function nameOnly(text:string,custom:CustomZikr[],weekly:string|null|undefined):VoiceCandidate|null{
  if(/[0-9۰-۹٠-٩]/u.test(text)||/\n/u.test(text.trim()))return null;
  const clean=text.replace(/[\p{P}\p{S}]+/gu,' ').replace(/\s+/gu,' ').trim();
  if(!clean||clean.length>40)return null;
  if(genericWord.test(clean)){
    if(!weekly)return null;
    const id=resolveName(weekly,custom);
    return id?{id}:{newItem:{label:weekly,sourceName:weekly}};
  }
  const id=resolveName(clean,custom);
  // A Surah named alone already counts as one reading; Quran and para stay as they are.
  return id&&!id.startsWith('surah_')&&id!=='quran'&&id!=='para'?{id}:null;
}
// The group's zikr of the week: "ذکر 3200" / "Zikar\n3200" means that zikr.
const countOf=(line:string)=>(digits(line).match(/[0-9][0-9,،٬]*/u)||[''])[0];
// "سورہ 36" names a Surah, never the week's zikr.
const surahWord=/(?:^|\s)(?:سورہ|سورۃ|سورة|سورت|سورتیں|surah|surat|sura)(?:\s|$)/iu;
const weeklyLine=(line:string)=>genericOnly(line)&&!surahWord.test(digits(line).replace(/[0-9,،٬=:\-.]+/gu,' '));
export function weeklyGeneric(text:string){return weeklyLine(text.replace(/\s+/gu,' ').trim());}
export function applyWeekly(text:string,label:string|null|undefined):string{
  if(!label)return text;
  if(weeklyGeneric(text))return label+' '+countOf(text);
  return text.split(/\r?\n/u).map(l=>weeklyLine(l.trim())?label+' '+countOf(l):l).join('\n');
}
export function weeklyLabelError(label:string):string|null{
  if(!label)return 'ذکر کا نام لکھیں۔';
  if(/[0-9]/u.test(digits(label)))return 'نام میں تعداد نہ لکھیں۔';
  if(label.length>60)return 'نام بہت لمبا ہے۔';
  if(generic.test(normalize(label))||generic.test(label.trim()))return 'پورا نام لکھیں، مثلاً: /zikr یا سلام';
  return null;
}
type Extract=(line:string)=>Promise<Extraction>;
// Each line is read on its own, so one unclear line does not block the rest.
// Lines with no number that read as chat (a name heading, a greeting) are
// skipped quietly; a line that looked like a report but was unclear is named.
export async function readList(text:string,extract:Extract,custom:CustomZikr[]=[]):Promise<PendingList>{
  const updates:Delta[]=[],newItems:NewZikr[]=[],skipped:string[]=[];
  for(const line of listLines(text)){
    if(genericOnly(line)){skipped.push(line);continue;}
    const t=templateLine(line,custom);
    if(t==='blank')continue;
    if(t==='unclear'){skipped.push(line);continue;}
    if(t){updates.push(t);continue;}
    // A label with an empty count ("تلبیہ۔") read nothing.
    if(!/[0-9]/u.test(digits(line))&&/[=۔:]\s*$/u.test(line))continue;
    let r:Extraction;
    try{r=await extract(line);}catch{skipped.push(line);continue;}
    if(r.intent==='add'&&(r.updates.length||r.newItems?.length)){updates.push(...r.updates);newItems.push(...(r.newItems||[]));}
    else if(r.intent==='clarify'||/[0-9]/u.test(digits(line)))skipped.push(line);
  }
  const merged=new Map<string,number>();
  for(const u of updates)merged.set(u.id,(merged.get(u.id)||0)+u.count);
  const items=new Map<string,NewZikr>();
  for(const n of newItems){const k=normalize(n.label);const o=items.get(k);items.set(k,o?{...o,count:o.count+n.count}:n);}
  return {updates:[...merged].map(([id,count])=>({id,count})),newItems:[...items.values()],skipped,...(looksLikeFullList(text)?{full:true}:{})};
}
export function hasItems(p:PendingList){return p.updates.length>0||p.newItems.length>0;}
const cut=(s:string)=>s.length>60?s.slice(0,57)+'…':s;
export function listQuestion(p:PendingList,custom:CustomZikr[],full=false):string{
  const counts=Object.fromEntries(p.updates.map(u=>[u.id,u.count]));
  const lines=contributionLines(counts,custom);
  for(const n of p.newItems)lines.push('🆕 '+n.label+': '+n.count.toLocaleString('en-IN')+' (نئی لائن)');
  let text='📋 *آپ کی فہرست — تصدیق کریں*\n\n'+(full?'⚠️ یہ پوری فہرست کی شکل میں ہے۔ صرف اپنی پڑھی ہوئی تعداد ہو تو «ہاں» لکھیں؛ گروپ کی کل تعداد کی کاپی ہو تو «نہیں» لکھیں۔\n\n':'')+'یہ تعداد شامل ہوگی:\n'+lines.join('\n');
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
