// Everyday Pakistani speech around a report: Punjabi number words, "واری",
// greetings, who read it, and verb endings. These are rewritten into the plain
// forms the strict parser already understands. Nothing here guesses a count:
// each rule either keeps a stated number or makes the message ask / stay quiet.
import {normalizeSpokenNumbers} from './numbers.ts';
import {mentionsCatalog,type CustomZikr} from './catalog.ts';

const B='(?<![\\p{L}\\p{N}])',E='(?![\\p{L}\\p{N}])';
const scaleOrUnit='(?:سو|ہزار|لاکھ|لکھ|بار|واری|دفعہ|مرتبہ|sau|hazar|hazaar|lakh|lac|bar|baar|wari|vari|waari|dafa)';
// Punjabi numbers only where a count is plainly meant: right before a scale
// or a "times" word. "تن" (body), "اٹھ" (get up), "ست" stay untouched elsewhere.
const pbNumbers:[string,string][]=[['اک|ik|ikk','ایک'],['پنج|panj','پانچ'],['ست|satt','سات'],['اٹھ|atth|athh','آٹھ'],['تن|tinn|trai|ترے','تین'],['چھے|chhay','چھ'],['دس|dass','دس'],['نوں','نو']];
const rewrites:[RegExp,string][]=[
  ...pbNumbers.map(([w,to])=>[new RegExp(B+'(?:'+w+')(?=[ \\t]+'+scaleOrUnit+E+')','giu'),to] as [RegExp,string]),
  [new RegExp(B+'(?:پنجاہ|panjah)'+E,'giu'),'پچاس'],
  // "سوا لکھ" (Punjabi لکھ = لاکھ) only after a number or fraction word.
  [new RegExp('(?<=(?:\\d|ایک|اک|دو|تین|چار|پانچ|پنج|سوا|ڈیڑھ|ڈھائی|ساڑھے|پونے)[ \\t]+)لکھ'+E,'gu'),'لاکھ'],
  [new RegExp(B+'(?:واری|واریاں|waari|wari|vaari|vari)'+E,'giu'),'بار'],
  [new RegExp(B+'(?:دیڑھ|ڈیڈھ|ڈیرھ|دیڑہ|ڈیڑ)'+E,'gu'),'ڈیڑھ'],
  // "(500)" and "500/-" are the same number written twice or with a money tail.
  [/(\d)\s*\/-/gu,'$1'],
  // A cut-off last syllable after a count ("آیت الکرسی سات ب").
  [/(?<=(?:\d|ایک|دو|تین|چار|پانچ|چھ|سات|آٹھ|نو|دس|سو|ہزار|لاکھ)(?:[ \t]+(?:سو|ہزار|لاکھ))?)[ \t]+\p{L}$/gmu,''],
];
const greetingHead=/^(?:(?:السلام علیکم|السلام و علیکم|اسلام علیکم|السلام علیکم ورحمۃ اللہ(?: وبرکاتہ)?|assalam ?o ?alaikum|assalamualaikum|asalam o alaikum|aoa|salam)(?:\s+(?:باجی|آپی|بہن|بہنو|سب کو|سب|بھائی|جان|جی|ji|sab|baji|api))*[\s،,!۔]+)/iu;
const yesHead=/^(?:جی|ji|jee|ہاں|haan|han|اچھا|ok|okay)(?:\s+(?:باجی|آپی|baji|api))?[\s،,!۔]+/iu;
const thanksTail=/[\s،,!۔]*(?:جزاک اللہ(?: خیر| خیرا| خیراً)?|جزاکم اللہ(?: خیرا)?|شکریہ|jazakallah(?: khair)?|thanks|thank you)[\s!۔]*$/iu;
const bismillahHead=/^(?:(?:بسمہ?|بِسْمِ)\s*(?:اللہ|اللّٰہ|الله)(?:\s+ال?رحم[\u0670ا]*ن(?:\s+ال?رح[یي]م)?)?|bismill?ah?(?:\s*h?[iau][rl]?\s*r[ae]h?maa?n(?:\s*n?[iau][rl]?\s*rah?[ie]e?m)?)?)[\s،,!۔]+/iu;
// What is left when only «بسم اللہ» was cut from «بسم اللہ الرحمان الرحیم 111»:
// the phrase is the zikr being reported, so nothing is cut.
const bismillahRest=/^(?:(?:ال)?رحم[\u0670ا]*ن|h?[iau][rl]?\s*r[ae]h?maa?n)/iu;
const personHead=/^(?:میری|میرے|ہماری|ساڈی|meri|mere)\s+(?:امی|ابو|بیٹی|بیٹا|بہن|بھین|بھائی|ساس|نانی|دادی|خالہ|پھپھو|شوہر|میاں|بیوی|ammi|abbu|beti|beta|behan|bhai)(?:\s+جان)?\s+(?:نے|ne)\s+/iu;
const speakerHead=/^(?:میں|اسیں|main|mein)\s+(?:(?:نے|ne)\s+)?(?:(?:آج|اج|ابھی|aaj|aj|abhi)\s+)?(?=\S)/iu;
const todayHead=/^(?:اج|aj|صبح|شام|رات|دوپہر|subah|sham|raat)\s+(?=\S)/iu;
const addressHead=/^(?:باجی|آپی|بہن جی|بہنو|بھائی جان|خالہ جی|امی جی|baji|api|behan ji)[\s،,!۔]+/iu;
const verbTail=/\s+(?:پڑھیا|پڑھیاں|پڑھے نیں|پڑھ لیا|پڑھ لئی|پڑھ لیئی|پڑھ لی|پڑھ لئے|پڑھ لیے|کیتا|کیتی|کیتے|کر لیا|کر لی|کر لئی|کرلی|کرلیا|پوری کر لی|پوری کر لئی|پوری کر لیئی|پورا کر لیا|پورے کر لیے|مکمل کر لی|مکمل کر لیا|مکمل کر لئی|مکمل ہو گیا|مکمل ہوگیا|مکمل ہو گئی|parheya|parhya|parhia|parh lea|parh lia|parh liya|parh li|kr lea|kr lia|krlia|krliya|kar lia|kar liya|kar li|kr li|pura kr lia|mukammal kr li|پورا ہو گیا|پوری ہو گئی|پورا ہوگیا|ہو گیا|ہوگیا|ہو گئی|ہوگئی|ہو گئے|ho gaya|hogaya|ho gya)(?:\s+(?:الحمدللہ|الحمد للہ|alhamdulillah))?(?:\s+(?:اے|ہے|ہیں|نیں|نے|ne|hai|hain|ae|ji|جی))*\s*[۔.!]*$/iu;
const quranDone=/^(قرآن(?:\s+(?:پاک|مجید|شریف))?|quran(?:\s+(?:pak|sharif|majeed))?)\s+(?:(?:ایک|1)\s+(?:بار|دفعہ)\s+)?(?:ختم|khatam|mukammal|مکمل)(?:\s+(?:کیا|کر لیا|ہو گیا|ہوگیا|کیتا|kiya|kr lia|ho gaya))?(?:\s+(?:ہے|اے|hai))?\s*[۔.!]*$/iu;

