import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,type Action} from '../src/db.ts';
import {sampleCounts,zeroCounts} from '../src/catalog.ts';
import {authState,hasPairedIdentity} from '../src/auth.ts';
import {randomBytes} from 'node:crypto';
const url=process.env.TEST_DATABASE_URL;
test('PostgreSQL: seed, admin enforcement, atomic concurrent increments, deduplication, undo, reset archive, outbox, auth', {skip:!url},async()=>{
  const store=new Store(url!);
  const group='test-'+randomBytes(8).toString('hex');
  let n=0;
  const send=(action:Action,admin=false,id='m'+(++n),actor='a')=>store.record({group,id,actor,admin,action});
  try{
    await store.init();
    await send({type:'template'});
    assert.equal((await store.pending(group))?.body,'یہ کمانڈ صرف گروپ ایڈمن استعمال کر سکتے ہیں۔');
    await send({type:'template'},true);
    await send({type:'seed',counts:sampleCounts()});
    assert.equal((await store.current(group)).seeded,false);
    await send({type:'seed',counts:sampleCounts()},true);
    assert.equal((await store.current(group)).counts.durood_pak,458671);
    await send({type:'add',updates:[{id:'durood_pak',count:500}]},false,'dup');
    await send({type:'add',updates:[{id:'durood_pak',count:500}]},false,'dup');
    await Promise.all(Array.from({length:10},()=>send({type:'add',updates:[{id:'durood_pak',count:1}]})));
    assert.equal((await store.current(group)).counts.durood_pak,459181);
    await send({type:'set',id:'durood_pak',count:20},false);
    assert.equal((await store.current(group)).counts.durood_pak,459181);
    await send({type:'add',updates:[{id:'allah',count:10}]},false,'undoable');
    await send({type:'undo',target:'undoable'},true);
    assert.equal((await store.current(group)).counts.allah,1299);
    await send({type:'add',updates:[],newItems:[{label:'استغفار',sourceName:'astaghfar',count:100}]},false,'custom-first');
    const custom=(await store.current(group)).custom_items;assert.equal(custom.length,1);const customId=custom[0].id;
    assert.equal((await store.current(group)).counts[customId],100);
    await send({type:'add',updates:[],newItems:[{label:'استغفار',sourceName:'istighfar',count:50}]});
    assert.equal((await store.current(group)).counts[customId],150);
    await send({type:'reset_request'},true);
    const oldToken=(await store.current(group)).reset_token!;
    // v1.1.13: a member's report between /reset and /reset CODE no longer cancels
    // the reset; it is archived with the week being closed and the admin is told.
    const yaseenBefore=(await store.current(group)).counts.surah_036 as number;
    await send({type:'add',updates:[{id:'surah_036',count:1}]});
    await send({type:'reset_confirm',token:oldToken},true);
    assert.equal((await store.current(group)).period,2);
    const archived=(await store.pool.query('SELECT counts FROM dastak_archive WHERE group_id=$1 AND period=1',[group])).rows[0].counts;
    assert.equal(archived.surah_036,yaseenBefore+1);
    assert.match((await store.pool.query("SELECT body FROM dastak_outbox WHERE group_id=$1 ORDER BY seq DESC LIMIT 1",[group])).rows[0].body,/1 اندراجات/u);
    await send({type:'reset_confirm',token:oldToken},true);
    assert.equal((await store.current(group)).period,2,'a used reset code cannot be reused');
    await send({type:'reset_request'},true);
    const token=(await store.current(group)).reset_token!;
    await send({type:'reset_confirm',token},true,'wrong','different-admin');
    assert.equal((await store.current(group)).period,2);
    await send({type:'reset_confirm',token},true);
    assert.equal((await store.current(group)).period,3);
    assert.deepEqual((await store.current(group)).counts,zeroCounts((await store.current(group)).custom_items));
    assert.equal((await store.current(group)).counts[customId],0);
    assert.equal((await store.current(group)).custom_items.length,1);
    const archive=(await store.pool.query('SELECT counts,custom_items FROM dastak_archive WHERE group_id=$1 AND period=1',[group])).rows[0];
    assert.equal(archive.counts.durood_pak,459181);
    assert.equal(archive.counts.surah_036,6);
    assert.equal(archive.counts[customId],150);assert.equal(archive.custom_items[0].label,'استغفار');
    await send({type:'reset_confirm',token},true);
    assert.equal((await store.current(group)).period,3);
    const out=await store.pending(group);assert.ok(out);
    await store.delivered(out!.seq);
    assert.notEqual((await store.pending(group))?.seq,out!.seq);
    const key=randomBytes(32);
    // Only run with an isolated test database; this table contains the test session.
    await store.pool.query('DELETE FROM dastak_auth');
    const auth=await authState(store,key);
    auth.state.creds.me={id:'100@s.whatsapp.net',name:'~'};
    auth.state.creds.pairingCode='TESTCODE';
    await auth.saveCreds();
    const pending=await authState(store,key);
    assert.notDeepEqual(pending.state.creds.noiseKey,auth.state.creds.noiseKey);
    pending.state.creds.registered=false;
    pending.state.creds.me={id:'100:1@s.whatsapp.net',name:'Test'};
    pending.state.creds.account={accountSignatureKey:Buffer.alloc(32,1),deviceSignature:Buffer.alloc(64,2)};
    assert.equal(hasPairedIdentity(pending.state.creds),true);
    await pending.saveCreds();
    const authAgain=await authState(store,key);
    assert.deepEqual(authAgain.state.creds.noiseKey,pending.state.creds.noiseKey);
    await assert.rejects(()=>authState(store,randomBytes(32)));
  }finally{await store.pool.end();}
});

