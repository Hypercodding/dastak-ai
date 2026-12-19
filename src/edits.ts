import {resolveName,digits,knownId,applyDeltas,type Counts,type Delta,type CustomZikr} from './catalog.ts';
export type Contribution=Record<string,number>;
export function deltasToContribution(updates:Delta[]):Contribution{
  const result:Contribution={};for(const u of updates)result[u.id]=(result[u.id]||0)+u.count;return result;
}
export function oldContribution(changes:Record<string,{before:number|null;after:number|null}>|null):Contribution{
  const previous:Contribution={};for(const [id,v] of Object.entries(changes||{})){
    const delta=(v.after??0)-(v.before??0);if(delta>0)previous[id]=delta;
  }return previous;
}
// Replace just this reader's contribution, never replace the group total.
export function replaceContribution(counts:Counts,previous:Contribution,updates:Delta[],custom:CustomZikr[]=[]):Counts{
  const base={...counts};
  for(const [id,count] of Object.entries(previous)){
    if(!knownId(id,custom)||!Number.isSafeInteger(count)||count<=0||(base[id]??0)<count)throw Error('Edit conflicts with current totals');
    base[id]=(base[id]??0)-count;
  }
  return applyDeltas(base,updates,custom);
}
export function cancelItem(text:string,custom:CustomZikr[]=[]){
  const line=digits(text.normalize('NFKC')).trim();
  const m=/^(.+?)[\s=۔:]+0\s*$/u.exec(line)||/^0\s+(.+)$/u.exec(line);
  return m?resolveName(m[1],custom):undefined;
}
