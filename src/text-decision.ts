// The decision for a member's text message: what it adds, asks or ignores.
// Kept apart from the WhatsApp socket so tests run the bot's exact steps.
import type {Delta,NewZikr,CustomZikr} from './catalog.ts';
import type {Action,State} from './db.ts';
import type {OpenAIExtractor} from './extraction.ts';
import {countOnly} from './voice.ts';
import {normalizeCountWords,resolveName,PRAISE_IDS} from './catalog.ts';
import {isTotalCopy,isMemberList,readList,hasItems,listAnswer,applyWeekly,weeklyGeneric,nameOnly,stripSender} from './list-confirm.ts';
export const clarifyText:Record<string,string>={
  default:'اندراج نہیں ہوا۔ براہ کرم ذکر یا سورۃ کا نام اور تعداد واضح لکھیں۔ مثال: درود پاک 100',
  needs_count:'اندراج نہیں ہوا: تعداد نہیں لکھی گئی۔ براہ کرم نام کے ساتھ تعداد لکھیں، مثلاً: درود پاک 100 یا آیت الکرسی 7',
  snapshot:'یہ مکمل فہرست ہے، اس لیے اس سے کوئی تعداد شامل نہیں کی گئی (ایسا کرنے سے گنتی دوگنی ہو جاتی)۔ براہ کرم صرف اپنی پڑھی ہوئی تعداد لکھیں، مثلاً: درود پاک 500',
  whole_list:'اندراج نہیں ہوا۔ «پوری فہرست» کا مطلب واضح کریں: صرف تمام سورتیں (مثلاً «تمام سورتیں ایک بار»)، یا ہر ذکر الگ الگ تعداد کے ساتھ لکھیں۔',
  negative:'منفی تعداد درج نہیں ہوتی۔ غلطی درست کرنے کے لیے اپنا اصل پیغام edit کریں، یا ایڈمن /set استعمال کریں۔',
};
export type TextContext={text:string;explicit:boolean;custom:CustomZikr[];current:State;ai:Pick<OpenAIExtractor,'extract'>;quotedId?:string;
  log?:(line:string)=>void;debug?:(kind:string,text:string)=>void;errorKind?:(e:unknown)=>string};
