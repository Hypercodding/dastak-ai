import {digits} from './catalog.ts';
// Quantity conversion is deliberately conservative. Unknown word forms require
// independent matching and a reliably recognized count, not an assumed 1.
const terms:Record<string,number>={};
const rows=[
'ایک|ek|aik|one|once','دو|do|two|twice','تین|teen|three|thrice','چار|char|chaar|four',
'پانچ|panch|paanch|five','چھ|che|chhe|six','سات|sat|saat|seven','آٹھ|aath|eight',
'نو|nau|nine','دس|das|dus|ten','گیارہ|گيارہ|gyarah|gyara|giyarah|giaara|eleven',
'بارہ|barah|bara|twelve','تیرہ|terah|tera|thirteen','چودہ|chaudah|fourteen',
'پندرہ|pandrah|fifteen','سولہ|solah|sixteen','سترہ|satrah|seventeen',
'اٹھارہ|atharah|eighteen','انیس|unnees|unees|nineteen','بیس|bees|twenty'
];
rows.forEach((r,i)=>r.split('|').forEach(t=>terms[t]=i+1));
Object.assign(terms,{'تیس':30,tees:30,thirty:30,'چالیس':40,chalees:40,forty:40,'پچاس':50,pachas:50,fifty:50,'ساٹھ':60,sixty:60,'ستر':70,sattar:70,seventy:70,'اسی':80,assi:80,eighty:80,'نوے':90,naway:90,ninety:90,'سو':100,sau:100,hundred:100,'ہزار':1000,hazaar:1000,hazar:1000,thousand:1000});
// Common Urdu counts beyond 20; English compounds are handled separately.
const urdu=['اکیس','بائیس','تئیس','چوبیس','پچیس','چھبیس','ستائیس','اٹھائیس','انتیس','تیس','اکتیس','بتیس','تینتیس','چونتیس','پینتیس','چھتیس','سینتیس','اڑتیس','انتالیس','چالیس','اکتالیس','بیالیس','تینتالیس','چوالیس','پینتالیس','چھیالیس','سینتالیس','اڑتالیس','انچاس','پچاس','اکیاون','باون','ترپن','چوّن','پچپن','چھپن','ستاون','اٹھاون','انسٹھ','ساٹھ','اکسٹھ','باسٹھ','تریسٹھ','چونسٹھ','پینسٹھ','چھیاسٹھ','سڑسٹھ','اڑسٹھ','انہتر','ستر','اکہتر','بہتر','تہتر','چوہتر','پچھتر','چھہتر','ستتر','اٹھہتر','اناسی','اسی','اکیاسی','بیاسی','تراسی','چوراسی','پچاسی','چھیاسی','ستاسی','اٹھاسی','نواسی','نوے','اکیانوے','بانوے','ترانوے','چورانوے','پچانوے','چھیانوے','ستانوے','اٹھانوے','ننانوے'];
urdu.forEach((w,i)=>terms[w.replace(/[\u064b-\u065f]/gu,'')]=i+21);
Object.assign(terms,{'سینکڑا':100,'لاکھ':100000,lakh:100000,lac:100000,'کروڑ':10000000,crore:10000000});
const aliases=Object.keys(terms).sort((a,b)=>b.length-a.length).join('|');
const token=new RegExp('(?<![\\p{L}\\p{N}])(?:'+aliases+')(?![\\p{L}\\p{N}])','giu');
const scales:Record<string,number>={'سو':100,sau:100,hundred:100,'ہزار':1000,hazaar:1000,hazar:1000,thousand:1000,'لاکھ':100000,lakh:100000,lac:100000,'کروڑ':10000000,crore:10000000};
const scaleWords=Object.keys(scales).join('|');
const numberWords='(?:'+aliases+'|[0-9]+)';
const scaled=new RegExp('(?<![\\p{L}\\p{N}])(?:'+numberWords+'[ \\t]+(?:'+scaleWords+'))(?:[ \\t]+'+numberWords+'[ \\t]+(?:'+scaleWords+'))*(?:[ \\t]+'+numberWords+')?(?![\\p{L}\\p{N}])','giu');
const englishCompound=/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b/gi;
const shorthand=/(?<![\p{L}\p{N}.,])([0-9]+(?:[.][0-9]+)?)\s*(k|lakh|lac|crore)(?![\p{L}\p{N}])/giu;
export function normalizeSpokenNumbers(text:string){
  let clean=digits(text.normalize('NFKC').replace(/[\u064b-\u065f\u0670\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu,''));
  clean=clean.replace(/(?:ڈھائی|dhai|dhaai)[ \t]+(?:سو|sau|hundred)/giu,'250').replace(/(?:ڈیڑھ|derh|dedh)[ \t]+(?:سو|sau|hundred)/giu,'150');
  // British/Pakistani English "two hundred and fifty" is a single
  // quantity, not two independent reading reports.
  clean=clean.replace(/\b(hundred|thousand)\s+and\s+(?=(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b)/giu,'$1 ');
  clean=clean.replace(englishCompound,(_,a,b)=>String(terms[a.toLowerCase()]+terms[b.toLowerCase()]));
  // Explicit shorthand only: 1.5k = 1500, 2 lakh = 200000.
  clean=clean.replace(shorthand,(whole,n,unit)=>{
    const multiplier=unit.toLowerCase()==='k'?1000:scales[unit.toLowerCase()];
    const value=Number(n)*multiplier;
    return Number.isSafeInteger(value)?String(value):whole;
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