export function colloquialClean(text:string,custom:CustomZikr[]=[]):string{
  let s=text.trim();
  for(let pass=0;pass<3;pass++){
    const before=s;
    s=s.replace(greetingHead,'').replace(yesHead,'').replace(thanksTail,'').replace(personHead,'').replace(addressHead,'').trim();
    const nb=s.replace(bismillahHead,'');
    if(nb!==s&&!bismillahRest.test(nb)&&mentionsCatalog(nb,custom))s=nb.trim();
    s=s.replace(speakerHead,'').replace(todayHead,'').replace(verbTail,'').trim();
    if(s===before)break;
  }
  for(const [re,to] of rewrites)s=s.replace(re,to);
  // "پانچ سو (500)": the bracket repeats the spoken number; keep one copy.
  s=s.replace(/\(\s*(\d[\d,،]*)\s*\)/gu,(m,n:string,off:number,all:string)=>{
    const outside=normalizeSpokenNumbers(all.slice(0,off)+all.slice(off+m.length));
    return new RegExp('(?<![\\d,])'+n.replace(/[,،]/gu,'')+'(?![\\d])','u').test(outside.replace(/[,،](?=\d{3})/gu,''))?' ':' '+n+' ';
  }).replace(/[ \t]+/gu,' ').trim();
  const q=quranDone.exec(s);
  if(q)s=q[1]+' 1';
  return s;
}

