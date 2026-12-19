import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHmac} from 'node:crypto';
import {command} from '../src/commands.ts';
import {zeroCounts,type CustomZikr} from '../src/catalog.ts';
import {buildMemberReport,renderMemberReport,paginateReport,encryptMemberName,decryptMemberName,encryptReport,decryptReport,type MemberEvent,type MemberIdentity} from '../src/member-reports.ts';
import {rosterMember,privateAdminDestination} from '../src/member-delivery.ts';
import {Store,type Action,type Incoming} from '../src/db.ts';
import type {GroupParticipant} from '@whiskeysockets/baileys';
import type {PoolClient} from 'pg';
const secret=randomBytes(32),group='report-test@g.us';
const hash=(id:string)=>createHmac('sha256',secret).update(id).digest('hex');
const alice=hash('101@s.whatsapp.net'),aliceLid=hash('201@lid'),bob=hash('102@s.whatsapp.net'),carol=hash('103@s.whatsapp.net'),former=hash('104@lid'),admin=hash('105@s.whatsapp.net');
const roster:MemberIdentity[]=[
  {actor:aliceLid,aliases:[alice],name:'عائشہ',lastFour:'0101'},
  {actor:bob,aliases:[],name:'محمد',lastFour:'0102'},
  {actor:carol,aliases:[],name:'محمد',lastFour:'0103'},
];
const custom:CustomZikr[]=[{id:'custom_istighfar',label:'استغفار',aliases:['astaghfar']}];
const event=(actor:string,contribution:MemberEvent['contribution'],props:Partial<MemberEvent>={}):MemberEvent=>({actor,kind:'add',contribution,...props});
test('Member-wise report command is explicit, supports archived week, and admits no arbitrary destination',()=>{
  assert.deepEqual(command('/members'),{type:'members',period:'current'});
  assert.deepEqual(command('/MEMBERS current'),{type:'members',period:'current'});
  assert.deepEqual(command('/members last'),{type:'members',period:'last'});
  assert.deepEqual(command('/segregation'),{type:'members',period:'current'});
  assert.equal(command('/members 923000000000').type,'reply');
  assert.equal(command('/members last @someone').type,'reply');
});
test('Member identity aliases, legacy records, edits, deletes, undo and pending confirmation are reconciled without allocating seed/set totals',()=>{
  const rows:MemberEvent[]=[
    event(alice,{durood_pak:100},{actor_aliases:[aliceLid]}),
    // This is the original ledger entry after edit 100 -> 10, not another addition.
    event(aliceLid,{surah_001:10}),
    event(aliceLid,{durood_pak:1000},{revoked:true}),
    event(alice,{durood_pak:1000},{undone:true}),
    event(alice,{talbiyah:11}), // original confirmed voice note
    event(alice,{talbiyah:11},{kind:'voice_confirm',linked_report_id:'voice-original'}),
    event(alice,{talbiyah:1000},{kind:'edit'}),
    event(bob,{surah_002:2,custom_istighfar:25}),
    // A previously ignored message was edited into a valid reading.
    event(bob,{surah_112:3},{kind:'ignore'}),
    event(bob,null,{changes:{durood_pak:{before:200,after:250}}}),
    event(former,{durood_pak:7},{actor_label:encryptMemberName('سابق رکن',group,former,secret)}),
    event(admin,null,{kind:'seed',changes:{durood_pak:{before:0,after:500}}}),
    event(admin,null,{kind:'set',changes:{durood_pak:{before:657,after:600}}}),
    event(admin,null,{kind:'reply',changes:{durood_pak:{before:0,after:999999}}}),
  ];
  const totals={...zeroCounts(custom),durood_pak:600,surah_001:10,surah_002:2,surah_112:3,talbiyah:5,custom_istighfar:25};
  const report=buildMemberReport(rows,roster,totals,custom,group,secret,true);
  const a=report.members.find(m=>m.name==='عائشہ')!;
  assert.deepEqual(a.counts,{durood_pak:100,surah_001:10,talbiyah:11});assert.equal(a.reports,3);
  const b=report.members.find(m=>m.key===bob)!;
  assert.deepEqual(b.counts,{surah_002:2,custom_istighfar:25,surah_112:3,durood_pak:50});
  assert.equal(b.reports,3);
  const c=report.members.find(m=>m.key===carol)!;
  assert.equal(c.reports,0);assert.deepEqual(c.counts,{});
  assert.notEqual(b.name,c.name);assert.ok(b.name.startsWith('محمد'));
  const old=report.members.find(m=>m.key===former)!;assert.equal(old.name,'سابق رکن');assert.equal(old.present,false);
  assert.ok(!report.members.some(m=>m.key===admin));
  assert.deepEqual(report.unattributed,{durood_pak:443,talbiyah:-6});
  assert.equal(report.recorded.durood_pak,157);
  const output=renderMemberReport(report,custom,3,new Date('2026-12-12T15:00:00Z'),new Date('2026-12-19T15:00:00Z')).join('\n');
  for(const fragment of ['عائشہ','سورۃ الفاتحہ: 10 بار','درود پاک: 100','استغفار: 25','تلبیہ: 11','تلبیہ: -6','درود پاک: +443','اس ہفتے رپورٹ نہیں آئی','سابق رکن','گروپ چھوڑ چکے','ایڈمن تبدیلیاں'])assert.ok(output.includes(fragment),fragment);
  assert.ok(!output.includes('1000'));
});
test('Archived week includes actual archived contributions; new roster members are not assigned false historic zeros',()=>{
  const totals={...zeroCounts(),durood_pak:75};
  const report=buildMemberReport([event(alice,{durood_pak:75})],roster,totals,[],group,secret,false);
  assert.equal(report.members.length,1);assert.equal(report.members[0].name,'عائشہ');
  const archived=renderMemberReport(report,[],1,new Date('2026-12-12T15:00:00Z'),new Date('2026-12-19T15:00:00Z'),true).join('\n');
  assert.ok(archived.includes('گزشتہ ہفتہ 1'));assert.ok(archived.includes('درود پاک: 75'));
  const afterReset=buildMemberReport([],roster,zeroCounts(),[],group,secret,true);
  assert.equal(afterReset.members.length,3);
  assert.ok(afterReset.members.every(m=>m.reports===0));assert.deepEqual(afterReset.unattributed,{});
});
test('100 distinct reported contributions remain separate, while LID and phone aliases merge securely',()=>{
  const events=Array.from({length:100},(_,i)=>event(i%2?aliceLid:alice,{talbiyah:11}));
  const report=buildMemberReport(events,roster,{...zeroCounts(),talbiyah:1100},[],group,secret,true);
  const a=report.members.find(m=>m.name==='عائشہ')!;
  assert.equal(a.reports,100);assert.equal(a.counts.talbiyah,1100);assert.deepEqual(report.unattributed,{});
});
test('Report name and destination are encrypted, authenticated, bounded and never guessed by names',()=>{
  const encrypted=encryptMemberName('  Test\n*Member*  ',group,alice,secret)!;
  assert.ok(!encrypted.includes('Member'));
  assert.equal(decryptMemberName(encrypted,group,alice,secret),'Test Member');
  assert.equal(decryptMemberName(encrypted,group,bob,secret),undefined);
  assert.equal(decryptMemberName(encrypted,'other',alice,secret),undefined);
  const body=encryptReport('private reading details',group,'report-1',admin,secret);
  assert.ok(!body.includes('private reading details'));
  assert.equal(decryptReport(body,group,'report-1',admin,secret),'private reading details');
  assert.throws(()=>decryptReport(body,group,'report-1',bob,secret));
  assert.throws(()=>decryptReport(body,group,'report-2',admin,secret));
  const p:GroupParticipant={id:'205@lid',lid:'205@lid',phoneNumber:'105@s.whatsapp.net',admin:'admin',name:'Shared name'};
  const other:GroupParticipant={id:'204@lid',phoneNumber:'104@s.whatsapp.net',admin:null,name:'Shared name'};
  const member=rosterMember(p,hash)!;assert.equal(member.lastFour,'105');
  assert.equal(privateAdminDestination([p,other],admin,hash),'105@s.whatsapp.net');
  assert.equal(privateAdminDestination([p,other],hash('205@lid'),hash),'105@s.whatsapp.net');
  assert.equal(privateAdminDestination([p,other],hash('204@lid'),hash),null);
  assert.equal(privateAdminDestination([{...p,admin:null}],admin,hash),null);
  assert.equal(privateAdminDestination([p,{...other,phoneNumber:p.phoneNumber}],admin,hash),null);
  assert.equal(privateAdminDestination([{id:'123@g.us',admin:'admin'}],hash('123@g.us'),hash),null);
});
test('Large weekly report splits safely into numbered pages without losing reading lines',()=>{
  const lines=Array.from({length:350},(_,i)=>'سورۃ '+String(i+1).padStart(3,'0')+'='+String(i+17));
  const pages=paginateReport('ممبر وار رپورٹ',lines,500);
  assert.ok(pages.length>1);assert.ok(pages.every(p=>p.length<=500));
  assert.deepEqual(pages.flatMap(p=>p.split('\n').filter(l=>/^سورۃ /u.test(l))),lines);
  assert.ok(pages[0].includes('1/'+pages.length));assert.ok(pages.at(-1)!.includes(pages.length+'/'+pages.length));
});
test('Database command handler denies non-admin member report without reading member events (mocked transaction)',async()=>{
  const store=new Store('postgresql://unused:unused@localhost/unused');
  const queries:{sql:string;args:unknown[]}[]=[];
  store.tx=async <T>(fn:(c:PoolClient)=>Promise<T>)=>fn({query:async(sql:string,args:unknown[]=[])=>{
    queries.push({sql,args});
    if(sql.includes('FROM dastak_state'))return {rows:[{group_id:group,seeded:true,period:1,counts:zeroCounts(),custom_items:[],started_at:new Date()}]};
    if(sql.includes('RETURNING message_id'))return {rowCount:1,rows:[{message_id:'command'}]};
    return {rowCount:1,rows:[]};
  }} as unknown as PoolClient);
  try{
    await store.record({id:'command',group,actor:bob,admin:false,action:{type:'members',period:'current'},memberReport:{roster,key:secret}});
    assert.ok(!queries.some(q=>q.sql.includes('SELECT actor,actor_aliases,actor_label')));
    const out=queries.find(q=>q.sql.includes('INSERT INTO dastak_outbox'))!;
    assert.ok(out);assert.equal(out.args[2],'یہ کمانڈ صرف گروپ ایڈمن استعمال کر سکتے ہیں۔');assert.ok(!out.sql.includes('recipient_actor'));
  }finally{await store.pool.end();}
});
test('Authorized report handler encrypts actual member details and queues only a generic group acknowledgement (mocked transaction)',async()=>{
  const store=new Store('postgresql://unused:unused@localhost/unused');
  const queries:{sql:string;args:unknown[]}[]=[];
  store.tx=async <T>(fn:(c:PoolClient)=>Promise<T>)=>fn({query:async(sql:string,args:unknown[]=[])=>{
    queries.push({sql,args});
    if(sql.includes('FROM dastak_state'))return {rows:[{group_id:group,seeded:true,period:2,counts:{...zeroCounts(),durood_pak:150},custom_items:[],started_at:new Date('2026-12-18T12:00:00Z')}]};
    if(sql.includes('RETURNING message_id'))return {rowCount:1,rows:[{message_id:'command'}]};
    if(sql.includes('SELECT actor,actor_aliases,actor_label'))return {rowCount:1,rows:[event(alice,{durood_pak:100})]};
    return {rowCount:1,rows:[]};
  }} as unknown as PoolClient);
  try{
    await store.record({id:'authorized',group,actor:admin,admin:true,action:{type:'members',period:'current'},memberReport:{roster,key:secret}});
    const privateOut=queries.find(q=>q.sql.includes('INSERT INTO dastak_outbox')&&q.sql.includes('recipient_actor'))!;
    assert.ok(privateOut);
    assert.equal(privateOut.args[3],admin);
    const plaintext=decryptReport(privateOut.args[2] as string,group,privateOut.args[1] as string,admin,secret);
    assert.ok(plaintext.includes('عائشہ'));assert.ok(plaintext.includes('درود پاک: 100\n'));assert.ok(plaintext.includes('درود پاک: +50\n'));
    assert.ok(!(privateOut.args[2] as string).includes('عائشہ'));
    const normal=queries.find(q=>q.sql.includes('INSERT INTO dastak_outbox')&&!q.sql.includes('recipient_actor'))!;
    assert.ok(normal);assert.ok(!(normal.args[2] as string).includes('عائشہ')&&!(normal.args[2] as string).includes('درود پاک'));
    assert.ok(!queries.some(q=>q.sql.startsWith('UPDATE dastak_state')));
  }finally{await store.pool.end();}
});
test('PostgreSQL member reports: admin, private outbox, idempotency, edits, deletion, archive and reset boundary',{skip:!process.env.TEST_DATABASE_URL},async()=>{
  const store=new Store(process.env.TEST_DATABASE_URL!),g='member-report-'+randomBytes(8).toString('hex');
  let i=0;
  const send=(actor:string,action:Action,isAdmin=false,id='m'+(++i),opts:Partial<Incoming>={})=>store.record({id,group:g,actor,admin:isAdmin,action,...opts});
  try{
    await store.init();
    await send(admin,{type:'seed',counts:{...zeroCounts(),durood_pak:500}},true,'seed');
    await send(alice,{type:'add',updates:[{id:'durood_pak',count:100}]},false,'alice-original',{actorAliases:[aliceLid]});
    await send(bob,{type:'add',updates:[{id:'durood_pak',count:20}]},false,'bob-original');
    await send(aliceLid,{type:'edit',target:'alice-original',version:1000,updates:[{id:'durood_pak',count:10}]},false,'edit',{actorAliases:[alice]});
    await send(bob,{type:'delete',target:'bob-original',version:2000},false,'delete');
    await send(bob,{type:'members',period:'current'},false,'denied',{memberReport:{roster,key:secret}});
    const before=await store.current(g);
    const action={type:'members' as const,period:'current' as const};
    await send(admin,action,true,'report',{memberReport:{roster,key:secret}});
    await send(admin,action,true,'report',{memberReport:{roster,key:secret}});
    const rows=(await store.pool.query('SELECT * FROM dastak_outbox WHERE group_id=$1 AND recipient_actor IS NOT NULL ORDER BY seq',[g])).rows;
    assert.equal(rows.length,1);assert.equal(rows[0].recipient_actor,admin);assert.ok(!rows[0].body.includes('عائشہ'));
    const text=decryptReport(rows[0].body,g,rows[0].message_id,admin,secret);
    assert.ok(text.includes('درود پاک: 10\n'));assert.ok(text.includes('درود پاک: +500\n'));assert.ok(!text.includes('درود پاک: 20\n'));
    const ack=(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[g,'report'])).rows[0].body;
    assert.ok(!ack.includes('درود پاک')&&!ack.includes('عائشہ'));
    assert.deepEqual((await store.current(g)).counts,before.counts);
    assert.equal((await store.current(g)).revision,before.revision);
    await send(admin,{type:'reset_request'},true,'reset');
    const token=(await store.current(g)).reset_token!;
    await send(admin,{type:'reset_confirm',token},true,'confirm');
    await send(admin,{type:'members',period:'last'},true,'archived-report',{memberReport:{roster,key:secret}});
    const past=(await store.pool.query("SELECT * FROM dastak_outbox WHERE group_id=$1 AND message_id='private_member_report:archived-report:0'",[g])).rows[0];
    assert.ok(decryptReport(past.body,g,past.message_id,admin,secret).includes('درود پاک: 10\n'));
    await send(admin,action,true,'new-week',{memberReport:{roster,key:secret}});
    const now=(await store.pool.query("SELECT * FROM dastak_outbox WHERE group_id=$1 AND message_id='private_member_report:new-week:0'",[g])).rows[0];
    assert.ok(!decryptReport(now.body,g,now.message_id,admin,secret).includes('درود پاک: 10\n'));
    await store.delivered(rows[0].seq);
    const cleared=(await store.pool.query('SELECT delivered_at,body FROM dastak_outbox WHERE seq=$1',[rows[0].seq])).rows[0];
    assert.ok(cleared.delivered_at);assert.equal(cleared.body,'');
  }finally{await store.pool.end();}
});

