import {createHash} from 'node:crypto';
export type Count = number | null;
export type Counts = Record<string, Count>;
export type Delta = { id: string; count: number };
// hidden: removed from the list by an admin (/remove); it comes back if someone reads it again.
export type CustomZikr={id:string;label:string;aliases:string[];hidden?:boolean};
export type NewZikr={label:string;sourceName:string;count:number};
export const MAX_CUSTOM_ZIKR=100;
type Entry = { id: string; prefix: string; sample: Count; grouped: boolean; aliases: string[] };
const rawAzkar = [
['bismillah','بسم اللہ الرحمن الرحیم=','911','بسم اللہ|بسم اللہ الرحمن الرحیم|بسم اللہ الرحمان الرحیم|بسم اللہ الرحمن|بسم اللہ الرحمان|بسم اللہ شریف|بسمہ اللہ الرحمن الرحیم|بسمہ اللہ الرحمان الرحیم|تسمیہ|تسمیہ شریف|bismillah|bismilla|bismillah sharif|bismillah shareef|bismillah hir rahman nir raheem|bismillah hir rahman nir rahim|bismillah hir rehman nir raheem|bismillah hir rehman nir rahim|bismillah ir rahman ir rahim|bismillah ir rahman ir raheem|bismillah ar rahman ar rahim|bismillah ar rahman ar raheem|bismillah al rahman al rahim|bismillah ir rahman nir rahim|bismillah ir rahman nir raheem'],
['asma','اسماء الحسنی=','13','اسماء حسنی|اسمائے حسنی|اسما الحسنی|اسما حسنی|اسمائ الحسنی|اسماء الحسنا|اسماے حسنی|asma ul husna|asma al husna|asma e husna|asmaul husna'],
['allah','اللہ=','1299','allah'],
['ya_rabbi','یا ربّی=','1299','یا ربی|ya rabbi'],
['subhanallah','سبحان اللہ=','411','subhanallah|subhan allah'],
['alhamdulillah','الحمدللہ=','511','الحمد للہ|alhamdulillah'],
['allahuakbar','اللہ اکبر=','513','allahu akbar|allah akbar'],
['allahus_samad','اللہ الصمد=','18656','اللہ السمد|allahus samad|allah al samad'],
['hayy_qayyum','یاحیُّ یا قیُّوم=','411','یا حی یا قیوم|ya hayyu ya qayyum'],
['dhul_jalal','یا ذوالجلال ولاکرام= ','300','یا ذوالجلال والاکرام|یا ذا الجلال والاکرام|ya zul jalal wal ikram|ya zul jalali wal ikram|ya zuljalali wal ikram|ya zul jalal wal ikraam|ya zul jalali wal ikraam|ya dhul jalali wal ikram|ya zal jalali wal ikram|ya zuljalal wal ikram'],
['kalima_1','پہلا کلمہ=','52,900','اول کلمہ|کلمہ طیبہ|کلمہ طیبہ شریف|kalma tayyaba|kalma tayyiba|kalima tayyaba|kalima tayyiba|kalma tayyabah|kalma e tayyaba|kalma tayaba|pehla kalma|pahla kalma|pehla kalima|pahla kalima|pehla kalmah|pahla kalmah|pehla kalimah|pahla kalimah|first kalima|first kalma|کلمہ|کلمہ شریف|kalma|kalma sharif|kalma shareef|kalima|kalima sharif'],
['kalima_2','دوسرا کلمہ=','300','کلمہ شہادت|kalma shahadat|kalima shahadat|dosra kalma|doosra kalma|dusra kalma|dosra kalima|doosra kalima|dusra kalima|second kalima|second kalma'],
['kalima_3','تیسرا کلمہ=','1200','کلمہ تمجید|kalma tamjeed|kalima tamjeed|teesra kalma|tisra kalma|teesra kalima|tisra kalima|third kalima|third kalma'],
['kalima_4','چوتھا کلمہ=','50','کلمہ توحید|kalma tauheed|kalma tawheed|kalima tauheed|chotha kalma|chautha kalma|choutha kalma|chotha kalima|chautha kalima|choutha kalima|fourth kalima|fourth kalma'],
['ayat_karima','آیت کریمہ=','380','ayat kareema|ayat karima|ayat e kareema|ayat e karima|ayate karima|ayate kareema|aayat e kareema|aayat kareema|آیت کریمہ شریف|آیتِ کریمہ|ayat karima sharif'],
['ayat_kursi','آیت الکرسی=','568','آیت الکرسی|آیت کرسی|ayat ul kursi|ayatul kursi|ayat al kursi|aayat ul kursi|aayat al kursi|aayatul kursi|ayat e kursi|aytal kursi|ayatal kursi|ayat ul kursi shareef|آیۃ الکرسی|آیت الکرسی شریف|آیت الکرسی پاک|ayatul kursi sharif'],
['hawqala','لا حول ولا قوت الا باللہ =','100','لا حول ولا قوة الا بالله|لا حول ولا قوۃ الا باللہ|la hawla wala quwwata illa billah|la hawla wala quwwata|la hol wala quwwat|lahol wala quwwat|lahol|لاحول|لا حول|lahaul|la hawl|لاحول ولا قوۃ|لاحول ولا قوت|lahol wala quwwata illa billah|la hawla'],
['ya_salam','یا سلام یااللہ=','100','یا سلام یا اللہ|ya salam ya allah|ya salaam ya allah|ya salam ya allaah|ya salaam ya allaah'],
['ya_hafiz','یا حفیظ۔','1210','ya hafiz|ya hafeez'],
['talbiyah','تلبیہ۔','113','talbiyah|talbia|talbiya|talbiah|تلبیہ|تلبیہ شریف|لبیک اللہم لبیک|labbaik allahumma labbaik|labbaik allahuma labbaik|لبیک'],
['subhan_bihamdihi','سبحان اللہ وبحمدہ۔','100','subhanallah wa bihamdihi|سبحان اللہ و بحمدہ|سبحان اللہ وبحمدہ سبحان اللہ العظیم|سبحان اللہ و بحمدہ سبحان اللہ العظیم|subhanallahi wa bihamdihi|subhanallah wa bihamdihi subhanallahil azeem|subhan allah wa bihamdihi'],
['inna_lillah','انا للہ و ا نا علیہ راجعون۔','100','انا للہ و انا الیہ راجعون|انا للہ وانا الیہ راجعون|inna lillahi wa inna ilaihi rajiun'],
['dua_jamila','دعا جمیلہ۔ ','','dua jamila|دعائے جمیلہ'],
['rabbi_inni','رب انی لما انزلت۔ ','100','رب انی لما انزلت الی من خیر فقیر|rabbi inni lima anzalta'],
['durood_pak','درود پاک۔ ','4,58,671','درود شریف|darood|durood|darud|darood shreef|darood pak|durood pak|darood shareef|darood sharif|durood sharif|durood shareef|durood shreef|darud sharif|dorood|dorood sharif|dorood pak|darood e pak|درود|drood|drood pak|drood shareef|drood sharif|durood e pak|durood-e-pak|durod|durod pak|durod sharif|durood e sharif|darood e sharif|درود شریف پاک|درود ابراہیمی|درود ابراہیم|درود ابراھیمی|درود ابراھیم|درود ابراہیمیہ|darood ibrahimi|durood ibrahimi|darood e ibrahimi|durood e ibrahimi|darood ibraheemi|durood ibraheemi|darood ibrahim|durood ibrahim'],
['durood_tanjina','درود  تنجینا۔','3','درود تنجینا|درود تنجینا|durood tanjina|darood tanjeena|darood tanjina|darod tanjina|darod tanjeena|durood tanjeena|darud tanjina|durud tanjina|drood tanjina|durood e tanjina'],
['durood_taj','درود تاج=','22','durood taj|darood taj|darod taj|darud taj|durud taj|drood taj|dorood taj|durood e taj|darood e taj|durod taj'],
['para','پارہ= ','','پارے|para|paray|juz|جز'],
['quran','قران پاک۔','','قرآن پاک|قرآن مجید|quran pak|quran|ختم قرآن|khatam quran']
];
const surahNames = [
'الفاتحہ','البقرۃ','آل عمران','النساء','المائدہ','الانعام','الاعراف','الانفال','التوبہ','یونس','ہود','یوسف','الرعد','ابراہیم','الحجر','النحل','بنی اسرئیل1 (الاسراء)','الکہف','مریم','طٰہٰ','الانبیاء','الحج','المؤمنون','النور','الفرقان','الشعراء','النمّل','القصص','العنکبوت','الروم','لقمان','السجدۃ','الاحزاب','سبا','فاطر','یٰسٓ','الصافات','ص','الزمر','المؤمن (غافر)','فصلت (حم السجدہ)','الشوریٰ','الزخرف','الدخان','الجاثیہ','الاحقاف','محمد','الفتح','الحجرات','ق','الذاریات','الطور','النجم','القمر','الرحمان','الواقعہ','الحدید','المجادلہ','الحشر','الممتحنہ','الصف','الجمعہ','المنافقون','التغابن','الطلاق','التحریم','الملک','القلم','الحاقہ','المعارج','نوح','الجن','المزمل','المدثر','القیامۃ','الدہر (الانسان)','المرسلات','النبا','النازعات','عبس ','التکویر','الانفطار','المطففین','الانشقاق','البروج','الطارق','الاعلیٰ','الغاشیہ','الفجر','البلد','الشمس','اللیل','الضحیٰ','الانشرح ','التین','العلق','القدر','البینہ','الزلزال','العادیات','القارعہ','التکاثر','العصر','الہمزہ','الفیل','قریش','الماعون','الکوثر','الکافرون','النصر','اللھب ','الاخلاص','الفلق','الناس'
];
const samples = [
263,5,3,3,4,3,3,3,3,3,3,3,3,2,3,3,3,2,3,3,3,4,2,2,2,2,2,2,2,3,3,3,3,2,2,5,2,2,2,3,3,3,2,3,3,3,3,3,3,3,3,3,3,4,9,3,4,4,3,3,3,3,3,3,3,3,12,3,3,3,3,3,10,3,3,3,3,8,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,121,3,3,3,3,3,3,3,3,3,3,3,28,3,1074,4,3,3,24621,204,204
];
const latin = [
'fatiha','baqarah','aal imran','nisa','maidah','anam','araf','anfal','tawbah','yunus','hud','yusuf','rad','ibrahim','hijr','nahl','isra','kahf','maryam','taha','anbiya','hajj','muminun','nur','furqan','shuara','naml','qasas','ankabut','rum','luqman','sajdah','ahzab','saba','fatir','yaseen','saffat','sad','zumar','ghafir','fussilat','shura','zukhruf','dukhan','jathiyah','ahqaf','muhammad','fath','hujurat','qaf','dhariyat','tur','najm','qamar','rahman','waqiah','hadid','mujadilah','hashr','mumtahanah','saff','jumuah','munafiqun','taghabun','talaq','tahrim','mulk','qalam','haqqah','maarij','nuh','jinn','muzzammil','muddaththir','qiyamah','insan','mursalat','naba','naziat','abasa','takwir','infitar','mutaffifin','inshiqaq','buruj','tariq','ala','ghashiyah','fajr','balad','shams','layl','duha','inshirah','tin','alaq','qadr','bayyinah','zalzalah','adiyat','qariah','takathur','asr','humazah','fil','quraysh','maun','kawthar','kafirun','nasr','lahab','ikhlas','falaq','nas'
];
const extras:Record<number,string[]> = {
  1:['fatihah','fateha','fatehah','فاتحہ','فاتح','fatiha','fatha','fateh','fatih'],
  6:['inam','inaam','anaam','an am','al anam','al inaam','an’aam','an’am','انعام'],
  2:['baqara','baqra','baqrah','bakara','bakarah','bakra','bakrah','بقرہ','بقرۃ','بکرا','بکرہ'],
  17:['بنی اسرائیل','الاسراء','isra','bani israel','اسرائیل','بنی اسرائل','اسرائل','بنو اسرائیل','بنی اسراییل','بنی اسراءیل','اسراییل','اسراءیل','بنی اسرایل','اسرایل','israel','israeel','israil','bani israil','bani israeel','al isra','israa'],
  23:['المومنون','مومنون','مؤمنون','mominun'],
  36:['یس','یاسین','یٰس','یسین','یس شریف','یسین شریف','یاسین شریف','yasin','ya seen','yaseen shareef','yaseen sharif','yasin shareef','yasin sharif'],
  18:['کہف','kahaf'],
  56:['واقعہ','waqia','waqiya','waqeya'],
  67:['ملک','ملک شریف','mulak','mulk sharif','تبارک','تبارک الذی','tabarak','tabarakallazi'],
  73:['مزمل','muzammil','muzzamil','muzamil'],
  102:['تکاثر','takasur','takathur','takasoor'],
  106:['قریش','quraish','quresh','qureish'],
  108:['کوثر','kausar','kosar','kauser','kousar','kawsar','kauthar','kusar','kosr','kausr','kawthar','koser'],
  40:['المؤمن','المومن','غافر','مومن'],
  41:['فصلت','حم السجدہ','حم سجدہ'],
  55:['الرحمن','رحمان','رحمن','rehman'],
  76:['الدہر','الانسان','انسان','دہر'],
  94:['الشرح','شرح','الم نشرح','انشراح','ash sharh'],
  111:['اللہب','لہب','المسد','مسد','masad'],
  112:['اخلاص','قل ہو اللہ','قل ھو اللہ','قل ہو اللہ احد شریف','qul hu allah','qul huwallah','qul hu wallah','اخلاص شریف','قل ہو اللہ احد','qul huwallahu ahad'],
  114:['naas','an nas','an naas','anas','الناس','ناس'],
};
function azEntry([id,prefix,sample,aliases]:string[]):Entry {
  return {id,prefix,sample:sample?Number(sample.replaceAll(',','')):null,grouped:sample.includes(','),aliases:[prefix.trim().replace(/[=۔]+$/u,'').trim(),...aliases.split('|')]};
}
export const entries:Entry[] = [
  ...rawAzkar.map(azEntry),
  ...surahNames.map((name,i)=>({id:'surah_'+String(i+1).padStart(3,'0'),prefix:`${i+1}. سورۃ ${name}=${i===59?' ':''}`,sample:samples[i],grouped:i===111,aliases:[name.trim(),latin[i],...(extras[i+1]||[])]}))
];
if(surahNames.length!==114||samples.length!==114||latin.length!==114) throw Error('Catalog incomplete');
export const byId = new Map(entries.map(e=>[e.id,e]));
export const sampleCounts = ():Counts => Object.fromEntries(entries.map(e=>[e.id,e.sample]));
export const zeroCounts = (custom:CustomZikr[]=[]):Counts => Object.fromEntries([...entries.map(e=>[e.id,e.sample===null?null:0]),...custom.map(e=>[e.id,0])]);
export const knownId=(id:string,custom:CustomZikr[]=[])=>byId.has(id)||custom.some(e=>e.id===id);
export const MAX_COUNT = 1_000_000_000;
export function digits(s:string):string {
  return s.replace(/[۰-۹٠-٩]/gu,c=>String(c.charCodeAt(0)-(c>='۰'?0x6f0:0x660)));
}
export function parseIntegerCount(raw:string):number{
  const grouped=digits(raw).replace(/[،٬]/gu,',');
  if(!/^\d+(?:,\d+)*$/u.test(grouped))return NaN;
  // "1,42000" is 1,42,000 with its last comma left out; "1,00" stays unclear.
  if(grouped.includes(',')&&!/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d{1,2},\d{5})$/u.test(grouped))return NaN;
  return Number(grouped.replaceAll(',',''));
}
// "تلبیہ7" / "100بار": a count written against the word is still a count.
// "10٫000": the Arabic decimal sign is used as a thousands mark before three digits.
// "1 Tasbeeh Ya Salaam", "3 تسبیح یا سلام", "ek tasbeeh": one tasbeeh is 100 (group rule).
const TASBEEH=100;
const tasbeehWord='(?:tasbeeh|tasbih|tasbeh|tasbee|tasbi|تسبیح|تسبیحات|تسبیحیں)';
// "1 kalma 3", "2 kalma3", "1 کلمہ 3": which kalima, then how many times (group rule).
const KALIMA_NAMES=['','پہلا کلمہ','دوسرا کلمہ','تیسرا کلمہ','چوتھا کلمہ'];
export function kalimaNumbered(s:string):string{
  return s.split(/\r?\n/u).map(l=>l.replace(/^(\s*)([1-4۱-۴١-٤])\s*(?:kalma|kalima|kalmah|kalimah|kalme|کلمہ)\s*([0-9۰-۹٠-٩][0-9۰-۹٠-٩,]*)\s*(?:bar|baar|times?|بار|مرتبہ|دفعہ)?\s*$/iu,(_m,sp,n,c)=>sp+KALIMA_NAMES[Number(digits(n))]+' '+c)).join('\n');
}
// "پھلے تین کلمے 100 100 دفعہ": the first two, three or four kalimas, that many times each.
const FIRST_N:Record<string,number>={'2':2,'3':3,'4':4,دو:2,تین:3,چار:4,do:2,two:2,teen:3,tin:3,three:3,char:4,chaar:4,four:4};
export function firstKalimas(s:string):string{
  const N='[0-9۰-۹٠-٩][0-9۰-۹٠-٩,]*',U='(?:بار|مرتبہ|دفعہ|bar|baar|dafa|times?)',W='(?:پہلے|پھلے|pehle|pehlay|pahle|phle|first)\\s+([234۲۳۴٢٣٤]|دو|تین|چار|do|two|teen|tin|three|chaa?r|four)\\s+(?:کلمے|کلمہ|کلمات|kalme|kalmay|kalma|kalmas|kalima|kalimas|kalimay)';
  const after=new RegExp('^\\s*'+W+'\\s*[=:۔\\-–]*\\s*('+N+')(?:\\s*[-–,،]?\\s*\\2)?\\s*'+U+'?[\\s۔.!]*$','iu');
  const before=new RegExp('^\\s*('+N+')(?:\\s*[-–,،]?\\s*\\1)?\\s*'+U+'?\\s+'+W+'[\\s۔.!]*$','iu');
  return s.split(/\r?\n/u).map(l=>{
    const a=after.exec(l),b=a?null:before.exec(l);if(!a&&!b)return l;
    const n=FIRST_N[digits(a?a[1]:b![2]).toLowerCase()],c=a?a[2]:b![1];
    return n?KALIMA_NAMES.slice(1,n+1).map(k=>k+' '+c).join('\n'):l;
  }).join('\n');
}
// The group's template writes Surah 17 as «بنی اسرئیل1 (الاسراء)»: that 1 is not a count.
export function cleanTemplateNames(s:string):string{return s.replace(/اسرا?ئیل\s*1?\s*\(\s*الاسراء?\s*\)/gu,'اسرائیل')
  // The second name in brackets is the same Surah, not another reading.
  .replace(/(فصلت|المؤمن|المومن|مومن|الدہر|دہر|الدھر)\s*\(\s*(?:حم\s*(?:ال)?سجد[ہۃةه]|(?:ال)?غافر|(?:ال)?انسان)\s*\)/gu,'$1');}
