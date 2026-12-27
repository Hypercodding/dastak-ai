import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/db.ts';
import {zeroCounts} from '../src/catalog.ts';
import {parseAutoSpec} from '../src/auto-total.ts';
const url=process.env.TEST_DATABASE_URL;
test('PostgreSQL v1.1.34: every full total is followed by the week\'s zikr in its own message',{skip:!url},async()=>{
  const store=new Store(url!),group='wt-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    const out=async()=>(await store.pool.query('SELECT message_id,body FROM dastak_outbox WHERE group_id=$1 ORDER BY seq',[group])).rows as {message_id:string;body:string}[];
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    // No weekly zikr: only the full total.
    await store.record({group,id:'t0',actor:'admin',admin:true,action:{type:'total'}});
    assert.deepEqual((await out()).filter(r=>r.message_id.startsWith('t0')).map(r=>r.message_id),['t0']);
    await store.record({group,id:'z',actor:'admin',admin:true,action:{type:'weekly_set',label:'آیت کریمہ'}});
    await store.record({group,id:'a1',actor:'amy',admin:false,action:{type:'add',updates:[{id:'ayat_karima',count:3200},{id:'durood_pak',count:5}]}});
    await store.record({group,id:'t1',actor:'admin',admin:true,action:{type:'total'}});
    const rows=(await out()).filter(r=>r.message_id.startsWith('t1'));
    assert.deepEqual(rows.map(r=>r.message_id),['t1','t1:weekly'],'full total first, then the week\'s zikr');
    assert.match(rows[1].body,/اس ہفتے کا ذکر/u);assert.match(rows[1].body,/آیت کریمہ: \*3,?200\*/u);
    // The timer sends both too.
    await store.record({group,id:'tm',actor:'admin',admin:true,action:{type:'timer_set',spec:parseAutoSpec('6h')}});
    await store.pool.query("UPDATE dastak_state SET auto_anchor=now()-interval '6 hours 1 minute' WHERE group_id=$1",[group]);
    assert.equal(await store.autoTotal(group),true);
    const auto=(await out()).filter(r=>r.message_id.startsWith('auto:'));
    assert.equal(auto.length,2);assert.ok(auto[1].message_id.endsWith(':weekly'));assert.match(auto[1].body,/3,?200/u);
    // A member's /total within 2 minutes gets the short notice only, no extra message.
    await store.record({group,id:'t2',actor:'bob',admin:false,action:{type:'total'}});
    assert.deepEqual((await out()).filter(r=>r.message_id.startsWith('t2')).map(r=>r.message_id),['t2']);
  }finally{await store.pool.end();}
});
