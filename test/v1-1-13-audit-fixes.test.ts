// Regression tests for every finding in the 19 Dec 2026 audit (v1.1.13).
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {structured,OpenAIExtractor,splitReportLines} from '../src/extraction.ts';
import {normalizeSpokenNumbers} from '../src/numbers.ts';
import {render,sampleCounts,zeroCounts,entries,isSnapshot,mentionsCatalog,resolveName} from '../src/catalog.ts';
import {decideVoice,countOnly,voiceLooksLikeReport} from '../src/voice.ts';
import {command} from '../src/commands.ts';
import {Store,receiptText,type Action} from '../src/db.ts';

const one=(text:string)=>structured(text);
const ups=(text:string)=>structured(text)?.updates;
const s=(n:number)=>'surah_'+String(n).padStart(3,'0');

test('C1: "Surah Teen" is At-Tin (#95), never Aal-Imran (#3); "teen qul" stays three Quls',()=>{
  for(const t of ['Surah Teen','سورہ تین','سورۃ التین','surah At-Tin','سورة التين'])assert.deepEqual(ups(t),[{id:s(95),count:1}],t);
  assert.deepEqual(ups('surah teen 3 bar'),[{id:s(95),count:3}]);
  assert.deepEqual(ups('سورہ تین ایک مرتبہ'),[{id:s(95),count:1}]);
  assert.deepEqual(ups('teen qul'),[112,113,114].map(n=>({id:s(n),count:1})));
  assert.deepEqual(ups('تین قل 7'),[112,113,114].map(n=>({id:s(n),count:7})));
  assert.deepEqual(ups('surah 3'),[{id:s(3),count:1}],'a written ordinal still means Surah #3');
});

test('C2: Urdu fractions, Roman Urdu 21-99 and decimal scales become exact counts',()=>{
  const cases:[string,string,number][]=[
    ['آیت کریمہ سوا لاکھ','ayat_karima',125000],['سوا لاکھ آیت کریمہ','ayat_karima',125000],
    ['درود پاک ڈیڑھ ہزار','durood_pak',1500],['darood dedh hazar','durood_pak',1500],
    ['درود پاک ڈھائی ہزار','durood_pak',2500],['درود پاک ڈھائی سو','durood_pak',250],
    ['درود پاک ساڑھے تین سو','durood_pak',350],['darood sarhe teen hazar','durood_pak',3500],
    ['درود پاک پونے دو سو','durood_pak',175],['درود پاک سوا دو سو','durood_pak',225],['درود پاک سوا سو','durood_pak',125],
    ['darood pachees hazar','durood_pak',25000],['darood pachis hazar','durood_pak',25000],['darood chhattees sau','durood_pak',3600],
    ['durood 1.5 hazar','durood_pak',1500],['durood ۱٫۵ ہزار','durood_pak',1500],['durood 2.5 lakh','durood_pak',250000],
    ['durood 2 sau 50','durood_pak',250],['durood 1.5k','durood_pak',1500],
    ['درود شریف 1 لاکھ 25 ہزار','durood_pak',125000],['درود شریف ایک لاکھ پچیس ہزار','durood_pak',125000],['darood 1 lakh 25 hazar','durood_pak',125000],['darood 2 lakh','durood_pak',200000],['darood 10k','durood_pak',10000],
  ];
  for(const [t,id,count] of cases)assert.deepEqual(ups(t),[{id,count}],t);
  // Everyday words that look like numbers are not turned into counts.
  assert.equal(normalizeSpokenNumbers('ammi ke saath'),'ammi ke saath');
  assert.equal(normalizeSpokenNumbers('سوا'),'سوا');
  assert.equal(normalizeSpokenNumbers('دوسرا کلمہ'),'دوسرا کلمہ');
});

