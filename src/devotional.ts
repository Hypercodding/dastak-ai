import {normalize,HAFIZ_VERSE,QADIR_PHRASE} from './catalog.ts';

// Repeated ASR runs can agree on the wrong familiar ending. Treat the
// demonstrated family as ambiguous audio, not as a specific canonical verse.
export function confusableVerse(input:string):boolean{
  const key=normalize(input);
  return ['ان ربی علی کل','انا ربی علی کل','ان ربی اللہ کل','ان ربی لکل','inna rabbi ala kull','inna rabbi ala kul'].some(s=>key.includes(normalize(s)));
}
export const verseClarification='وائس نوٹ میں ذکر کے آخری لفظ کی تصدیق ضروری ہے۔ دونوں الگ ذکر ہیں؛ کوئی شمار شامل نہیں ہوا۔ براہ کرم درست مکمل ذکر اور تعداد لکھیں:\n'+QADIR_PHRASE+'\nیا\n'+HAFIZ_VERSE;
