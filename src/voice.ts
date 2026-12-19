import {normalize,isSnapshot,MAX_COUNT,byId,knownId,validNewZikr,parseIntegerCount,type CustomZikr,type NewZikr} from './catalog.ts';
import {structured,splitReportLines,parseSurahRange,looksLikeSurahRange,numberedSurah,markedSurah,groupedQuls,type Extraction,type OpenAIExtractor} from './extraction.ts';
import {normalizeSpokenNumbers} from './numbers.ts';
export {normalizeSpokenNumbers} from './numbers.ts';
import {confusableVerse,verseClarification} from './devotional.ts';
const clarify:Extraction={intent:'clarify',updates:[]};
export type VoiceCandidate={id:string}|{newItem:Omit<NewZikr,'count'>};
export type VoiceDecision={extraction:Extraction;pending?:VoiceCandidate;clarification?:string};
type VoiceAI=Pick<OpenAIExtractor,'extract'>&Partial<Pick<OpenAIExtractor,'reconcileVoice'>>;
export function explicitQuantities(text:string){
  const amounts=new Set<number>();
  const clean=text.replace(/(?<=\d)[.!۔](?=\s|$)/gu,'');
  for(const m of clean.matchAll(/(?<![\p{L}\d.,،٬٫])\d+(?:[,،٬]\d+)*(?![\p{L}\d.,،٬٫])/gu)){
    const n=parseIntegerCount(m[0]);
    if(Number.isSafeInteger(n)&&n>0&&n<=MAX_COUNT)amounts.add(n);
  }
  return amounts;
}
export function countOnly(text:string,allowZero=false):number|null{
  const clean=normalizeSpokenNumbers(text).trim().replace(/[۔.!]+$/u,'').trim();
  const m=/^([0-9]+(?:[,،٬][0-9]+)*)(?:\s*(?:مرتبہ|بار|دفعہ|دفعا|times?|bar|baar|dafa|dafaa|martaba))?$/iu.exec(clean);
  if(!m)return null;
  const n=parseIntegerCount(m[1]);return Number.isSafeInteger(n)&&n>=(allowZero?0:1)&&n<=MAX_COUNT?n:null;
}
function single(x:Extraction):VoiceCandidate|undefined{
  if(x.intent!=='add'||x.updates.length+(x.newItems?.length||0)!==1)return;
  if(x.updates.length)return {id:x.updates[0].id};
  const {label,sourceName}=x.newItems![0];return {newItem:{label,sourceName}};
}
function candidateKey(c:VoiceCandidate){return 'id' in c?'id:'+c.id:'new:'+normalize(c.newItem.label);}
export function candidateLabel(c:VoiceCandidate,custom:CustomZikr[]=[]){
  return 'id' in c?(byId.get(c.id)?.prefix.replace(/[=۔]+\s*$/u,'').trim()||custom.find(e=>e.id===c.id)?.label||'ذکر'):c.newItem.label;
}
export function applyVoiceCount(c:VoiceCandidate,count:number,custom:CustomZikr[]=[]):Extraction{
  if(!Number.isSafeInteger(count)||count<=0||count>MAX_COUNT)return clarify;
  if('id' in c)return knownId(c.id,custom)?{intent:'add',updates:[{id:c.id,count}]}:clarify;
  const newItem={...c.newItem,count};return validNewZikr(newItem)?{intent:'add',updates:[],newItems:[newItem]}:clarify;
}
// Only deterministic parsing may supply a missing count for a clearly
// labelled Surah report, a Qul set or an explicitly numbered para.
// Other zikr still need explicit quantity or a same-sender confirmation.
function exactVoiceLine(line:string,custom:CustomZikr[]):boolean{
  const parsed=structured(line,false,custom);
  if(parsed?.intent!=='add')return false;
  if(parseSurahRange(line)?.kind==='valid')return true;
  if(numberedSurah(line)?.intent==='add'||groupedQuls(line)?.intent==='add')return true;
  if(/^(?:پارہ|para|juz|جز)\s+(?:نمبر|number|no\.?)\s+\d{1,2}$/iu.test(normalizeSpokenNumbers(line)))return true;
  if(markedSurah(line)&&parsed.updates.length===1&&parsed.updates[0].id.startsWith('surah_')&&!(parsed.newItems?.length))return true;
  const qty=explicitQuantities(normalizeSpokenNumbers(line));
  return qty.size>0&&[...parsed.updates,...(parsed.newItems||[])].every(u=>qty.has(u.count));
}
type Evidence={normalized:string;qty:Set<number>;raw:Extraction;verified:Extraction;invalid?:boolean};
async function inspect(ai:VoiceAI,text:string,custom:CustomZikr[]):Promise<Evidence>{
  const normalized=normalizeSpokenNumbers(text),qty=explicitQuantities(normalized);
  if(!text.trim()||text.trim().startsWith('/'))return {normalized,qty,raw:clarify,verified:clarify};
  if(isSnapshot(text)){const ignored:Extraction={intent:'ignore',updates:[]};return {normalized,qty,raw:ignored,verified:ignored};}
  const direct=structured(normalized,false,custom);
  if(direct?.intent==='clarify'||/[?؟]/u.test(normalized))return {normalized,qty,raw:clarify,verified:clarify,invalid:true};
  // For a name-only clip, recognize an exact specific known zikr as a
  // possible pending report, but never assign its count without confirmation.
  const nameOnly=qty.size===0?structured(normalized,true,custom):null;
  const nameCandidate=nameOnly&&single(nameOnly);
  const exactSpecific=nameCandidate&&(!('id' in nameCandidate)||!['allah','subhanallah','alhamdulillah','allahuakbar','bismillah','inna_lillah'].includes(nameCandidate.id))?nameOnly:null;
  // A failed independent interpretation must not stop processing the other
  // transcript or the joint name-only fallback.
  let raw:Extraction;
  try{raw=direct||exactSpecific||await ai.extract(normalized,false,custom);}catch{raw=clarify;}
  if(raw.intent!=='add')return {normalized,qty,raw,verified:raw};
  if(direct?.intent==='add')return {normalized,qty,raw,verified:splitReportLines(normalized).every(l=>exactVoiceLine(l,custom))?direct:clarify};
  const counts=[...raw.updates.map(u=>u.count),...(raw.newItems||[]).map(u=>u.count)];
  return {normalized,qty,raw,verified:qty.size&&counts.every(n=>qty.has(n))?raw:clarify};
}
// Only complete, independently parsed range reports may use the default
// quantity of one. Do not use numeric Surah identifiers as count evidence,
// or fall back to an AI guess when the range/quantity is unclear.
const rangeClarification='وائس نوٹ میں سورتوں کی ابتدا، انتہا یا تعداد واضح نہیں۔ کوئی شمار شامل نہیں ہوا۔ براہ کرم مکمل رینج اور اگر ایک سے زیادہ بار پڑھی ہے تو تعداد لکھیں، مثلاً: سورۃ البقرۃ سے سورۃ الناس تک 2 بار۔';
function exactVoiceRange(text:string,custom:CustomZikr[]):Extraction{
  if(!text.trim()||text.trim().startsWith('/')||isSnapshot(text)||/[?؟]/u.test(text))return clarify;
  const exact=parseSurahRange(text);
  if(exact?.kind==='valid')return {intent:'add',updates:exact.report.updates};
  const lines=splitReportLines(text);
  if(lines.length<2)return clarify;
  let hasRange=false;
  for(const line of lines){
    const range=parseSurahRange(line);
    if(range?.kind==='valid'){hasRange=true;continue;}
    if(looksLikeSurahRange(line))return clarify;
    if(!exactVoiceLine(line,custom))return clarify;
  }
  if(!hasRange)return clarify;
  const all=structured(text,false,custom);
  return all?.intent==='add'?all:clarify;
}
export async function strictVoiceTranscript(ai:VoiceAI,text:string,custom:CustomZikr[]=[]):Promise<Extraction>{
  return confusableVerse(text)?clarify:looksLikeSurahRange(text)?exactVoiceRange(text,custom):(await inspect(ai,text,custom)).verified;
}
function signature(x:Extraction){
  return JSON.stringify({intent:x.intent,updates:x.updates.map(u=>[u.id,u.count]).sort(),newItems:(x.newItems||[]).map(u=>[normalize(u.label),u.count]).sort()});
}
export async function decideVoice(ai:VoiceAI,transcripts:[string,string],custom:CustomZikr[]=[]):Promise<VoiceDecision>{
  // Even agreement on an ending is not reliable for this observed phrase.
  // Never suggest one choice and then accept a bare number as confirmation.
  if(transcripts.some(confusableVerse))return {extraction:clarify,clarification:verseClarification};
  if(transcripts.some(looksLikeSurahRange)){
    const [first,second]=transcripts.map(t=>exactVoiceRange(t,custom));
    // An omitted range count means 1; an explicit 1 is compatible with it.
    // Any difference in actual deltas (including a dropped count >1) is
    // rejected atomically; neither a partial range nor a guessed count lands.
    if(first.intent==='add'&&second.intent==='add'&&signature(first)===signature(second))return {extraction:first};
    return {extraction:clarify,clarification:rangeClarification};
  }
  const [a,b]=await Promise.all(transcripts.map(t=>inspect(ai,t,custom)));
  if(a.invalid||b.invalid)return {extraction:clarify};
  if(signature(a.verified)===signature(b.verified)&&a.verified.intent==='add')return {extraction:a.verified};
  const first=single(a.raw),second=single(b.raw);
  if(first&&second&&candidateKey(first)===candidateKey(second)){
    // The name was independently understood; a count-only answer from this
    // same sender can resolve a missing or disputed numeric quantity.
    // Agreement on the exact name does not authorize overriding different
    // parsed quantities. In particular an ordinal may look like a count.
    return {extraction:clarify,pending:first};
  }
  const bothIgnored=a.verified.intent==='ignore'&&b.verified.intent==='ignore';
  const sharedCount=a.qty.size===1&&b.qty.size===1&&[...a.qty][0]===[...b.qty][0];
  if(bothIgnored&&!sharedCount)return {extraction:a.verified};
  // Never let a reconciliation call override two explicitly different
  // existing entries or reinterpret a multi-reading note as a single reading.
  if((first&&second&&'id' in first&&'id' in second&&first.id!==second.id)||
    a.raw.updates.length+(a.raw.newItems?.length||0)>1||b.raw.updates.length+(b.raw.newItems?.length||0)>1)return {extraction:clarify};
  if(!ai.reconcileVoice||!a.normalized.trim()||!b.normalized.trim())return {extraction:clarify};
  // Resolve a single name semantically across two alternative transcripts.
  // The AI receives no authority over the actual count, which is checked below.
  try{
    const candidate=await ai.reconcileVoice([a.normalized,b.normalized],custom);
    if(!candidate)return {extraction:bothIgnored?a.verified:clarify};
    if(first&&'id' in first&&candidateKey(candidate)!==candidateKey(first)||second&&'id' in second&&candidateKey(candidate)!==candidateKey(second))return {extraction:clarify};
    if(a.qty.size===1&&b.qty.size===1&&[...a.qty][0]===[...b.qty][0]){
      return {extraction:applyVoiceCount(candidate,[...a.qty][0],custom)};
    }
    // If a name was resolved by joint AI alone, require text with both name
    // and count, rather than guessing how a later bare number should be used.
    return {extraction:clarify};
  }catch{return {extraction:clarify};}
}
export async function verifyVoice(ai:VoiceAI,transcripts:[string,string],custom:CustomZikr[]=[]):Promise<Extraction>{
  return (await decideVoice(ai,transcripts,custom)).extraction;
}