test('C2: the AI is no longer pinned to a partial number',async()=>{
  const old=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'add',updates:[{id:'durood_pak',count:1000}],ranges:[],newItems:[]})}}]}));};
  try{
    const ai=new OpenAIExtractor('fake');
    assert.deepEqual((await ai.extract('درود پاک ڈیڑھ ہزار')).updates,[{id:'durood_pak',count:1500}]);
    assert.equal(calls,0,'parsed locally, no AI call');
    assert.equal((await ai.extract('درود پاک آدھا ہزار')).intent,'clarify','an unknown fraction word is never pinned to 1000');
  }finally{globalThis.fetch=old;}
});

test('Speech-to-text number spellings: joined words and English in Urdu letters',()=>{
  assert.deepEqual(ups('درود پاک سوبار'),[{id:'durood_pak',count:100}]);
  assert.deepEqual(ups('درود پاک پانچسو'),[{id:'durood_pak',count:500}]);
  assert.deepEqual(ups('درود پاک ہنڈرڈ ٹائمز'),[{id:'durood_pak',count:100}]);
  assert.deepEqual(ups('درود پاک ون ہنڈرڈ'),[{id:'durood_pak',count:100}]);
});

test('H1: dashes are separators; distributive "3-3 بار" means each; a minus sign still asks',()=>{
  for(const t of ['درود پاک - 500','Darood - 100','درود پاک – 500','Darood-100'])assert.deepEqual(ups(t),[{id:'durood_pak',count:t.includes('500')?500:100}],t);
  assert.deepEqual(ups('Surah Mulk - 1'),[{id:s(67),count:1}]);
  for(const t of ['سورہ فلق اور سورہ ناس 3،3 بار','سورہ فلق، سورہ ناس 3-3 بار','سورہ فلق، سورہ ناس 3 3 بار'])assert.deepEqual(ups(t),[{id:s(113),count:3},{id:s(114),count:3}],t);
  assert.deepEqual(structured('درود پاک -500'),{intent:'clarify',updates:[],reason:'negative'});
  assert.equal(one('darood 11-12')?.intent,'clarify');
});

test('Formatting: emoji, bold, x100, praise words around a report, sentence order',()=>{
  for(const t of ['درود پاک 1000 🤲','درود پاک *1000*','x1000 darood','darood x 1000','darood 1000x','الحمدللہ درود پاک 1000 مکمل','درود پاک 1000 الحمدللہ','درود پاک 1000 پڑھ لیا جزاک اللہ','میں نے آج درود پاک 1000 مرتبہ پڑھا ہے','آج 1000 مرتبہ درود پاک پڑھا'])
    assert.deepEqual(ups(t),[{id:'durood_pak',count:1000}],t);
  assert.deepEqual(ups('سبحان اللہ ۳۳، الحمدللہ ۳۳، اللہ اکبر ۳۴'),[{id:'subhanallah',count:33},{id:'alhamdulillah',count:33},{id:'allahuakbar',count:34}],'tasbeeh is not mistaken for praise around a report');
});

test('Arabic-keyboard letters, sun-letter spellings and common aliases match directly',()=>{
  const cases:[string,string][]=[
    ['سوره فاتحه','surah_001'],['سوره الملک','surah_067'],['Surah Ar-Rahman','surah_055'],['Surah As-Sajdah','surah_032'],['Surah An-Nas','surah_114'],
    ['Surah Asr','surah_103'],['Surah Al-Asr','surah_103'],['Surah Anfal','surah_008'],['Surah Kausar','surah_108'],['Surah Muzammil','surah_073'],
    ['Surah Takasur','surah_102'],['Surah Quraish','surah_106'],['Surah Yaseen Shareef','surah_036'],['سورہ یسین شریف','surah_036'],['سورہ یٰسین','surah_036'],['سورہ تبارک','surah_067'],
  ];
  for(const [t,id] of cases)assert.deepEqual(ups(t),[{id,count:1}],t);
  const zikr:[string,string][]=[['کلمہ طیبہ 1000','kalima_1'],['kalma tayyaba 1000','kalima_1'],['لا حول ولا قوۃ الا باللہ 1000','hawqala'],['Ayat al kursi 1000','ayat_kursi'],['Aayat ul kursi 1000','ayat_kursi'],['Darood sharif 1000','durood_pak'],['durood shareef 1000','durood_pak'],['dorood 1000','durood_pak']];
  for(const [t,id] of zikr)assert.deepEqual(ups(t),[{id,count:1000}],t);
  // Pending decisions for the group: not merged automatically.
  for(const t of ['الحمد شریف 100','تسبیح فاطمہ 1'])assert.equal(structured(t),null,t);
  assert.deepEqual(structured('درود ابراہیمی 100')?.updates,[{id:'durood_pak',count:100}],'group rule (v1.1.31): Durood Ibrahimi is Durood Pak');
});

