import {digits} from './catalog.ts';
// Quantity conversion is deliberately conservative. Unknown word forms require
// independent matching and a reliably recognized count, not an assumed 1.
const terms:Record<string,number>={};
const rows=[
'ایک|ek|aik|one|once|ون','دو|do|two|twice|ٹو','تین|teen|three|thrice|تھری','چار|char|chaar|four|فور',
'پانچ|panch|paanch|five|فائیو|فائیو|فائو','چھ|che|chhe|six|سکس','سات|sat|saat|seven|سیون','آٹھ|aath|eight|ایٹ',
'نو|nau|nine|نائن','دس|das|dus|ten|ٹین','گیارہ|گيارہ|gyarah|gyara|giyarah|giaara|eleven',
'بارہ|barah|bara|twelve','تیرہ|terah|tera|thirteen','چودہ|chaudah|fourteen',
'پندرہ|pandrah|fifteen','سولہ|solah|sixteen','سترہ|satrah|seventeen',
'اٹھارہ|atharah|eighteen','انیس|unnees|unees|nineteen','بیس|bees|twenty|ٹوئنٹی'
];
rows.forEach((r,i)=>r.split('|').forEach(t=>terms[t]=i+1));
Object.assign(terms,{'تیس':30,tees:30,thirty:30,'تھرٹی':30,'چالیس':40,chalees:40,chalis:40,forty:40,'فورٹی':40,'پچاس':50,pachas:50,pachaas:50,fifty:50,'ففٹی':50,'ساٹھ':60,sixty:60,'ستر':70,sattar:70,seventy:70,'اسی':80,assi:80,eighty:80,'نوے':90,naway:90,nabbe:90,nawway:90,ninety:90,'سو':100,sau:100,hundred:100,'ہنڈرڈ':100,'ہنڈریڈ':100,'ہزار':1000,hazaar:1000,hazar:1000,thousand:1000,'تھاؤزنڈ':1000,'تھاوزنڈ':1000,'تھاؤسنڈ':1000});
// Common Urdu counts beyond 20; English compounds are handled separately.
const urdu=['اکیس','بائیس','تئیس','چوبیس','پچیس','چھبیس','ستائیس','اٹھائیس','انتیس','تیس','اکتیس','بتیس','تینتیس','چونتیس','پینتیس','چھتیس','سینتیس','اڑتیس','انتالیس','چالیس','اکتالیس','بیالیس','تینتالیس','چوالیس','پینتالیس','چھیالیس','سینتالیس','اڑتالیس','انچاس','پچاس','اکیاون','باون','ترپن','چوّن','پچپن','چھپن','ستاون','اٹھاون','انسٹھ','ساٹھ','اکسٹھ','باسٹھ','تریسٹھ','چونسٹھ','پینسٹھ','چھیاسٹھ','سڑسٹھ','اڑسٹھ','انہتر','ستر','اکہتر','بہتر','تہتر','چوہتر','پچھتر','چھہتر','ستتر','اٹھہتر','اناسی','اسی','اکیاسی','بیاسی','تراسی','چوراسی','پچاسی','چھیاسی','ستاسی','اٹھاسی','نواسی','نوے','اکیانوے','بانوے','ترانوے','چورانوے','پچانوے','چھیانوے','ستانوے','اٹھانوے','ننانوے'];
urdu.forEach((w,i)=>terms[w.replace(/[\u064b-\u065f]/gu,'')]=i+21);
// Roman Urdu 21-99, the common Pakistani spellings. Words that are also
// everyday Roman Urdu (saath/sath = "with", bais = "reason") are left out on
// purpose: a wrong number is worse than asking.
const roman:Record<number,string>={
  21:'ikkees|ikkis|ekkees',22:'baees|bayees|baais',23:'teyees|tayees|teis',24:'chobees|chaubees|chobis|chaubis',25:'pachees|pachis|pachchees',
  26:'chabbees|chhabbees|chabbis|chhabbis',27:'sattais|satais|sattaees',28:'athais|athaees|atthaees',29:'untees|unatees',31:'iktees|ikattees|ikattis',
  32:'battees|battis',33:'taintees|tetees|tentees|taintis|tetis',34:'chautees|chontees|chautis|chontis',35:'paintees|paintis|pentees',36:'chhattees|chattees|chhattis|chattis',
  37:'saintees|sentees|saintis',38:'artees|adtees|artis|adtis',39:'untalees|untalis',41:'iktalees|iktalis',42:'byalees|bayalees|byalis',43:'taintalees|tentalees',
  44:'chawalees|chawalis|chuwalees',45:'paintalees|paintalis',46:'chhiyalees|chiyalees',47:'saintalees|sentalees',48:'artalees|adtalees',49:'unchaas|unchas|unanchas',
  51:'ikyawan|ikkyawan',52:'bawan|baawan',53:'tirpan|tarpan',54:'chawwan|chauwan',55:'pachpan',56:'chhappan|chappan',57:'sattawan|sattawan',58:'athawan|athawan',59:'unsath|unsaath',
  61:'iksath|iksaath',62:'basath|baasath',63:'tresath|tiresath',64:'chaunsath|chonsath',65:'painsath|pensath',66:'chhiyasath|chiyasath',67:'sarsath|sadsath',68:'arsath|adsath',69:'unhattar',
  71:'ikhattar|ikahattar',72:'bahattar',73:'tihattar|tehattar',74:'chauhattar|chohattar',75:'pachattar|pachhattar',76:'chhihattar|chihattar',77:'sathattar|satattar',78:'athattar',79:'unasi|unaasi',
  81:'ikyasi|ikyaasi',82:'byasi|byaasi',83:'tirasi|tiraasi',84:'chaurasi|chorasi',85:'pachasi|pachaasi',86:'chhiyasi|chiyasi',87:'sattasi',88:'athasi|athaasi',89:'nawasi|navasi',
  91:'ikyanway|ikyanve',92:'banway|baanve',93:'tiranway|tiranve',94:'chauranway|chauranve',95:'pachanway|pachanve',96:'chhiyanway|chiyanve',97:'sattanway|sattanve',98:'athanway|athanve',99:'ninnanway|ninanway|ninnanve|ninanve'
};
for(const [n,words] of Object.entries(roman))for(const w of words.split('|'))terms[w]??=Number(n);
Object.assign(terms,{'سینکڑا':100,'لاکھ':100000,lakh:100000,lac:100000,'کروڑ':10000000,crore:10000000});
const aliases=Object.keys(terms).sort((a,b)=>b.length-a.length).join('|');
const token=new RegExp('(?<![\\p{L}\\p{N}])(?:'+aliases+')(?![\\p{L}\\p{N}])','giu');
const scales:Record<string,number>={'سو':100,sau:100,hundred:100,'ہنڈرڈ':100,'ہنڈریڈ':100,'ہزار':1000,hazaar:1000,hazar:1000,thousand:1000,'تھاؤزنڈ':1000,'تھاوزنڈ':1000,'تھاؤسنڈ':1000,k:1000,'لاکھ':100000,lakh:100000,lac:100000,'کروڑ':10000000,crore:10000000};
const scaleWords=Object.keys(scales).filter(k=>k!=='k').sort((a,b)=>b.length-a.length).join('|');
const numberWords='(?:'+aliases+'|[0-9]+)';
const scaled=new RegExp('(?<![\\p{L}\\p{N}])(?:'+numberWords+'[ \\t]+(?:'+scaleWords+'))(?:[ \\t]+'+numberWords+'[ \\t]+(?:'+scaleWords+'))*(?:[ \\t]+'+numberWords+')?(?![\\p{L}\\p{N}])','giu');
const englishCompound=/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b/gi;
// 1.5k, 2.5 lakh, 1.5 hazar, ۱٫۵ ہزار: an explicit decimal with a scale word.
// Whole numbers with a scale (2 lakh, 1 لاکھ 25 ہزار) are left to `scaled`,
// which keeps compound numbers together.
const shorthand=new RegExp('(?<![\\p{L}\\p{N}.,])(?:([0-9]+[.٫][0-9]+)[ \\t]*(k|'+scaleWords+')|([0-9]+)[ \\t]*(k))(?![\\p{L}\\p{N}])','giu');
// Urdu fractions in front of a scale: سوا لاکھ = 125,000, ڈیڑھ ہزار = 1,500,
// ڈھائی سو = 250, ساڑھے تین سو = 350, پونے دو سو = 175, سوا دو سو = 225.
const fractionWords:Record<string,'sawa'|'dedh'|'dhai'|'sarhe'|'paune'>={
  'سوا':'sawa',sawa:'sawa',sava:'sawa',
  'ڈیڑھ':'dedh','ڈیڑہ':'dedh','ڈیڑه':'dedh',derh:'dedh',dedh:'dedh',dairh:'dedh',deddh:'dedh',
  'ڈھائی':'dhai','ڈہائی':'dhai','ڈھائ':'dhai','اڑھائی':'dhai',dhai:'dhai',dhaai:'dhai',adhai:'dhai',arhai:'dhai',
  'ساڑھے':'sarhe','ساڑہے':'sarhe','ساڑے':'sarhe',sarhe:'sarhe',sarhay:'sarhe',saarhe:'sarhe',sade:'sarhe',saade:'sarhe',sadhe:'sarhe',
  'پونے':'paune',paune:'paune',pone:'paune',pauney:'paune'
};
const fractionRe=new RegExp('(?<![\\p{L}\\p{N}])('+Object.keys(fractionWords).sort((a,b)=>b.length-a.length).join('|')+')(?:[ \\t]+('+numberWords+'))?[ \\t]+('+scaleWords+')(?![\\p{L}\\p{N}])','giu');
// Speech-to-text often joins Urdu number words to the next word.
const unitWords='بار|مرتبہ|دفعہ';
const smallUrdu='ایک|دو|تین|چار|پانچ|چھ|سات|آٹھ|نو|دس|گیارہ|بارہ|سو|ہزار';
const joinedUnit=new RegExp('(?<![\\p{L}\\p{N}])('+smallUrdu+'|[0-9]+)('+unitWords+')(?![\\p{L}\\p{N}])','gu');
const joinedHundred=/(?<![\p{L}\p{N}])(ایک|دو|تین|چار|پانچ|چھ|سات|آٹھ|نو)(سو|ہزار)(?![\p{L}\p{N}])/gu;
// "سورہ تین" / "Surah Teen" is Surah At-Tin (#95), never the number 3.
const surahTeen=/(?<![\p{L}\p{N}])(surah|surat|sorah|sorat|sura|sora|سورہ|سورت|سورۃ|سورة|سوره)[ \t]+(?:تین|teen)(?![\p{L}\p{N}])/giu;
function termValue(word:string){const n=terms[word.toLowerCase()];return n!==undefined?n:/^[0-9]+$/u.test(word)?Number(word):NaN;}
export function normalizeSpokenNumbers(text:string){
  let clean=digits(text.normalize('NFKC').replace(/[\u064b-\u065f\u0670\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu,''));
  clean=clean.replace(surahTeen,'$1 التین');
  clean=clean.replace(/(?<![\p{L}])(?:ٹائمز|ٹائم)(?![\p{L}])/gu,'times');
  // Speech-to-text often writes spoken "two times" as "to times".
  clean=clean.replace(/(?<![\p{L}])(?:to|too|tu)(?=\s+(?:times?|bar|baar|martaba|dafa|dafaa)(?![\p{L}]))/giu,'2');
  clean=clean.replace(joinedHundred,'$1 $2').replace(joinedUnit,'$1 $2');
  clean=clean.replace(fractionRe,(whole,word:string,n:string|undefined,scaleWord:string)=>{
    const kind=fractionWords[word.toLowerCase()]||fractionWords[word];
    const scale=scales[scaleWord.toLowerCase()]??scales[scaleWord];
    const base=n===undefined?NaN:termValue(n);
    let value:number;
    if(kind==='sawa')value=(n===undefined?1:base)+0.25;
    else if(kind==='dedh'){if(n!==undefined)return whole;value=1.5;}
    else if(kind==='dhai'){if(n!==undefined)return whole;value=2.5;}
    else if(kind==='sarhe'){if(n===undefined)return whole;value=base+0.5;}
    else {if(n===undefined)return whole;value=base-0.25;}
    const total=value*scale;
    return Number.isFinite(total)&&Number.isSafeInteger(total)&&total>0?String(total):whole;
  });
  // British/Pakistani English "two hundred and fifty" is a single
  // quantity, not two independent reading reports.
  clean=clean.replace(/\b(hundred|thousand)\s+and\s+(?=(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b)/giu,'$1 ');
  clean=clean.replace(englishCompound,(_,a,b)=>String(terms[a.toLowerCase()]+terms[b.toLowerCase()]));
  // Explicit decimal or digit shorthand: 1.5k = 1500, 2 lakh = 200000, 1.5 hazar = 1500.
  clean=clean.replace(shorthand,(whole,d:string|undefined,du:string|undefined,i:string|undefined,iu:string|undefined)=>{
    const n=(d??i)!,unit=(du??iu)!;
    const multiplier=scales[unit.toLowerCase()]??scales[unit];
    const value=Number(n.replace('٫','.'))*multiplier;
    return Number.isSafeInteger(value)&&value>0?String(value):whole;
  });
  clean=clean.replace(scaled,phrase=>{
    const parts=phrase.toLowerCase().split(/[ \t]+/);let total=0,lastScale=Infinity;
    for(let i=0;i<parts.length;){
      const n=terms[parts[i]]??Number(parts[i]);i++;
      if(!Number.isSafeInteger(n)||n<0)return phrase;
      if(i===parts.length)return n<lastScale?String(total+n):phrase;
      const scale=scales[parts[i++]];
      if(!scale||scale>=lastScale||n>=scale)return phrase;
      total+=n*scale;lastScale=scale;
    }
    return Number.isSafeInteger(total)?String(total):phrase;
  });
  return clean.replace(token,x=>String(terms[x.toLowerCase()]));
}
// Words that change a number but were not understood must stop an AI from
// being pinned to the partial number next to them.
export const quantityModifier=new RegExp('(?<![\\p{L}\\p{N}])(?:'+Object.keys(fractionWords).join('|')+'|ادھا|آدھا|adha|aadha|half)(?![\\p{L}\\p{N}])','iu');