test('PostgreSQL inbox: 50 simultaneous distinct messages, one duplicate, replay after commit', {skip:!url},async()=>{
  const store=new Store(url!);
  const group='inbox-test-'+randomBytes(8).toString('hex');
  try{
    await store.init();await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    const incoming=Array.from({length:50},(_,i)=>({id:'report-'+i,payload:'test-payload-'+i,delivery:'notify' as const,receivedAt:Date.now()}));
    const claimed=await Promise.all([...incoming,incoming[0]].map(m=>store.queueMessages(group,[m])));
    assert.equal(claimed.reduce((a,b)=>a+b,0),50);
    const initial=await store.nextInbox(group);assert.ok(initial);
    let row=initial;
    for(let i=0;i<50;i++){
      assert.ok(row);
      await store.record({group,id:row.message_id,actor:'reader-'+i,admin:false,action:{type:'add',updates:[{id:'surah_001',count:1}]}});
      // Simulate crash before deletion, and replay the same event ID.
      await store.record({group,id:row.message_id,actor:'reader-'+i,admin:false,action:{type:'add',updates:[{id:'surah_001',count:1}]}});
      await store.finishInbox(group,row.seq);
      row=(await store.nextInbox(group))!;
    }
    assert.equal((await store.current(group)).counts.surah_001,50);
    assert.equal(await store.nextInbox(group),undefined);
    assert.equal(await store.queueMessages(group,[incoming[0]]),0);
  }finally{await store.pool.end();}
});

test('PostgreSQL edit reconciliation: original actor, latest version, other reports, admin override and reset boundaries',{skip:!url},async()=>{
 const store=new Store(url!),group='edit-test-'+randomBytes(8).toString('hex');
 try{
  await store.init();await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
  await store.record({group,id:'original',actor:'alice',admin:false,action:{type:'add',updates:[{id:'surah_001',count:100}]}});
  await store.record({group,id:'other',actor:'bob',admin:false,action:{type:'add',updates:[{id:'surah_001',count:5}]}});
  const edit=(id:string,actor:string,version:number,count:number)=>store.record({group,id,actor,admin:false,action:{type:'edit',target:'original',version,updates:[{id:'surah_001',count}]}});
  await edit('edit1','alice',1000,10);assert.equal((await store.current(group)).counts.surah_001,15);
  await edit('edit1','alice',1000,10);assert.equal((await store.current(group)).counts.surah_001,15);
  await edit('bad','bob',2000,99);assert.equal((await store.current(group)).counts.surah_001,15);
  await edit('edit2','alice',3000,20);assert.equal((await store.current(group)).counts.surah_001,25);
  await edit('stale','alice',2000,10);assert.equal((await store.current(group)).counts.surah_001,25);
  await store.record({group,id:'absolute',actor:'admin',admin:true,action:{type:'set',id:'surah_001',count:60}});
  await edit('after-set','alice',4000,10);assert.equal((await store.current(group)).counts.surah_001,60);
 }finally{await store.pool.end();}
});

