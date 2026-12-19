import {entries,normalize,type CustomZikr} from './catalog.ts';
const prefix=/^(?:surah|surat|sorah|sorat|sura|sora|سورہ|سورت|سورۃ)/u;
function distance(a:string,b:string){
  let prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const current=[i];
    for(let j=1;j<=b.length;j++)current[j]=Math.min(prev[j]+1,current[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
    prev=current;
  }
  return prev[b.length];
}
// These are advisory candidates for the semantic model, never auto-matches.
export function nameHints(name:string,custom:CustomZikr[]=[]){
  const input=normalize(name),isSurah=prefix.test(input);
  const target=input.replace(prefix,'');
  if(target.length<3||target.length>80)return [];
  const rows=[...entries.map(e=>({id:e.id,label:e.prefix,aliases:e.aliases})),...custom.map(e=>({id:e.id,label:e.label,aliases:[e.label,...e.aliases]}))];
  return rows.filter(r=>!isSurah||r.id.startsWith('surah_')).flatMap(r=>{
    let best=Infinity,alias='';
    for(const candidate of r.aliases){
      const n=normalize(candidate).replace(prefix,'');
      if(!n||(/[a-z]/u.test(target)!==/[a-z]/u.test(n)))continue;
      const max=Math.max(n.length,target.length);
      const score=distance(n,target)/max;
      if(score<best){best=score;alias=candidate;}
    }
    return best<=0.4?[{id:r.id,label:r.label,alias,score:best}]:[];
  }).sort((a,b)=>a.score-b.score||a.id.localeCompare(b.id)).slice(0,5).map(({id,label,alias})=>({id,label,alias}));
}
