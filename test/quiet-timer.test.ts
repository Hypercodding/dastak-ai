import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/db.ts';
import {zeroCounts} from '../src/catalog.ts';
import {command} from '../src/commands.ts';
import {parseAutoSpec,autoDue} from '../src/auto-total.ts';
const url=process.env.TEST_DATABASE_URL;
const at=(iso:string)=>new Date(iso);

test('v1.1.23 /timer parsing',()=>{
  assert.deepEqual(parseAutoSpec('9pm'),{kind:'daily',times:[21*60]});
  assert.deepEqual(parseAutoSpec('21:00'),{kind:'daily',times:[21*60]});
  assert.deepEqual(parseAutoSpec('9am,9:30 pm'),{kind:'daily',times:[9*60,21*60+30]});
  assert.deepEqual(parseAutoSpec('6h'),{kind:'every',hours:6});
  assert.deepEqual(parseAutoSpec('ہر 6 گھنٹے بعد'),{kind:'every',hours:6});
  assert.equal(parseAutoSpec('25:00'),null);assert.equal(parseAutoSpec('kal'),null);assert.equal(parseAutoSpec('0h'),null);
  assert.deepEqual(command('/timer off'),{type:'timer_set',spec:null});
  assert.deepEqual(command('/timer'),{type:'timer_show'});
  assert.equal(command('/timer abc').type,'reply');
  assert.deepEqual(command('/replies on'),{type:'replies',on:true});
});
test('v1.1.23 timer due times (Pakistan time)',()=>{
  const daily=parseAutoSpec('9pm')!; // 21:00 PKT = 16:00 UTC
  const set=at('2026-12-22T05:00:00Z');
  assert.equal(autoDue(daily,set,null,at('2026-12-22T15:59:00Z')),false);
  assert.equal(autoDue(daily,set,null,at('2026-12-22T16:00:30Z')),true);
  assert.equal(autoDue(daily,set,at('2026-12-22T16:00:30Z'),at('2026-12-22T16:10:00Z')),false,'once per slot');
  assert.equal(autoDue(daily,set,at('2026-12-22T16:00:30Z'),at('2026-12-23T16:00:10Z')),true,'next day');
  assert.equal(autoDue(daily,at('2026-12-22T17:00:00Z'),null,at('2026-12-22T17:01:00Z')),false,'setting it after 9pm waits for tomorrow');
  assert.equal(autoDue(daily,set,null,at('2026-12-22T19:30:00Z')),false,'a total hours late is skipped');
  const every=parseAutoSpec('6h')!;
  assert.equal(autoDue(every,set,null,at('2026-12-22T10:59:00Z')),false);
  assert.equal(autoDue(every,set,null,at('2026-12-22T11:00:20Z')),true);
});
test('PostgreSQL v1.1.23: quiet adds, lists added, scheduled total only when counts changed',{skip:!url},async()=>{
  const store=new Store(url!),group='quiet-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    const outbox=async()=>(await store.pool.query('SELECT message_id,body FROM dastak_outbox WHERE group_id=$1 ORDER BY seq',[group])).rows as {message_id:string;body:string}[];
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    const before=(await outbox()).length;
    await store.record({group,id:'r1',actor:'bob',admin:false,action:{type:'add',updates:[{id:'durood_pak',count:500}]}});
    await store.record({group,id:'r2',actor:'amy',admin:false,action:{type:'add',updates:[{id:'durood_pak',count:100},{id:'surah_112',count:3}]}});
    assert.equal((await outbox()).length,before,'no reply to member readings');
    assert.equal((await store.current(group)).counts.durood_pak,600);
    await store.record({group,id:'s1',actor:'admin',admin:true,action:{type:'set',id:'durood_pak',count:700}});
    assert.equal((await outbox()).length,before+1,'admin corrections still answered');
    await store.record({group,id:'t0',actor:'bob',admin:false,action:{type:'timer_set',spec:parseAutoSpec('6h')}});
    assert.equal((await store.current(group)).auto_total??null,null,'members cannot set the timer');
    await store.record({group,id:'t1',actor:'admin',admin:true,action:{type:'timer_set',spec:parseAutoSpec('6h')}});
    await store.pool.query("UPDATE dastak_state SET auto_anchor=now()-interval '6 hours 1 minute' WHERE group_id=$1",[group]);
    assert.equal(await store.autoTotal(group),true);
    const sent=(await outbox()).filter(r=>r.message_id.startsWith('auto:'));
    assert.equal(sent.length,1);assert.match(sent[0].body,/درود پاک/u);
    assert.equal(await store.autoTotal(group),false,'not twice for one slot');
    await store.pool.query("UPDATE dastak_state SET auto_anchor=auto_anchor-interval '6 hours',auto_last=auto_last-interval '6 hours' WHERE group_id=$1",[group]);
    assert.equal(await store.autoTotal(group),false,'nothing changed since the last total: skipped');
    assert.equal((await outbox()).filter(r=>r.message_id.startsWith('auto:')).length,1);
    assert.ok((await store.current(group)).auto_last!.getTime()>Date.now()-60_000,'the skipped slot still counts as handled');
    await store.record({group,id:'r3',actor:'bob',admin:false,action:{type:'add',updates:[{id:'durood_pak',count:1}]}});
    await store.pool.query("UPDATE dastak_state SET auto_anchor=auto_anchor-interval '6 hours',auto_last=auto_last-interval '6 hours' WHERE group_id=$1",[group]);
    assert.equal(await store.autoTotal(group),true,'counts changed: sent');
    await store.record({group,id:'q',actor:'admin',admin:true,action:{type:'replies',on:true}});
    await store.record({group,id:'r4',actor:'bob',admin:false,action:{type:'add',updates:[{id:'durood_pak',count:1}]}});
    assert.ok((await outbox()).some(r=>r.message_id==='r4'),'replies can be turned back on');
  }finally{await store.pool.end();}
});