test('Readable member report: Surah ranges collapse, breaks stay exact, labels are clean',()=>{
  const counts:Record<string,number>={};
  for(let i=1;i<=114;i++)counts['surah_'+String(i).padStart(3,'0')]=1;
  counts.surah_067=2; // Mulk read once extra: the range must split around it.
  const report={members:[{key:'k1',name:'عائشہ',counts,reports:2,present:true},{key:'k2',name:'Ali',counts:{surah_017:4},reports:1,present:true}],unattributed:{},recorded:{},unknownNames:0};
  const out=renderMemberReport(report,[],5,new Date('2026-12-12T19:00:00Z'),new Date('2026-12-19T09:00:00Z')).join('\n');
  assert.ok(out.includes('سورۃ الفاتحہ تا التحریم (66 سورتیں): 1 بار'),out);
  assert.ok(out.includes('📖 سورۃ الملک: 2 بار'));
  assert.ok(out.includes('سورۃ القلم تا الناس (47 سورتیں): 1 بار'));
  assert.ok(out.includes('Ali* — 1 رپورٹ'));
  assert.ok(!/اسرئیل\d/u.test(out));
  assert.ok(out.split('\n').length<30);
  const full=renderMemberReport({...report,members:[{...report.members[0],counts:Object.fromEntries(Object.keys(counts).map(k=>[k,3]))}]},[],5,new Date(),new Date()).join('\n');
  assert.ok(full.includes('(تمام 114 سورتیں): 3 بار'));
});
test('Readable member report: many members still split into numbered parts within WhatsApp limits',()=>{
  const members=Array.from({length:120},(_,i)=>({key:'k'+i,name:'ممبر '+i,counts:{durood_pak:100+i,ayat_kursi:7},reports:1,present:true}));
  const pages=renderMemberReport({members,unattributed:{},recorded:{},unknownNames:0},[],5,new Date(),new Date());
  assert.ok(pages.length>1);
  assert.ok(pages.every(p=>p.length<=3600));
  assert.ok(pages.every((p,i)=>p.includes('حصہ '+(i+1)+'/'+pages.length)));
  assert.ok(pages.join('\n').includes('ممبر 119'));
});