test('Name only: a known Surah = 1, a zikr asks for its count, praise alone is chat',()=>{
  for(const [t,id] of [['ملک','surah_067'],['Mulk','surah_067'],['Yaseen','surah_036'],['یس شریف','surah_036'],['Fatiha','surah_001'],['اخلاص','surah_112'],['الملک','surah_067']] as const)assert.deepEqual(ups(t),[{id,count:1}],t);
  for(const t of ['محمد','مریم','یوسف','ابراہیم','نوح'])assert.equal(structured(t),null,t+' is also a person name');
  for(const t of ['درود پاک','آیت الکرسی','میں نے درود پاک پڑھا ہے'])assert.deepEqual(structured(t),{intent:'clarify',updates:[],reason:'needs_count'},t);
  for(const t of ['سبحان اللہ','الحمدللہ','یا ربی'])assert.equal(structured(t),null,t);
  assert.deepEqual(structured('درود پاک',true)?.updates,[{id:'durood_pak',count:1}],'/add keeps its old meaning');
  assert.deepEqual(ups('ختم قرآن'),[{id:'quran',count:1}]);
  assert.deepEqual(ups('قرآن پاک مکمل'),[{id:'quran',count:1}]);
  assert.equal(structured('یا محیی')?.newItems?.[0].count,1,'the owner-specified standalone یا محیی stays 1');
});

test('Lists in any order: comma before a count, count before a Qul set, one Surah word for several names',()=>{
  assert.deepEqual(ups('درود پاک 100، 7 آیت الکرسی، سورہ ملک، تینوں قل، یا حفیظ 100، 11 تلبیہ'),[
    {id:'durood_pak',count:100},{id:'ayat_kursi',count:7},{id:s(67),count:1},{id:s(112),count:1},{id:s(113),count:1},{id:s(114),count:1},{id:'ya_hafiz',count:100},{id:'talbiyah',count:11}]);
  assert.deepEqual(ups('درود پاک، 100'),[{id:'durood_pak',count:100}],'"name، count" is still one item');
  assert.deepEqual(ups('درود پاک 1,000'),[{id:'durood_pak',count:1000}]);
  assert.deepEqual(ups('3 بار چاروں قل'),[109,112,113,114].map(n=>({id:s(n),count:3})));
  assert.deepEqual(ups('charon qul 3 bar'),[109,112,113,114].map(n=>({id:s(n),count:3})));
  assert.deepEqual(ups('سورہ یس ملک واقعہ'),[36,67,56].map(n=>({id:s(n),count:1})));
  assert.deepEqual(ups('یس، ملک، واقعہ، رحمن'),[36,67,56,55].map(n=>({id:s(n),count:1})));
  const mixed=ups('سورہ ملک\n100 درود پاک\nآیت الکرسی 7\n3 بار چاروں قل\nاستغفار ۱۰۰\n1 para\nسورہ یس');
  assert.equal(mixed?.length,9);
});

