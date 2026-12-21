import {entries,knownId,type Counts,type CustomZikr} from './catalog.ts';
import {oldContribution,type Contribution} from './edits.ts';
import {seal,unseal} from './auth.ts';

// Identity is keyed by stable WhatsApp account hashes, never by display name.
export type MemberIdentity={actor:string;aliases:string[];name?:string;lastFour?:string};
export type MemberEvent={
  actor:string;actor_aliases?:string[]|null;actor_label?:string|null;kind:string;
  contribution?:Contribution|null;changes?:Record<string,{before:number|null;after:number|null}>|null;
  revoked?:boolean;undone?:boolean;linked_report_id?:string|null;
};
export type MemberSummary={key:string;name:string;counts:Contribution;reports:number;present:boolean};
export type MemberReport={members:MemberSummary[];unattributed:Contribution;recorded:Contribution;unknownNames:number};
export type MemberReportOptions={roster:MemberIdentity[];key:Buffer};
const context=(group:string,actor:string)=>JSON.stringify(['dastak-member-name',group,actor]);
const privateContext=(group:string,message:string,actor:string)=>JSON.stringify(['dastak-private-member-report',group,message,actor]);

export function cleanName(s:unknown):string|undefined{
  if(typeof s!=='string')return undefined;
  const clean=s.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/[*_~`@]/gu,'').replace(/\s+/gu,' ').trim();
  if(/^\+?[\d ()-]{7,}$/u.test(clean))return undefined; // Never repeat a profile name that is just a phone number.
  return Array.from(clean).slice(0,80).join('')||undefined;
}
export function encryptMemberName(name:unknown,group:string,actor:string,key:Buffer):string|undefined{
  const clean=cleanName(name);
  return clean?seal(clean,key,context(group,actor)):undefined;
}
export function decryptMemberName(value:string|null|undefined,group:string,actor:string,key:Buffer):string|undefined{
  if(!value)return undefined;
  try{return cleanName(unseal<unknown>(value,key,context(group,actor)));}catch{return undefined;}
}
export function encryptReport(body:string,group:string,message:string,actor:string,key:Buffer){return seal(body,key,privateContext(group,message,actor));}
export function decryptReport(body:string,group:string,message:string,actor:string,key:Buffer){
  const result=unseal<unknown>(body,key,privateContext(group,message,actor));
  if(typeof result!=='string')throw Error('Invalid private report');
  return result;
}
class IdentitySet{
  parents=new Map<string,string>();
  root(id:string):string{
    if(!this.parents.has(id)){this.parents.set(id,id);return id;}
    let p=id;while(this.parents.get(p)!==p)p=this.parents.get(p)!;
    let x=id;while(this.parents.get(x)!==p){const next=this.parents.get(x)!;this.parents.set(x,p);x=next;}
    return p;
  }
  link(id:string,aliases:string[]){
    for(const alias of aliases)if(alias){
      const a=this.root(id),b=this.root(alias);if(a!==b)this.parents.set(a<b?b:a,a<b?a:b);
    }
    this.root(id);
  }
}
function addCount(target:Contribution,id:string,n:number){
  const next=(target[id]||0)+n;if(!Number.isSafeInteger(next))throw Error('Member report count overflow');target[id]=next;
}
export function buildMemberReport(events:MemberEvent[],roster:MemberIdentity[],totals:Counts,custom:CustomZikr[],group:string,key:Buffer,includeCurrentRoster:boolean):MemberReport{
  const identities=new IdentitySet();
  for(const row of events)identities.link(row.actor,row.actor_aliases||[]);
  for(const member of roster)identities.link(member.actor,member.aliases);
  const members=new Map<string,MemberSummary>(),names=new Map<string,string>(),current=new Map<string,MemberIdentity>();
  // Most recent authenticated push name wins for actors without a current
  // roster label. Never merge two people just because their names match.
  for(const row of events){
    const name=decryptMemberName(row.actor_label,group,row.actor,key);
    if(name)names.set(identities.root(row.actor),name);
  }
  for(const m of roster){
    const id=identities.root(m.actor),prior=current.get(id);
    current.set(id,{...m,name:cleanName(m.name)||prior?.name,lastFour:m.lastFour||prior?.lastFour});
  }
  const memberFor=(id:string)=>{
    let row=members.get(id);
    if(!row){
      const directory=current.get(id);
      const label=cleanName(directory?.name)||names.get(id);
      row={key:id,name:label||'ممبر '+(directory?.lastFour?'…'+directory.lastFour:'#'+id.slice(0,8)),counts:{},reports:0,present:!!directory};
      members.set(id,row);
    }
    return row;
  };
  if(includeCurrentRoster)for(const id of current.keys())memberFor(id);
  const recorded:Contribution={};
  for(const row of events){
    // The original reading alone owns the contribution. Edits replace it;
    // voice-confirm replies are linked to it. Admin set/seed/undo are not a reading.
    if(row.revoked||row.undone||row.linked_report_id||['seed','set','undo','reset_request','reset_confirm','edit','delete','members'].includes(row.kind))continue;
    const contribution=row.contribution??(row.kind==='add'?oldContribution(row.changes||null):{});
    const valid=Object.entries(contribution).filter(([id,n])=>knownId(id,custom)&&Number.isSafeInteger(n)&&n>0);
    if(!valid.length)continue;
    const member=memberFor(identities.root(row.actor));member.reports++;
    for(const [id,n] of valid){addCount(member.counts,id,n);addCount(recorded,id,n);}
  }
  // Seed values and absolute administrative corrections cannot fairly be
  // assigned to any reader. Reconcile them separately, even when negative.
  const unattributed:Contribution={};
  for(const id of [...entries.map(e=>e.id),...custom.map(c=>c.id)]){
    const total=totals[id]??0,diff=total-(recorded[id]||0);
    if(!Number.isSafeInteger(diff))throw Error('Invalid report total');
    if(diff)unattributed[id]=diff;
  }
  const items=[...members.values()];
  const duplicates=new Map<string,number>();
  for(const m of items)duplicates.set(m.name.toLocaleLowerCase(),(duplicates.get(m.name.toLocaleLowerCase())||0)+1);
  const unknownNames=items.filter(m=>!cleanName(current.get(m.key)?.name)&&!names.get(m.key)).length;
  for(const m of items)if((duplicates.get(m.name.toLocaleLowerCase())||0)>1)m.name+=' (#'+m.key.slice(0,8)+')';
  items.sort((a,b)=>Number(b.reports>0)-Number(a.reports>0)||a.name.localeCompare(b.name,'ur')||a.key.localeCompare(b.key));
  return {members:items,unattributed,recorded,unknownNames};
}
const number=(n:number)=>n.toLocaleString('en-IN');
function labels(custom:CustomZikr[]){
  return [
    ...entries.filter(e=>!e.id.startsWith('surah_')).map(e=>({id:e.id,label:e.prefix.trim().replace(/[=۔]+$/u,'').trim()})),
    ...custom.map(x=>({id:x.id,label:x.label})),
    ...entries.filter(e=>e.id.startsWith('surah_')).map(e=>({id:e.id,label:e.prefix.trim().replace(/[=۔]+$/u,'').replace(/^\d+\.\s*/u,'').trim()}))
  ];
}
const urduMonths=['جنوری','فروری','مارچ','اپریل','مئی','جون','جولائی','اگست','ستمبر','اکتوبر','نومبر','دسمبر'];
function fmtDate(date:Date){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Karachi',day:'numeric',month:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(date).map(p=>[p.type,p.value]));
  return parts.day+' '+urduMonths[Number(parts.month)-1]+' '+parts.year+' ('+parts.hour+':'+parts.minute+' '+String(parts.dayPeriod).toUpperCase()+')';
}
// Split on lines; every page identifies its week and part number. WhatsApp
// clients can show long reports in independent messages without truncation.
export function paginateReport(header:string,lines:string[],limit=3500):string[]{
  const max=Math.max(300,limit-header.length-40);
  const pages:string[]=[];let current='';
  for(const line of lines){
    // Labels have bounded length; split oversized lines defensively.
    const parts=line.length>max?Array.from({length:Math.ceil(line.length/max)},(_,i)=>line.slice(i*max,(i+1)*max)):[line];
    for(const part of parts){
      if(current.length+part.length+1>max){pages.push(current.trimEnd());current='';}
      current+=part+'\n';
    }
  }
  if(current.trim()||!pages.length)pages.push(current.trimEnd());
  return pages.map((body,i)=>header+(pages.length>1?' — حصہ '+(i+1)+'/'+pages.length:'')+'\n\n'+body);
}
// Display-only cleanup of catalog labels (the catalog keeps its exact list format).
const shortLabel=(label:string)=>label.replace(/(\p{L})\d+/gu,'$1').replace(/\s+/gu,' ').trim();
type Line={label:string;n:number;surah:boolean};
// Consecutive Surahs read the same number of times collapse into one range
// line, so "Fatiha to Naas" is one line instead of 114.
function itemLines(counts:Contribution,catalog:{id:string;label:string}[],signed=false):string[]{
  const rows:Line[]=[];
  for(const item of catalog){const n=counts[item.id];if(n)rows.push({label:shortLabel(item.label),n,surah:item.id.startsWith('surah_')});}
  const surahIndex=(label:string)=>catalog.findIndex(c=>shortLabel(c.label)===label);
  const fmt=(n:number)=>(signed&&n>0?'+':'')+number(n);
  const out:string[]=[];
  for(let i=0;i<rows.length;){
    const r=rows[i];
    if(!r.surah){out.push('▫️ '+r.label+': '+fmt(r.n));i++;continue;}
    let j=i;
    while(j+1<rows.length&&rows[j+1].surah&&rows[j+1].n===r.n&&surahIndex(rows[j+1].label)===surahIndex(rows[j].label)+1)j++;
    const run=j-i+1;
    if(run>=3){
      const what=run===114?'تمام 114 سورتیں':run+' سورتیں';
      out.push('📖 '+r.label+' تا '+rows[j].label.replace(/^سورۃ\s*/u,'')+' ('+what+'): '+fmt(r.n)+' بار');
    }else for(let k=i;k<=j;k++)out.push('📖 '+rows[k].label+': '+fmt(rows[k].n)+' بار');
    i=j+1;
  }
  return out;
}
// The same item lines as the report, for one member's own list.
export function contributionLines(counts:Contribution,custom:CustomZikr[]):string[]{return itemLines(counts,labels(custom));}
export function renderMemberReport(report:MemberReport,custom:CustomZikr[],period:number,start:Date,end:Date,archived=false):string[]{
  const catalog=labels(custom),active=report.members.filter(m=>m.reports>0),inactive=report.members.filter(m=>!m.reports);
  const totalReports=active.reduce((n,m)=>n+m.reports,0);
  const lines=['🗓️ '+fmtDate(start)+' تا '+fmtDate(end),
    active.length?'👥 '+number(active.length)+' ممبرز نے '+number(totalReports)+' رپورٹس بھیجیں':'👥 اس ہفتے ابھی تک کسی ممبر کی رپورٹ درج نہیں ہوئی',''];
  for(const m of active){
    lines.push('━━━━━━━━━━','*'+m.name+'*'+(!m.present?' _(گروپ چھوڑ چکے)_':'')+' — '+number(m.reports)+(m.reports===1?' رپورٹ':' رپورٹس'));
    lines.push(...itemLines(m.counts,catalog));
    lines.push('');
  }
  if(inactive.length){
    lines.push('━━━━━━━━━━','⏳ *اس ہفتے رپورٹ نہیں آئی ('+number(inactive.length)+'):*',inactive.map(m=>m.name).join('، '),'');
  }
  if(Object.keys(report.unattributed).length){
    lines.push('━━━━━━━━━━','⚙️ *ایڈمن تبدیلیاں* _(کسی ممبر کے نام نہیں)_');
    lines.push(...itemLines(report.unattributed,catalog,true));
    lines.push('');
  }
  if(report.unknownNames)lines.push('_جن ممبرز کا نام معلوم نہیں، انہیں نمبر کے آخری ہندسوں سے دکھایا گیا ہے۔_');
  lines.push('_یہ صرف گروپ میں درج رپورٹس کا حساب ہے۔_');
  return paginateReport('📿 *دستک — '+(archived?'گزشتہ':'موجودہ')+' ہفتہ '+period+' کی ممبر رپورٹ*',lines);
}