test('PostgreSQL delete: exact current contribution, duplicate revoke, late edit, revoke before original',{skip:!url},async()=>{
 const store=new Store(url!),group='delete-test-'+randomBytes(8).toString('hex');
 try{
  await store.init();await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
  await store.record({group,id:'original',actor:'alice',admin:false,action:{type:'add',updates:[{id:'surah_001',count:100}]}});
  await store.record({group,id:'other',actor:'bob',admin:false,action:{type:'add',updates:[{id:'surah_001',count:5}]}});
  await store.record({group,id:'edit',actor:'alice',admin:false,action:{type:'edit',target:'original',version:1000,updates:[{id:'surah_001',count:10}]}});
  const del=(id:string,target:string,actor='alice')=>store.record({group,id,actor,admin:false,action:{type:'delete',target,version:2000}});
  await del('wrong-user','original','bob');assert.equal((await store.current(group)).counts.surah_001,15);
  await del('revoke','original');assert.equal((await store.current(group)).counts.surah_001,5);
  await del('revoke','original');await del('repeat-revoke','original');assert.equal((await store.current(group)).counts.surah_001,5);
  await store.record({group,id:'late-edit',actor:'alice',admin:false,action:{type:'edit',target:'original',version:3000,updates:[{id:'surah_001',count:10}]}});
  assert.equal((await store.current(group)).counts.surah_001,5);
  await del('early-revoke','late-original');
  await store.record({group,id:'late-original',actor:'alice',admin:false,action:{type:'add',updates:[{id:'surah_001',count:10}]}});
  assert.equal((await store.current(group)).counts.surah_001,5);
 }finally{await store.pool.end();}
});

test('PostgreSQL voice clarification: actor binding, one-time linked answer, edit/delete and expiry',{skip:!url},async()=>{
  const store=new Store(url!),group='voice-test-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    const send=(id:string,actor:string,action:import('../src/db.ts').Action,boundaryAt?:number)=>store.record({group,id,actor,admin:actor==='admin',action,boundaryAt});
    const total=async()=>(await store.current(group)).counts.talbiyah;
    const pending={type:'voice_pending' as const,candidate:{id:'talbiyah'}};
    await send('seed','admin',{type:'seed',counts:zeroCounts()});
    await send('voice','alice',pending);
    await send('other-number','bob',{type:'voice_confirm',count:999});assert.equal(await total(),0);
    await send('answer','alice',{type:'voice_confirm',count:100});assert.equal(await total(),100);
    await send('answer','alice',{type:'voice_confirm',count:100});
    await send('another-number','alice',{type:'voice_confirm',count:100});assert.equal(await total(),100);
    await send('other-report','bob',{type:'add',updates:[{id:'talbiyah',count:5}]});
    await send('edit-number','alice',{type:'edit',target:'answer',version:Date.now(),updates:[],numericCount:10});assert.equal(await total(),15);
    await send('delete-voice','alice',{type:'delete',target:'voice',version:Date.now()});assert.equal(await total(),5);
    await send('delete-answer','alice',{type:'delete',target:'answer',version:Date.now()});assert.equal(await total(),5);
    await send('pending2','alice',pending);
    await send('remove-pending','alice',{type:'delete',target:'pending2',version:Date.now()});
    await send('late-answer','alice',{type:'voice_confirm',count:50});assert.equal(await total(),5);
    // v1.1.13: the five minutes run from when the bot asks. Simulate an old question.
    await send('expired','alice',pending);
    await store.pool.query("UPDATE dastak_events SET pending_until=now()-interval '1 minute' WHERE group_id=$1 AND message_id='expired'",[group]);
    await send('expired-answer','alice',{type:'voice_confirm',count:88});assert.equal(await total(),5);
    assert.match((await store.pool.query("SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id='expired-answer'",[group])).rows[0].body,/وقت/u);
    await send('expired-again','alice',{type:'voice_confirm',count:88});
    assert.equal((await store.pool.query("SELECT count(*)::int AS n FROM dastak_outbox WHERE group_id=$1 AND message_id='expired-again'",[group])).rows[0].n,0,'the expiry is explained once');
    await send('revoke-early','alice',{type:'delete',target:'voice-late',version:Date.now()});
    await send('voice-late','alice',pending);
    await send('answer-after-revoke','alice',{type:'voice_confirm',count:10});assert.equal(await total(),5);
  }finally{await store.pool.end();}
});