test('Shared count: one kind joined in one phrase shares it; mixed kinds never guess',()=>{
  assert.deepEqual(ups('سورہ فلق اور سورہ ناس 3 بار'),[{id:s(113),count:3},{id:s(114),count:3}]);
  assert.deepEqual(ups('سبحان اللہ اور الحمدللہ 33 بار'),[{id:'subhanallah',count:33},{id:'alhamdulillah',count:33}]);
  assert.deepEqual(ups('سورہ ملک اور درود پاک 100 بار'),[{id:s(67),count:1},{id:'durood_pak',count:100}]);
  assert.deepEqual(structured('درود پاک اور سورہ اخلاص 11 بار'),{intent:'clarify',updates:[],reason:'needs_count'},'never darood +1');
});

test('Para and Quran: ordinal words, پارہ عم, numbered para',()=>{
  for(const t of ['پارہ نمبر 12 پڑھا','تیسواں پارہ پڑھا','پارہ عم مکمل','30th para'])assert.deepEqual(ups(t),[{id:'para',count:1}],t);
  assert.deepEqual(ups('5 پارے'),[{id:'para',count:5}]);
  assert.equal(one('پارہ 5')?.intent,'clarify');
});

test('All Surahs and "the whole list"',()=>{
  const all=(n:number)=>entries.filter(e=>e.id.startsWith('surah_')).map(e=>({id:e.id,count:n}));
  for(const t of ['تمام سورتیں ایک ایک بار','تمام سورتیں ایک بار','مکمل قرآن کی تمام سورتیں ایک بار','all surahs','sab surtein parh li'])assert.deepEqual(ups(t),all(1),t);
  assert.deepEqual(ups('تمام سورتیں 2 بار'),all(2));
  assert.equal(structured('سب سورتیں پڑھ لیں')?.updates.length??0,0,'"please everyone read" is not a report');
  for(const t of ['پوری لسٹ ایک بار پڑھ لی','list mein sab kuch 1 bar parh liya','full list done'])assert.deepEqual(structured(t),{intent:'clarify',updates:[],reason:'whole_list'},t);
});

test('C3: the bot\'s own list is a snapshot (with a reason); a member\'s long list is a report',()=>{
  assert.deepEqual(structured(render(sampleCounts())),{intent:'ignore',updates:[],reason:'snapshot'});
  assert.equal(structured(render(sampleCounts()),true)?.reason,'snapshot');
  const surahs=entries.filter(e=>e.id.startsWith('surah_')).slice(0,22);
  const personal=surahs.map(e=>e.aliases[0]+' = 1').join('\n');
  assert.equal(isSnapshot(personal),false);
  assert.equal(ups(personal)?.length,22);
  assert.equal(structured(personal,true)?.updates.length,22,'/add accepts it too');
});

test('M6: plain chat is ignored without an AI call; reports still reach the AI',async()=>{
  const old=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'ignore',updates:[],ranges:[],newItems:[]})}}]}));};
  try{
    const ai=new OpenAIExtractor('fake');
    for(const t of ['JazakAllah sister 🌹','آمین ثم آمین','ان شاء اللہ سب ٹھیک ہو جائے گا','Good morning everyone','سو','11'])assert.equal((await ai.extract(t)).intent,'ignore',t);
    assert.equal(calls,0);
    assert.deepEqual((await ai.extract('یا لطیف سو بار')).newItems?.map(n=>[n.label,n.count]),[['یا لطیف',100]]);assert.equal(calls,0,'a «یا …» invocation is read locally (v1.1.28)');
    await ai.extract('رضیت باللہ ربا سو بار');assert.equal(calls,1,'another unlisted zikr with a count still goes to the AI');
  }finally{globalThis.fetch=old;}
});