const numberCtx=(t:string)=>normalizeSpokenNumbers(t);
// Messages that look like a report but must never add counts.
export function colloquialVerdict(text:string,custom:CustomZikr[]=[]):'ignore'|'clarify'|null{
  const t=text.trim();
  const n=numberCtx(t);
  // With a count in the message, "not read / will read / asking" is mixed with
  // a possible report: ask the member instead of staying quiet.
  const quiet:'ignore'|'clarify'=/\d/u.test(numberCtx(t.replace(/سو(?=\s+(?:گیا|گئی|گئے|جا|رہ|رہی|رہا|گیا تھا))/gu,'')))?'clarify':'ignore';
  const named=mentionsCatalog(t,custom)||/(?:سور[ہۃةت]|surah|surat|درود|darood|durood|آیت|ayat|کلمہ|kalma|پارہ|para|قرآن|quran)/iu.test(t);
  // Did not read / will read / telling others to read / asking.
  if(/(?:نہیں|نئیں|nahi|nahin|nai)\s+(?:پڑھ|parh|padh|کی|کیا|کیتا|کیتی|ہو|ho)|(?:پڑھ\S*|parh\S*)\s+(?:نہیں|nahi|nahin)/iu.test(t))return quiet;
  if(/(?:پڑھوں گ|پڑھیں گ|پڑھ لوں گ|پڑھ لیں گ|پڑھ لے گ|پڑھنی ہے|پڑھنا ہے|پڑھنے ہیں|پڑھنی ہیں|پڑھنی چاہی|پڑھنا چاہی|پڑھنی چاہئ|پڑھنا چاہئ|parhun g|parhenge|parhni hai|parhna hai|پڑھا کریں|پڑھا کرو|پڑھا کرنا|پڑھتے رہیں|پڑھتی رہیں|parha karen|پڑھنے کی|پڑھ سکت|parh sakt)/iu.test(t))return quiet;
  if(/(?:ان شاء اللہ|انشاءاللہ|انشااللہ|inshallah|insha allah)\s+(?:کل|بعد|kal)/iu.test(t))return quiet;
  if(/(?:^|\s)(?:سب|آپ سب|سب لوگ|سب بہنیں|سب بھائی|تمام|سبھی|sab|aap sab)\s(?:.*\s)?(?:پڑھیں|پڑھ لیں|پڑھو|پڑھ لو|پڑھنا|parhen|parh lein|parho)(?:\s|$|[۔!])/iu.test(t))return 'ignore';
  if(/^(?:کیا|کون|کتنا|کتنی|کتنے|کب|کیوں|کیسے|kya|kon|kaun|kitna|kitni|kab|kaise)\s/iu.test(t)||/(?:کون کون|کتنا ہو|کتنی ہو|کتنے ہو|کتنی لمبی|کتنا لمبا|kitna ho|kon kon)/iu.test(t))return 'ignore';
  if(/(?:زیادہ پڑھیں|زیادہ سے زیادہ|کثرت سے پڑھ|یاد نہیں|فضیلت|ثواب|سنا ہے|بتائیں|بتاؤ|yaad nahi|fazilat|sawab)/iu.test(t))return quiet;
  if(!named)return null;
  // Units whose size the group has not fixed, vague amounts and totals.
  if(/(?:تسبیح|تسبیحات|tasbeeh|tasbih|tasbi)/iu.test(t)&&!/(?:فاطمہ|فاطمۃ|fatima)/iu.test(t))return 'clarify';
  if(/(?:ختم|khatam)/iu.test(t)&&!/(?:قرآن|quran)/iu.test(t))return 'clarify';
  if(/(?:ہزاروں|سینکڑوں|سیکڑوں|بہت سار|بہت زیادہ|بے شمار|hazaron|saikron|bohat sara)/iu.test(t))return 'clarify';
  if(/(?:ٹوٹل|total|اب تک|ab tak|کل ملا کر|مجموعی|ٹوٹل)/iu.test(t))return 'clarify';
  if(/(?:آدھا|آدھی|ادھا|ادھی|aadha|aadhi|adha|half)/iu.test(t))return 'clarify';
  if(/\d\s*[x×*]\s*\d/iu.test(n))return 'clarify';
  // Two different counts side by side ("دو تین بار", "چار پانچ سو"), except a
  // Surah/para number followed by its count.
  if(/(?<![\d,.])(\d+)[ \t]+(?!\1(?!\d))(\d+)(?![\d,.])/u.test(n.replace(/(?:سور[ہۃةت]|surah|surat|sura|پارہ|para|نمبر|number|no\.?|to|through|till|until|تا|تک|tak|tk|سے|se)[ \t]+\d+/giu,'X')))return 'clarify';
  // A count, then "no / sorry / I mean", then another count.
  if(/\d[^\d]{0,12}?(?:نہیں|سوری|sorry|غلط|غلطی|matlab|مطلب|یعنی|بلکہ)[\s،,]*(?:نہیں[\s،,]*)?\d/iu.test(n))return 'clarify';
  // More than one person's reading in one message.
  if(/(?:اور|aur|te|تے)\s+(?:میری|میرے|بیٹی|بیٹا|بہن|امی|ابو|بھائی|بچوں|بچے|beti|beta|ammi|abbu)\S*\s+(?:نے|ne)|(?:ہم دونوں|ہم سب|دونوں نے|سب نے مل کر|hum dono)/iu.test(t))return 'clarify';
  // Times of day / days spread: let the member write one total.
  if(/\d+\s*(?:بجے|baje|دن|din|ہفت|مہین)|روزانہ|ہر روز|daily|(?:صبح|شام|کل کا|آج کا|subah|sham).*\d.*(?:صبح|شام|کل کا|آج کا|subah|sham)/iu.test(n))return 'clarify';
  return null;
}
