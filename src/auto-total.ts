// Scheduled group totals. Pakistan has no daylight saving, so PKT is always UTC+5.
const PKT_MS=5*60*60_000;
export type AutoSpec={kind:'daily';times:number[]}|{kind:'every';hours:number};

// "21:00", "9pm", "9:30 pm", "9am,9pm" → daily times; "6h", "6 گھنٹے" → every N hours.
export function parseAutoSpec(raw:string):AutoSpec|null{
  const s=raw.trim().toLowerCase().replace(/[۰-۹]/gu,d=>String(d.charCodeAt(0)-0x6f0)).replace(/[٠-٩]/gu,d=>String(d.charCodeAt(0)-0x660));
  const every=/^(?:every\s*|ہر\s*)?(\d{1,2})\s*(?:h|hr|hrs|hour|hours|گھنٹے|گھنٹہ|گھنٹوں)(?:\s*بعد)?$/u.exec(s);
  if(every){const hours=Number(every[1]);return hours>=1&&hours<=24?{kind:'every',hours}:null;}
  const times:number[]=[];
  for(const part of s.split(/\s*(?:,|،|\band\b|اور)\s*/u).filter(Boolean)){
    const t=/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/u.exec(part);if(!t)return null;
    let h=Number(t[1]);const m=Number(t[2]??0);
    if(m>59)return null;
    if(t[3]){if(h<1||h>12)return null;h=h%12+(t[3]==='pm'?12:0);}else if(h>23)return null;
    times.push(h*60+m);
  }
  if(!times.length||times.length>6)return null;
  return {kind:'daily',times:[...new Set(times)].sort((a,b)=>a-b)};
}
const clock=(min:number)=>{const h=Math.floor(min/60),m=min%60,h12=h%12||12;return h12+(m?':'+String(m).padStart(2,'0'):'')+(h<12?' am':' pm');};
export function describeAutoSpec(spec:AutoSpec):string{
  return spec.kind==='every'?'ہر '+spec.hours+' گھنٹے بعد':'روزانہ '+spec.times.map(clock).join('، ')+' (پاکستانی وقت)';
}
// The latest scheduled moment at or before now.
export function lastSlot(spec:AutoSpec,since:Date,now:Date):Date|null{
  if(spec.kind==='every'){
    const step=spec.hours*60*60_000,n=Math.floor((now.getTime()-since.getTime())/step);
    return n>=1?new Date(since.getTime()+n*step):null;
  }
  const local=now.getTime()+PKT_MS,day=Math.floor(local/86_400_000)*86_400_000,minute=Math.floor((local-day)/60_000);
  const today=spec.times.filter(t=>t<=minute);
  const slot=today.length?day+today[today.length-1]*60_000:day-86_400_000+spec.times[spec.times.length-1]*60_000;
  return new Date(slot-PKT_MS);
}
// Due when a scheduled moment passed after the last send, and not too long ago
// (a worker that was down for hours does not send an old total on waking).
export function autoDue(spec:AutoSpec,anchor:Date,last:Date|null,now:Date):boolean{
  const slot=lastSlot(spec,anchor,now);
  if(!slot)return false;
  if(last&&last.getTime()>=slot.getTime())return false;
  if(slot.getTime()<anchor.getTime())return false;
  return now.getTime()-slot.getTime()<2*60*60_000;
}