test('Voice: chat gets no reply, ASR question marks do not block reports',async()=>{
  const ai={extract:async(text:string)=>({intent:'ignore' as const,updates:[]})};
  for(const pair of [['السلام علیکم بہنو، آج نشست کب ہے؟','السلام علیکم بہنو آج نشست کب ہے'],['آپ سب کیسی ہیں؟','آپ سب کیسی ہیں'],['میری امی کے لیے دعا کریں','میری امی کیلئے دعا کریں'],['کیا آپ نے سورہ فاتحہ پڑھی؟','کیا آپ نے سورہ فاتحہ پڑھی؟']] as [string,string][]){
    const d=await decideVoice(ai,pair);assert.equal(d.extraction.intent,'ignore',pair[0]);assert.equal(d.clarification,undefined);
  }
  assert.deepEqual((await decideVoice(ai,['میں نے درود پاک سو مرتبہ پڑھا؟','میں نے درود پاک سو مرتبہ پڑھا'])).extraction.updates,[{id:'durood_pak',count:100}]);
  assert.deepEqual((await decideVoice(ai,['درود پاک ڈیڑھ ہزار','درود پاک 1500'])).extraction.updates,[{id:'durood_pak',count:1500}]);
  assert.deepEqual((await decideVoice(ai,['آیت کریمہ سوا لاکھ','آیت کریمہ سوا لاکھ'])).extraction.updates,[{id:'ayat_karima',count:125000}]);
  assert.deepEqual((await decideVoice(ai,['سورہ تین ایک مرتبہ','سورۃ التین ایک مرتبہ'])).extraction.updates,[{id:s(95),count:1}]);
  assert.deepEqual((await decideVoice(ai,['درود پاک سوبار','درود پاک سو بار'])).extraction.updates,[{id:'durood_pak',count:100}]);
  // Speech-to-text often drops commas between items.
  assert.deepEqual((await decideVoice(ai,['درود پاک سو مرتبہ آیت الکرسی سات مرتبہ اور سورۃ یس ایک مرتبہ','درود پاک 100 مرتبہ آیت الکرسی 7 مرتبہ اور سورۃ یس 1 مرتبہ'])).extraction.updates,[{id:'durood_pak',count:100},{id:'ayat_kursi',count:7},{id:s(36),count:1}]);
  assert.deepEqual(ups('11 بار سورہ اخلاص'),[{id:s(112),count:11}],'count first stays one item');
  // A name without a count still asks for the number (by design).
  assert.ok((await decideVoice(ai,['آیت الکرسی پڑھی ہے','آیت الکرسی پڑھی ہے'])).pending);
  assert.equal(voiceLooksLikeReport('نشست 9 بجے ہے'),false);
  assert.equal(voiceLooksLikeReport('سبحان اللہ العظیم 100'),true);
});

test('Voice confirmation answers: "جی 100", "100 بار پڑھا"; a lone "سو" is not a confirmation',()=>{
  for(const t of ['100','۱۰۰','جی 100','جی ہاں، 100','ji 100','100 بار پڑھا','100 مرتبہ پڑھ لیا','ok 100','سو بار'])assert.equal(countOnly(t),100,t);
  assert.equal(countOnly('سو'),null);
  assert.equal(countOnly('جی'),null);
});

test('Commands and receipts',()=>{
  assert.equal(command('/ total').type,'total');
  const before=zeroCounts(),after={...before,durood_pak:500,surah_067:1};
  const text=receiptText('✅ اندراج ہو گیا',before,after,[]);
  assert.match(text,/جزاک اللہ/u);assert.match(text,/درود پاک \*\+500\* \(مجموعہ: 500\)/u);
  assert.ok(text.split('\n').length<8,'a receipt is a few lines, not the full list');
  const one=receiptText('✅ اندراج ہو گیا',{...before,durood_pak:8000},{...before,durood_pak:8200},[]);
  assert.equal(one,'جزاک اللہ خیراً 🌸\nدرود پاک *+200*\nمجموعہ: *8,200*');
  assert.match(receiptText('🛠️ ایڈمن نے تعداد درست کی',before,after,[]),/\+500 \(کل: 500\)/u,'admin corrections stay plain');
  const many={...before};for(const e of entries.filter(e=>e.id.startsWith('surah_')))many[e.id]=1;
  assert.ok(receiptText('x',before,many,[]).split('\n').length<=9,'a 114-Surah report is summarized');
  assert.equal(mentionsCatalog('ان شاء اللہ'),false);assert.equal(mentionsCatalog('سورہ ملک'),true);
  assert.equal(resolveName('Surah Ankabut'),'surah_029','an "an-" start is not stripped when the full name matches');
  assert.equal(resolveName('Surah Anam'),'surah_006');
  assert.equal(splitReportLines('یا محیی، سو بار').length,1);
});