export async function decideText(c:TextContext):Promise<Action|null>{
  const cmd={text:c.text,explicit:c.explicit},custom=c.custom,current=c.current,ai=c.ai;
  const safeLog=c.log??(()=>{}),debugUnread=c.debug??(()=>{}),safeError=c.errorKind??(()=>'');
    // «ہاں» / «نہیں» answers the member's own waiting list (if any).
    const answer=cmd.explicit?null:listAnswer(cmd.text);
    // "ذکر 3200" means this week's zikr, once an admin has set it with /zikr.
    // "ٹوٹل۔ 4,40,144" is the member's running total, not what they read now (group rule: ask).
    if(!cmd.explicit&&/(?:^|[\s\n])(?:ٹوٹل|ٹوٹل|total|کل تعداد|ٹوٹل۔)(?=[\s۔:=\-]|$)/iu.test(cmd.text)&&/[0-9۰-۹٠-٩]/u.test(cmd.text))
      return {type:'reply',text:'یہ آپ کی کل (ٹوٹل) تعداد لگتی ہے، اس لیے شامل نہیں کی گئی۔ براہ کرم صرف وہ تعداد بھیجیں جو آپ نے ابھی پڑھی ہے، مثلاً: استغفار 8500'};
    // A forwarded report's sender name is not a reading.
    if(!cmd.explicit)cmd.text=stripSender(cmd.text,custom);
    const weekly=current.weekly_period===current.period?current.weekly_zikr:null;
    if(!weekly&&weeklyGeneric(cmd.text))return {type:'reply',text:'کون سا ذکر؟ اس ہفتے کا ذکر ابھی مقرر نہیں ہوا۔ ذکر کا نام لکھ کر بھیجیں (مثلاً: یا سلام 3200)، یا ایڈمن /zikr یا سلام لکھ کر مقرر کریں۔'};
    cmd.text=applyWeekly(cmd.text,weekly);
    // Praise or «بسم اللہ» on its own, with no count, is chat: no reply, no AI.
    if(!cmd.explicit&&!/[0-9۰-۹٠-٩]/u.test(cmd.text)){
      const id=resolveName(cmd.text.replace(/[\p{P}\p{S}]+/gu,' ').replace(/\s+/gu,' ').trim(),custom);
      if(id&&PRAISE_IDS.has(id))return null;
    }
    const named=cmd.explicit?null:nameOnly(cmd.text,custom,weekly);
    // A durood named alone ("درود پاک", "درود تاج") is one reading (group rule); others ask how many.
    if(named&&'id' in named&&named.id&&['durood_pak','durood_taj','durood_tanjina','dua_jamila'].includes(named.id))return {type:'add',updates:[{id:named.id,count:1}]};
    if(named)return {type:'voice_pending',candidate:named,text:true};
    if(answer)return {type:'list_answer',answer};
    // "3200\nدرود پاک 100": where every other line has its own count, a bare-number
    // line is the week's zikr.
    if(weekly){
      const ls=cmd.text.split(/\r?\n/u),filled=ls.filter(l=>l.trim()),isBare=(l:string)=>/^[\s0-9۰-۹٠-٩,،٬٫.]+$/u.test(l)&&/[0-9۰-۹٠-٩]/u.test(l);
      if(filled.length>=2&&filled.some(isBare)&&filled.every(l=>isBare(l)||/[0-9۰-۹٠-٩]/u.test(l)))cmd.text=ls.map(l=>isBare(l)?weekly+' '+l.trim():l).join('\n');
    }
    if(isMemberList(cmd.text)){
      try{
        const list=await readList(cmd.text,line=>ai.extract(line,cmd.explicit,custom),custom);
        safeLog('List read: matched='+list.updates.length+'; new='+list.newItems.length+'; skipped='+list.skipped.length+'.');
        if(!hasItems(list)){for(const l of list.skipped)debugUnread('list line',l);return list.skipped.length?{type:'reply',text:clarifyText.default}:null;}
        // A copy of the group's own totals would double them: refuse it.
        for(const l of cmd.text.split(/\r?\n/u))if(l.trim()&&!/[0-9۰-۹٠-٩]/u.test(l)){
          const id=resolveName(l.replace(/[\p{P}\p{S}]+/gu,' ').replace(/\s+/gu,' ').trim(),custom);
          if(id&&PRAISE_IDS.has(id))debugUnread('heading line skipped',l);
        }
        const totalCopy=isTotalCopy(list,current.counts as Record<string,number>);
        if(totalCopy)debugUnread('list refused as a copy of the total',cmd.text);
        if(totalCopy)
          return {type:'reply',text:'یہ گروپ کی موجودہ کل تعداد کی کاپی لگتی ہے، اس لیے اس سے کچھ شامل نہیں کیا گیا (ورنہ گنتی دوگنی ہو جاتی)۔ براہ کرم صرف اپنی پڑھی ہوئی تعداد لکھیں۔'};
        // A member's list is added straight away; deleting or editing it later still adjusts the counts.
        for(const l of list.skipped)debugUnread('list line',l);
        const note=list.skipped.length?'باقی شامل ہو گیا، لیکن یہ '+(list.skipped.length===1?'لائن':'لائنیں')+' سمجھ نہیں آئیں:\n'+list.skipped.slice(0,8).map(l=>'• '+l).join('\n')+'\nبراہ کرم انہیں نام اور تعداد کے ساتھ دوبارہ بھیجیں، مثلاً: تلبیہ 7':undefined;
        return {type:'add',updates:list.updates,newItems:list.newItems,note};
      }catch(e){safeLog('List reading failed'+safeError(e)+'.');return {type:'reply',text:'اس پیغام کا اندراج نہیں ہوا۔ براہ کرم دوبارہ بھیجیں۔'};}
    }
    const count=countOnly(normalizeCountWords(cmd.text));
    if(!cmd.explicit&&count!==null){
      // With a weekly zikr set, a bare "3200" is that zikr (unless it answers a waiting voice note).
      let weeklyAdd:{updates:Delta[];newItems?:NewZikr[]}|undefined;
      if(weekly){const x=await ai.extract(weekly+' '+count,false,custom);if(x.intent==='add')weeklyAdd={updates:x.updates,newItems:x.newItems};}
      return {type:'voice_confirm',count,quotedId:c.quotedId,weekly:weeklyAdd,noWeekly:!weekly};
    }
    try{
      const extraction=await ai.extract(cmd.text,cmd.explicit,custom);
      safeLog('Extraction: '+extraction.intent+'; matched='+extraction.updates.length+'; new='+String(extraction.newItems?.length||0)+'.');
      // A message that names a Surah is never chat: ask rather than drop it silently.
      if(extraction.intent==='ignore'&&/(?:^|[\s\n])(?:سورہ|سورۃ|سورة|سورت|surah|surat|sura)(?=[\s\n]|$)/iu.test(cmd.text)){debugUnread('surah ignored',cmd.text);return {type:'reply',text:clarifyText.default};}
      if(extraction.intent==='ignore'){debugUnread(/[0-9۰-۹٠-٩]/u.test(cmd.text)?'ignored with a number':'ignored',cmd.text);return extraction.reason==='snapshot'?{type:'reply',text:clarifyText.snapshot}:null;}
      if(extraction.intent==='clarify'){debugUnread('message',cmd.text);return {type:'reply',text:clarifyText[extraction.reason||'default']||clarifyText.default};}
      return {type:'add',updates:extraction.updates,newItems:extraction.newItems};
    }catch(e){safeLog('Extraction failed'+safeError(e)+'.');debugUnread('message',cmd.text);return {type:'reply',text:'اس پیغام کا اندراج نہیں ہوا۔ براہ کرم دوبارہ بھیجیں۔'};}
}
