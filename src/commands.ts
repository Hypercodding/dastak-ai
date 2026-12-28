import {render,zeroCounts,parseSeed,resolveName,byId,digits,parseIntegerCount,MAX_COUNT,knownId,type CustomZikr} from './catalog.ts';
import {weeklyLabelError} from './list-confirm.ts';
import {parseAutoSpec} from './auto-total.ts';
import type {Action} from './db.ts';
export const help=`دستک اسسٹنٹ
/total — موجودہ مکمل ریکارڈ
/last — پچھلی نشست کا ریکارڈ
/add درود پاک 100 — تعداد کا واضح اندراج
/help — کمانڈز

صرف ایڈمن:
/template — ابتدائی خالی ٹیمپلیٹ
/seed (مکمل فہرست ساتھ یا بطور reply)
/seed zero — خالی ابتدائی ریکارڈ
/set درود پاک=500 — موجودہ تعداد درست کریں
/check — اصل رپورٹ پر reply دے کر اندراج دیکھیں
/zikr یا سلام — اس ہفتے کا ذکر مقرر کریں («ذکر 3200» اسی میں جائے گا)
/zikr — اس ہفتے کا ذکر دیکھیں
/timer 9pm — کل تعداد روزانہ اس وقت خود بھیجیں (یا /timer 6h، /timer 9am,9pm)
/timer off — خودکار کل تعداد بند
/remove یا محیی — ممبران کی بنائی ہوئی کوئی لائن فہرست سے ہٹائیں (کئی نام: ہر نام نئی لائن یا کوما سے)
/replies on یا off — ہر اندراج پر جواب آن/بند
/members — موجودہ ہفتے کی ممبر وار رپورٹ (نجی چیٹ)
/members last — گزشتہ نشست کی ممبر وار رپورٹ (نجی چیٹ)
/undo — اصل اندراج کے پیغام پر reply
/reset — نشست کے بعد نیا ہفتہ؛ تصدیق لازمی`;
export type Command=Action|{type:'extract';text:string;explicit:boolean};
const message=(text:string):Action=>({type:'reply',text});
export function command(text:string,quotedText?:string,quotedId?:string,custom:CustomZikr[]=[]):Command{
  const raw=text.trim();
  if(!raw.startsWith('/'))return {type:'extract',text:raw,explicit:false};
  const m=/^\/\s*(\w+)(?:\s+([\s\S]*))?$/u.exec(raw);
  if(!m)return message('کمانڈ درست نہیں۔ /help');
  const verb=m[1].toLowerCase(),arg=m[2]?.trim()||'';
  switch(verb){
    case 'help':return message(help);
    case 'template':return {type:'template'};
    case 'total':return {type:'total'};
    case 'last':return {type:'last'};
    case 'members':
    case 'segregation':return !arg||arg.toLowerCase()==='current'?{type:'members',period:'current'}:arg.toLowerCase()==='last'?{type:'members',period:'last'}:message('مثال: /members یا /members last');
    case 'add':return arg?{type:'extract',text:arg,explicit:true}:message('مثال: /add درود پاک 100');
    case 'seed':try{return {type:'seed',counts:arg.toLowerCase()==='zero'?zeroCounts(custom):parseSeed(arg||quotedText||'')};}catch(e){return message('فہرست درست نہیں: '+(e as Error).message);}
    case 'set':{
      const x=/^(.+?)\s*=\s*([\d,،٬]+)$/u.exec(digits(arg));
      if(!x)return message('مثال: /set درود پاک=500');
      const id=knownId(x[1].trim(),custom)?x[1].trim():resolveName(x[1],custom);
      const count=parseIntegerCount(x[2]);
      if(!id||!Number.isSafeInteger(count)||count<0||count>MAX_COUNT)return message('نام یا تعداد درست نہیں۔');
      return {type:'set',id,count};
    }
    case 'zikr':
    case 'zikar':{
      if(!arg)return {type:'weekly_show'};
      if(['clear','off','ختم','ہٹائیں'].includes(arg.toLowerCase()))return {type:'weekly_set',label:''};
      const label=arg.replace(/\s+/gu,' ').trim(),bad=weeklyLabelError(label);
      return bad?message(bad):{type:'weekly_set',label};
    }
    case 'remove':
    case 'delete':{
      const names=arg.split(/\s*(?:\n|,|،)\s*/u).map(x=>x.trim()).filter(Boolean);
      return names.length?{type:'remove_line',names}:message('مثال: /remove یا محیی');
    }
    case 'timer':{
      if(!arg)return {type:'timer_show'};
      if(['off','stop','بند','ختم'].includes(arg.toLowerCase()))return {type:'timer_set',spec:null};
      const spec=parseAutoSpec(arg);
      return spec?{type:'timer_set',spec}:message('مثال: /timer 9pm  یا  /timer 9am,9pm  یا  /timer 6h');
    }
    case 'replies':{
      const v=arg.toLowerCase();
      return ['on','آن'].includes(v)?{type:'replies',on:true}:['off','بند','آف'].includes(v)?{type:'replies',on:false}:message('مثال: /replies off  یا  /replies on');
    }
    case 'check':return quotedId?{type:'check',target:quotedId}:message('اصل رپورٹ پر reply دے کر /check لکھیں۔');
    case 'undo':return quotedId?{type:'undo',target:quotedId}:message('اصل اندراج کے پیغام پر reply دے کر /undo لکھیں۔');
    case 'reset':return arg?{type:'reset_confirm',token:arg}:{type:'reset_request'};
    default:return message('نامعلوم کمانڈ۔ /help');
  }
}