const url=process.env.TEST_DATABASE_URL;
test('PostgreSQL v1.1.13: voice answer after chat, supersede, reset with late report, /total limit, receipts, dead letter',{skip:!url},async()=>{
  const store=new Store(url!,{replyMode:'receipt'}),group='v113-'+randomBytes(6).toString('hex');
  const send=(id:string,actor:string,action:Action,admin=false)=>store.record({group,id,actor,admin,action,actorAliases:[actor]});
  const count=async(id:string)=>(await store.current(group)).counts[id];
  const body=async(id:string)=>(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[group,id])).rows[0]?.body as string|undefined;
  try{
    await store.init();
    await send('seed','admin',{type:'seed',counts:zeroCounts()},true);
    await store.pool.query('UPDATE dastak_state SET quiet=false WHERE group_id=$1',[group]); // these checks read the per-message receipts
    // C4: chat or a clarification between the question and the number.
    await send('v1','alice',{type:'voice_pending',candidate:{id:'ayat_karima'}});
    await store.rememberIgnored(group,'chat1','alice',['alice']);
    await send('r1','alice',{type:'reply',text:'اندراج نہیں ہوا'});
    await send('n1','alice',{type:'voice_confirm',count:100});
    assert.equal(await count('ayat_karima'),100);
    assert.match((await body('n1'))!,/آیت کریمہ \*\+100\*/u,'receipt reply');
    // Superseded by the member's own later text report.
    await send('v2','alice',{type:'voice_pending',candidate:{id:'talbiyah'}});
    await send('t2','alice',{type:'add',updates:[{id:'durood_pak',count:5}]});
    await send('n2','alice',{type:'voice_confirm',count:11});
    assert.equal(await count('talbiyah'),0);
    // H3: a report between /reset and /reset CODE.
    await send('reset','admin',{type:'reset_request'},true);
    const token=(await store.current(group)).reset_token!;
    await send('late','bob',{type:'add',updates:[{id:'durood_pak',count:7}]});
    assert.equal((await store.current(group)).reset_token,token,'a member report no longer cancels the reset');
    await send('confirm','admin',{type:'reset_confirm',token},true);
    assert.equal((await store.current(group)).period,2);
    const archived=(await store.pool.query('SELECT counts FROM dastak_archive WHERE group_id=$1',[group])).rows[0].counts;
    assert.equal(archived.durood_pak,12);
    assert.match((await body('confirm'))!,/1 اندراجات/u);
    // H4: /total twice within 2 minutes from a member.
    await send('total1','bob',{type:'total'});await send('total2','carol',{type:'total'});
    assert.ok((await body('total1'))!.length>1000);assert.ok((await body('total2'))!.length<200);
    await send('total3','admin',{type:'total'},true);assert.ok((await body('total3'))!.length>1000,'admins are not limited');
    // H2: dead letter after 3 failed attempts.
    await store.queueMessages(group,[{id:'bad',payload:'x.y.z',delivery:'notify',receivedAt:Date.now()}]);
    const row=(await store.nextInbox(group))!;
    assert.equal(await store.failInbox(group,row.seq,3),false);
    assert.equal(await store.failInbox(group,row.seq,3),false);
    assert.equal(await store.failInbox(group,row.seq,3),true);
    assert.equal(await store.nextInbox(group),undefined);
    assert.equal((await store.pool.query('SELECT count(*)::int n FROM dastak_inbox_dead WHERE group_id=$1',[group])).rows[0].n,1);
    assert.ok(await body('deadletter:bad'));
  }finally{await store.pool.end();}
});