// "سوہ المنفقون": a mistyped «سورہ», or a Surah name one letter off. The line is corrected
// only when exactly one Surah fits; two possible Surahs are left for the bot to ask about.
const SURAH_TYPO='سوہ|سروہ|سورھ|سورا|سوراہ|سورۂ|سورہء|سوورہ|سوره|سورہہ|صورہ|صورۃ|سوۃ|سورو|سوری|suarh|surh|suraah|soorah|soora|surrah|suraha|sorh|surha|sirah|surat ul|surah al';
const surahLine=new RegExp('^(\\s*(?:[0-9۰-۹٠-٩]{1,3}\\s*[.)\\-–]\\s*)?)(سورہ|سورۃ|سورة|سورت|surah|surat|sura|'+SURAH_TYPO+')\\s+([^0-9۰-۹٠-٩=:\\n]+?)(\\s*[=۔:.\\-–]*\\s*(?:[0-9۰-۹٠-٩][0-9۰-۹٠-٩,]*)?\\s*(?:بار|مرتبہ|دفعہ|times?|bar|baar|dafa)?[\\s۔.!]*)$','iu');
const surahKeys=()=>entries.filter(e=>e.id.startsWith('surah_')).flatMap(e=>e.aliases.map(a=>({id:e.id,key:normalize(a).replace(/^(?:surah|سورہ)/u,'').replace(/^(?:ال|al)/u,'')})));
let surahKeyCache:{id:string;key:string}[]|null=null;
function oneLetterOff(a:string,b:string):boolean{
  if(a===b)return true;
  if(Math.abs(a.length-b.length)>1)return false;
  let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;
  if(a.length===b.length)return a.slice(i+1)===b.slice(i+1)||(a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
  return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
}
export function closeSurah(name:string):string|undefined{
  const full=normalize(name),key=full.replace(/^(?:ال|al)/u,'');
  if(key.length<5)return undefined;
  // Compared with and without «ال», so «انساء» fits both النساء and الانسان and is asked about.
  const ids=new Set((surahKeyCache??=surahKeys()).filter(k=>k.key.length>=4&&((k.key[0]===key[0]&&oneLetterOff(key,k.key))||oneLetterOff(full,'ال'+k.key))).map(k=>k.id));
  return ids.size===1?[...ids][0]:undefined;
}
export function fixSurahTypos(s:string):string{
  return s.split(/\r?\n/u).map(l=>{
    const m=surahLine.exec(l);if(!m)return l;
    const [,lead,word,name,tail]=m;
    if(resolveName('سورہ '+name))return /^(?:سورہ|سورۃ|سورة|سورت|surah|surat|sura)$/iu.test(word)?l:lead+'سورہ '+name+tail;
    const id=closeSurah(name);
    return id?lead+'سورہ '+byId.get(id)!.prefix.replace(/^\s*\d+\.\s*سور[ہۃ]\s*/u,'').replace(/\d|\(.*?\)|[=۔]/gu,'').trim()+tail:l;
  }).join('\n');
}
export function normalizeCountWords(s:string):string{
  s=fixSurahTypos(s);
  s=firstKalimas(cleanTemplateNames(s));
  s=kalimaNumbered(s);
  s=s.replace(/([0-9۰-۹٠-٩])[٫](?=[0-9۰-۹٠-٩]{3}(?![0-9۰-۹٠-٩]))/gu,'$1');
  s=s.replace(new RegExp('(?<![\\p{L}\\d])(?:ek|aik|ik|one|ایک|اک)\\s+'+tasbeehWord+'(?![\\p{L}])','giu'),String(TASBEEH));
  s=s.replace(new RegExp('(?<![\\p{L}\\d])([0-9۰-۹٠-٩]{1,3})\\s*'+tasbeehWord+'(?![\\p{L}])','giu'),(_m,n)=>String(Number(digits(n))*TASBEEH));
  return s;
}
// Roman «Ya …» names of Allah, so "Ya Wali Ya Nasir 100" reads as «یا ولی یا نصیر».
const ROMAN_NAMES:Record<string,string>={rahman:'رحمن',rehman:'رحمن',raheem:'رحیم',rahim:'رحیم',malik:'مالک',quddus:'قدوس',quddoos:'قدوس',salam:'سلام',salaam:'سلام',momin:'مومن',mumin:'مومن',muhaymin:'مہیمن',muhaimin:'مہیمن',aziz:'عزیز',azeez:'عزیز',jabbar:'جبار',mutakabbir:'متکبر',khaliq:'خالق',bari:'باری',musawwir:'مصور',ghaffar:'غفار',qahhar:'قہار',qahar:'قہار',wahhab:'وہاب',wahab:'وہاب',razzaq:'رزاق',razaq:'رزاق',fattah:'فتاح',fatah:'فتاح',alim:'علیم',aleem:'علیم',basit:'باسط',rafi:'رافع',muizz:'معز',sami:'سمیع',samee:'سمیع',samiu:'سمیع',basir:'بصیر',baseer:'بصیر',hakam:'حکم',adl:'عدل',latif:'لطیف',lateef:'لطیف',khabir:'خبیر',khabeer:'خبیر',halim:'حلیم',haleem:'حلیم',azim:'عظیم',azeem:'عظیم',ghafur:'غفور',ghafoor:'غفور',shakur:'شکور',shakoor:'شکور',ali:'علی',kabir:'کبیر',kabeer:'کبیر',hafiz:'حفیظ',hafeez:'حفیظ',muqit:'مقیت',muqeet:'مقیت',hasib:'حسیب',haseeb:'حسیب',jalil:'جلیل',jaleel:'جلیل',karim:'کریم',kareem:'کریم',raqib:'رقیب',raqeeb:'رقیب',mujib:'مجیب',mujeeb:'مجیب',mujibo:'مجیب',mujibu:'مجیب',mujeebo:'مجیب',wasi:'واسع',hakim:'حکیم',hakeem:'حکیم',wadud:'ودود',wadood:'ودود',majeed:'مجید',shahid:'شہید',shaheed:'شہید',haq:'حق',haqq:'حق',wakil:'وکیل',wakeel:'وکیل',qawi:'قوی',qawiyy:'قوی',qavi:'قوی',matin:'متین',mateen:'متین',wali:'ولی',hamid:'حمید',hameed:'حمید',muhyi:'محیی',muhyee:'محیی',muhayyo:'محیی',muhayyu:'محیی',muhayyi:'محیی',muhyiu:'محیی',muhiyu:'محیی',mumit:'ممیت',mumeet:'ممیت',hayy:'حی',hayyu:'حی',hai:'حی',qayyum:'قیوم',qayyoom:'قیوم',qayum:'قیوم',wahid:'واحد',ahad:'احد',samad:'صمد',qadir:'قادر',qadeer:'قدیر',muqtadir:'مقتدر',awwal:'اول',akhir:'آخر',zahir:'ظاہر',batin:'باطن',barr:'بر',tawwab:'تواب',tawab:'تواب',afuw:'عفو',afu:'عفو',rauf:'رؤف',raoof:'رؤف',ghani:'غنی',mughni:'مغنی',nafi:'نافع',nur:'نور',noor:'نور',hadi:'ہادی',badi:'بدیع',baqi:'باقی',waris:'وارث',warith:'وارث',rashid:'رشید',rasheed:'رشید',sabur:'صبور',saboor:'صبور',nasir:'نصیر',naseer:'نصیر',allah:'اللہ',allaah:'اللہ',rabbi:'ربی',rab:'رب',mujeebu:'مجیب',kafi:'کافی',shafi:'شافی',shafee:'شافی'};
export function romanYaNames(s:string):{urdu:string;roman:string}|null{
  const m=/^\s*((?:ya\s+[a-z']{2,12}\s*){1,4}?)\s*[:=\-–—.,]*\s*([0-9][0-9,]*)\s*(?:bar|baar|times?|dafa)?\s*[.!]*\s*$/iu.exec(s)
    ??/^\s*([0-9][0-9,]*)\s*(?:bar|baar|times?|dafa)?\s*[:=\-–—.,]*\s*((?:ya\s+[a-z']{2,12}\s*){1,4}?)\s*[.!]*\s*$/iu.exec(s);
  if(!m)return null;
  const [names,count]=/^[0-9]/u.test(m[1])?[m[2],m[1]]:[m[1],m[2]];
  const parts=names.trim().split(/\s+/u);
  const out:string[]=[];
  for(let i=0;i<parts.length;i+=2){const u=ROMAN_NAMES[parts[i+1]?.toLowerCase().replace(/'/gu,'')];if(parts[i].toLowerCase()!=='ya'||!u)return null;out.push('یا '+u);}
  return {urdu:out.join(' ')+' '+count,roman:names.trim().replace(/\s+/gu,' ')};
}
export function splitGluedCount(s:string):string{
  return s.replace(/(\p{L})(?=[0-9۰-۹٠-٩])/gu,'$1 ').replace(/([0-9۰-۹٠-٩])(?=[\u0600-\u06ff])(?=\p{L})/gu,'$1 ');
}
// "1. سورۃ الزخرف=1": a list number at the start of a line is not a count or a Surah number.
export function stripListNumbers(s:string):string{
  return s.split(/\r?\n/u).map(l=>{
    const dot=l.replace(/^(\s*)[0-9۰-۹٠-٩]{1,3}\s*[.)۔]\s*(?=\S*\p{L})/u,'$1');
    if(dot!==l)return dot;
    // "1- درود پاک 100": a dash number is list numbering only when the line has its own count.
    const m=/^(\s*)[0-9۰-۹٠-٩]{1,3}\s*[-–—]\s*(.*\p{L}.*)$/u.exec(l);
    return m&&/[0-9۰-۹٠-٩]/u.test(m[2])?m[1]+m[2]:l;
  }).join('\n');
}
export function normalize(s:string):string {
  return digits(s.normalize('NFKC')).toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200b-\u200f\u202a-\u202e]/gu,'')
    .replace(/[آأإٱ]/gu,'ا').replace(/[ك]/gu,'ک').replace(/[يى]/gu,'ی')
    .replace(/[ةۀۃۂه]/gu,'ہ').replace(/ؤ/gu,'و').replace(/ھ/gu,'ہ')
    .replace(/[\s\p{P}]+/gu,'');
}
// Distinct devotional phrases must never be collapsed by phonetic or learned
// alias matching. These remain dynamic items, not changes to the fixed list.
export const HAFIZ_VERSE='إِنَّ رَبِّي عَلَىٰ كُلِّ شَيْءٍ حَفِيظٌ';
export const QADIR_PHRASE='إِنَّ رَبِّي عَلَى كُلِّ شَيْءٍ قَدِيرٌ';
// «شئ», «شیء», «شئی», «شے»… and «ان/انا», «کل/کلی»: every common way of writing the verse.
const stems=[...['ان','انا','اننا'].flatMap(i=>['علی','علا'].flatMap(a=>['کل','کلی','کلے'].flatMap(k=>['شیء','شئی','شی','شے','شئ','شیئ','شئے','شیئی','شییء','شیئن','شئن','شیءن'].map(sh=>i+' ربی '+a+' '+k+' '+sh)))),'ان ربی اللہ کل شئی'];
export const PROTECTED_ZIKR=[
  {label:HAFIZ_VERSE,aliases:[...stems.flatMap(p=>['حفیظ','حفیز','حفیض','حفیظن','حافظ'].map(end=>p+' '+end)),'inna rabbi ala kulli shayin hafeez','inna rabbi ala kulli shai in hafiz','inna rabbi ala kul shay hafiz']},
  {label:QADIR_PHRASE,aliases:[...stems.flatMap(p=>['قدیر','قدیرن','قادر'].map(end=>p+' '+end)),'inna rabbi ala kulli shayin qadeer','inna rabbi ala kulli shayin qadir','inna rabbi ala kulli shai in qadir','inna rabbi ala kul shay qadeer']},
  {label:'یا محیی',aliases:['یا محی','یا محیو','یا محیی','یا محیّی','یا محییُ','یامحیی','یامحی','یا محیّو','یا مہیو','یا مہی','یا موحیو','یا محیہ','یا محیے','یا مہییو','یا محیئو','ya muhyi','ya muhayyu','ya muhiy','ya muhyii','ya muhayy','ya muhayyi','ya mohi','ya mohy','ya mohayyu','ya muhyee','ya muhayu','ya muhi','ya muhiyu']},
  {label:'یا حی',aliases:['یا حی','یا حیو','ya hayy','ya hayyu','ya hay','ya hai']},
  {label:'یا سلام',aliases:['یا سلام','یاسلام','یا سلامُ','ya salam','ya salaam','ya salamu']},
  {label:'یا قیوم',aliases:['یا قیوم','ya qayyum','ya qayoom','ya qayum','ya qayyoom']},
  {label:'یا قدیر',aliases:['یا قدیر','ya qadeer','ya qadeir']},
  {label:'یا قادر',aliases:['یا قادر','ya qaadir']},
];
export function protectedExtraName(name:string){
  const key=normalize(name);
  return PROTECTED_ZIKR.find(x=>[x.label,...x.aliases].some(a=>normalize(a)===key));
}
export function protectedTargetSupported(id:string,custom:CustomZikr[],source:string){
  const protectedItem=protectedExtraName(custom.find(x=>x.id===id)?.label||'');
  const target=protectedItem?[protectedItem.label,...protectedItem.aliases]:id==='hayy_qayyum'||id==='ya_salam'?byId.get(id)!.aliases:undefined;
  return !target||target.some(a=>normalize(source).includes(normalize(a)));
}
// "النباء" with a final hamza is a common spelling of "النبا": retry without it.
export function resolveName(s:string,custom:CustomZikr[]=[]):string|undefined {
  const found=resolveNameCore(s,custom);
  if(found)return found;
  // "والناس", "والضحیٰ", "والعصر": Surah names as recited, with «و» before «ال».
  const noWa=s.replace(/(^|\s)و(?=ال)/gu,'$1');
  if(noWa!==s){const r=resolveNameCore(noWa,custom);if(r)return r;}
  // "الشعرا", "النسا", "الاسرا", "الانبیا": the final hamza is often left off.
  if(/ا[\s\u0640]*$/u.test(s)){const r=resolveNameCore(s.replace(/ا[\s\u0640]*$/u,'اء'),custom);if(r)return r;}
  if(!/ء[\s\u0640]*$/u.test(s))return undefined;
  return resolveNameCore(s.replace(/ء[\s\u0640]*$/u,''),custom);
}
function resolveNameCore(s:string,custom:CustomZikr[]=[]):string|undefined {
  const protectedItem=protectedExtraName(s);
  if(protectedItem){
    // Historical custom aliases cannot redirect an explicitly distinct name.
    const same=custom.filter(e=>protectedExtraName(e.label)?.label===protectedItem.label);
    return same.length===1?same[0].id:undefined;
  }
  let n=normalize(s);
  const prefix=/^(surah|surat|sorah|sorat|sura|sora|سورہ|سورت|سورۃ)/u;
  const prefixed=prefix.test(n);
  n=n.replace(prefix,'');
  const found=entries.filter(e=>{
    if(prefixed&&!e.id.startsWith('surah_')) return false;
    return e.aliases.some(a=>{
      const norm=normalize(a);
      if(!e.id.startsWith('surah_')) return norm===n;
      const plain=norm.replace(/^(ال|al)/u,'');
      const target=n.replace(/^(ال|al)/u,'');
      // In explicit Roman Surah names, optional terminal h is common.
      // Never choose an ambiguous alias: the caller accepts exactly one match.
      const latinEnding=(v:string)=>/^[a-z]{4,}$/u.test(v)?v.replace(/h$/u,''):v;
      // English sun-letter spellings: Ar-Rahman, At-Tin, As-Sajdah, Ash-Shams.
      const sun=/^[a-z]+$/u.test(target)?target.replace(/^(?:ash|adh|ath|a[trsdzn])(?=[a-z]{3})/u,''):target;
      return norm===n||plain===target||(sun!==target&&plain===sun)||(prefixed&&(latinEnding(plain)===latinEnding(target)||sun!==target&&latinEnding(plain)===latinEnding(sun)));
    });
  });
  const matchingCustom=prefixed?[]:custom.filter(e=>[e.label,...e.aliases].some(a=>normalize(a)===n));
  const matches=[...found.map(e=>e.id),...matchingCustom.map(e=>e.id)];
  return matches.length===1?matches[0]:undefined;
}
export function render(counts:Counts,custom:CustomZikr[]=[]):string {
  const added=custom.filter(e=>!e.hidden).map(e=>{const count=counts[e.id];if(!Number.isSafeInteger(count)||Number(count)<0||Number(count)>MAX_COUNT)throw Error('Invalid custom count');return e.label+'='+String(count);}).join('\n');
  return entries.map((e,i)=>{
    const count=counts[e.id];
    if(count!==null&&(!Number.isSafeInteger(count)||count<0||count>MAX_COUNT)) throw Error('Invalid count: '+e.id);
    const sep=[24,27,29].includes(i)?'\n\n':'\n';
    const value=count===null?'':e.grouped?count.toLocaleString('en-IN'):String(count);
    return (i===24&&added?'\n'+added:'')+(i===0?'':sep)+e.prefix+value;
  }).join('');
}
export function parseSeed(input:string):Counts {
  const lines=input.replace(/\r/g,'').split('\n').map(l=>l.trim()).filter(Boolean);
  if(lines.length!==entries.length) throw Error(`Expected ${entries.length} non-empty lines; got ${lines.length}. Use /template and fill every line.`);
  const counts:Counts={};
  for(let i=0;i<entries.length;i++){
    const e=entries[i], prefix=e.prefix.trimEnd(), line=digits(lines[i]);
    if(!line.startsWith(prefix)) throw Error(`Line ${i+1}: expected ${prefix}`);
    const tail=line.slice(prefix.length).trim();
    if(!tail){if(e.sample!==null) throw Error('Count required: '+prefix); counts[e.id]=null; continue;}
    if(!/^\d+(?:[,،٬]\d+)*$/u.test(tail)) throw Error('Invalid count: '+prefix);
    const n=parseIntegerCount(tail);
    if(!Number.isSafeInteger(n)||n<0||n>MAX_COUNT) throw Error('Out of range: '+prefix);
    counts[e.id]=n;
  }
  return counts;
}
export function applyDeltas(counts:Counts, updates:Delta[],custom:CustomZikr[]=[]):Counts {
  const next={...counts};
  for(const {id,count} of updates){
    if(!knownId(id,custom)||!Number.isSafeInteger(count)||count<=0||count>MAX_COUNT) throw Error('Invalid delta');
    const n=(next[id]??0)+count;
    if(n>MAX_COUNT) throw Error('Count limit exceeded');
    next[id]=n;
  }
  return next;
}
// A pasted WhatsApp chat export ("[9:15 AM, 21/12/2026] Name: ...") is history.
const exportHeaderRe=/^\s*(?:\[\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?,\s*\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}\]|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?\s*[-–])\s*[^:\n]{1,100}:/iu;
export function isChatExport(s:string):boolean{return s.split(/\r?\n/).some(l=>exportHeaderRe.test(digits(l)));}
export function isSnapshot(s:string):boolean {
  const lines=s.split(/\r?\n/);
  // Pasted WhatsApp exports are history, not new contributions. Live messages
  // contain only the body, not the timestamp-and-sender export prefix.
  const exportHeader=/^\s*(?:\[\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?,\s*\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}\]|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?\s*[-–])\s*[^:\n]{1,100}:/iu;
  if(lines.some(l=>exportHeader.test(digits(l))))return true;
  if(lines.filter(l=>/^\s*[۰-۹٠-٩\d]{1,3}\.\s*سور[ہۃةت]/u.test(l)).length>=20||lines.length>=100)return true;
  // A copy of the bot's own list starts its lines with the catalog's labels
  // ("بسم اللہ الرحمن الرحیم=911"). A member's own list ("یوسف = 1") does not,
  // so a long personal report is no longer mistaken for a snapshot.
  const counted=lines.filter(l=>/[=۔]\s*[\d۰-۹٠-٩,،]+\s*$/u.test(l));
  if(lines.length<20||counted.length<20)return false;
  const labels=entries.map(e=>normalize(e.prefix.replace(/[=۔]\s*$/u,'')));
  return counted.filter(l=>{const key=normalize(l.replace(/[=۔].*$/u,''));return key.length>0&&labels.includes(key);}).length>=10;
}
// Letter-folded words with spaces kept: used to look for catalog names inside chat.
export function fold(s:string):string{
  return digits(s.normalize('NFKC')).toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200b-\u200f\u202a-\u202e]/gu,'')
    .replace(/[آأإٱ]/gu,'ا').replace(/[ك]/gu,'ک').replace(/[يى]/gu,'ی')
    .replace(/[ةۀۃۂه]/gu,'ہ').replace(/ؤ/gu,'و').replace(/ھ/gu,'ہ')
    .replace(/[\s\p{P}\p{S}]+/gu,' ').trim();
}
// Everyday praise words appear in normal chat (ان شاء اللہ، الحمدللہ) and are
// not evidence that a message is a reading report.
export const PRAISE_IDS=new Set(['allah','subhanallah','alhamdulillah','allahuakbar','bismillah','inna_lillah','ya_rabbi']);
const reportWords=['سورہ','سورت','سورتیں','surah','surat','sura','sorah','surahs','قل','qul','quls','پارہ','پارے','para','juz','قران','quran','ختم','khatam','تسبیح','tasbeeh','ذکر','zikr','azkar','اذکار','وظیفہ','wazifa'];
export function mentionsCatalog(text:string,custom:CustomZikr[]=[]):boolean{
  const words=fold(text);if(!words)return false;
  const joined=words.replace(/ /gu,''),tokens=new Set(words.split(' '));
  if(reportWords.some(w=>tokens.has(fold(w))))return true;
  const names=[...entries.filter(e=>!PRAISE_IDS.has(e.id)).flatMap(e=>e.aliases),...custom.flatMap(c=>[c.label,...c.aliases]),...PROTECTED_ZIKR.flatMap(p=>[p.label,...p.aliases])];
  return names.some(a=>{const n=normalize(a);if(!n)return false;return n.length>=5?joined.includes(n):tokens.has(fold(a));});
}

// New labels come from a classified reading report, not arbitrary chat. Only
// Urdu/Arabic script is accepted for display; aliases must be actual names.
export function validNewZikr(item:NewZikr,text?:string):boolean{
  if(!item||typeof item.label!=='string'||typeof item.sourceName!=='string'||!Number.isSafeInteger(item.count)||item.count<=0||item.count>MAX_COUNT)return false;
  if(/\p{N}/u.test(item.label)||!/^[\p{Script=Arabic}\p{M} ]{2,100}$/u.test(item.label)||!/^[\p{L}\p{M} '\-]{2,100}$/u.test(item.sourceName)||normalize(item.label).length<2||normalize(item.sourceName).length<2)return false;
  const a=protectedExtraName(item.label),b=protectedExtraName(item.sourceName);
  if((a||b)&&a?.label!==b?.label)return false;
  return text===undefined||normalize(text).includes(normalize(item.sourceName));
}
export function mergeNewZikr(custom:CustomZikr[],proposals:NewZikr[]):{custom:CustomZikr[];updates:Delta[]}{
  if(proposals.length>8)throw Error('Too many new zikr items');
  const next=custom.map(c=>({...c,aliases:[...c.aliases]}));const updates:Delta[]=[];
  for(const z of proposals){
    if(!validNewZikr(z))throw Error('Invalid new zikr');
    const label=protectedExtraName(z.label)?.label||z.label.trim().replace(/ +/g,' '),source=z.sourceName.trim().replace(/ +/g,' ');
    const protectedItem=protectedExtraName(label);
    if(protectedItem&&next.filter(e=>protectedExtraName(e.label)?.label===protectedItem.label).length>1)throw Error('Ambiguous historical zikr records');
    const byLabel=resolveName(label,next),bySource=resolveName(source,next);
    if(byLabel&&bySource&&byLabel!==bySource)throw Error('Conflicting zikr alias');
    const known=byLabel||bySource;
    if(known){
      if(known.startsWith('surah_'))throw Error('Unknown zikr cannot be a Surah');
      const item=next.find(e=>e.id===known);
      if(item&&item.aliases.length<24&&!item.aliases.some(a=>normalize(a)===normalize(source))&&normalize(item.label)!==normalize(source))item.aliases.push(source);
      updates.push({id:known,count:z.count});continue;
    }
    // Reject explicit surah names and numbered/other non-zikr labels. Unknown
    // Surah spelling belongs to the fixed catalog, never a custom Azkar item.
    if(/^(?:surah|surat|sorah|sorat|sura|sora|سورہ|سورت|سورۃ)/iu.test(normalize(source))||/^(سورہ|سورت|سورۃ)/u.test(normalize(label)))throw Error('Unknown Surah');
    if(next.length>=MAX_CUSTOM_ZIKR)throw Error('Custom zikr limit reached');
    const id='custom_'+createHash('sha256').update(normalize(label)).digest('hex').slice(0,24);
    next.push({id,label,aliases:normalize(source)===normalize(label)?[]:[source]});updates.push({id,count:z.count});
  }
  return {custom:next,updates};
}