// 1.1.14: live voice notes got the "Surah range" reply for a single Surah.
test('Single Surah voice wording with a stray connector is not a range; real ranges still are',async()=>{
  const {looksLikeSurahRange,structured}=await import('../src/extraction.ts');
  for(const t of ['Surah Mulk to times','Surah Ikhlas to bar','سورہ ملک سے پڑھی','سورۃ الکوثر ایک بار پڑھی تا','surah yaseen till now 1','سورہ یس اب تک ایک بار','میں نے سورہ ملک پڑھی ہے صبح سے'])
    assert.equal(looksLikeSurahRange(t),false,t);
  for(const t of ['سورۃ البقرہ سے سورۃ الناس تک 2 بار','سورہ فاتحہ سے الناس تک','Surah Fatiha to Surah Nas','surah mulk to nas','سورہ البقرہ الناس تک','سورہ بقرہ سے','surah 78 to 114'])
    assert.equal(looksLikeSurahRange(t),true,t);
  assert.deepEqual(structured('Surah Mulk to times')?.updates,[{id:'surah_067',count:2}]);
  assert.deepEqual(structured('Surah Ikhlas to bar')?.updates,[{id:'surah_112',count:2}]);
});

// 1.1.15: a backwards range covers the same Surahs.
test('Backwards Surah range counts every Surah in it once',async()=>{
  const {structured}=await import('../src/extraction.ts');
  for(const t of ['سورہ ناس سے سورہ فاتحہ تک 1 بار','سورۃ الناس سے سورۃ الفاتحہ تک','surah 114 to 2']){
    const r=structured(t);
    assert.equal(r?.intent,'add',t);
    assert.equal(r?.updates.length,t.includes('114 to 2')?113:114,t);
    assert.ok(r?.updates.every(u=>u.count===1),t);
  }
});

test('typed backwards range without تک: "Surah naas sa surah fatiha 10 bar"', async () => {
  const { structured } = await import('../src/extraction.ts');
  const r = structured('Surah naas sa surah fatiha 10 bar');
  assert.equal(r?.intent, 'add');
  assert.equal(r?.updates.length, 114);
  assert.ok(r?.updates.every(u => u.count === 10));
  assert.equal(structured('Surah mulk se pehle durood 10 bar')?.intent === 'add' && structured('Surah mulk se pehle durood 10 bar')?.updates.length === 114, false);
});

test('Ya Salam is its own zikr, never merged into یا سلام یا اللہ; bare exclamation stays silent',async()=>{
  const {structured}=await import('../src/extraction.ts');
  const {protectedTargetSupported}=await import('../src/catalog.ts');
  for(const [t,n] of [['یا سلام 1',1],['ya salam 300',300],['یا سلام 100 پڑھا',100]] as const){
    const r=structured(t)!;assert.deepEqual(r.updates,[],t);assert.equal(r.newItems?.[0]?.label,'یا سلام',t);assert.equal(r.newItems?.[0]?.count,n,t);
  }
  assert.deepEqual(structured('یا سلام یا اللہ 100')?.updates,[{id:'ya_salam',count:100}]);
  assert.deepEqual(structured('یا سلام یااللہ 50')?.updates,[{id:'ya_salam',count:50}]);
  assert.equal(structured('یا سلام'),null); // goes to AI, which treats it as chat
  assert.equal(protectedTargetSupported('ya_salam',[],'یا سلام 1'),false); // AI may not merge it
  assert.equal(protectedTargetSupported('ya_salam',[],'یا سلام یا اللہ 1'),true);
  assert.equal(structured('یا حی')?.newItems?.[0]?.count,1); // other protected names unchanged
});
