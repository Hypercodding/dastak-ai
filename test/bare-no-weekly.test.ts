import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/db.ts';
import {zeroCounts} from '../src/catalog.ts';
const url=process.env.TEST_DATABASE_URL;
test('PostgreSQL v1.1.26: a bare number with no weekly zikr is asked about, and can still be edited into a report',{skip:!url},async()=>{
  const store=new Store(url!),group='noweek-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    await store.record({group,id:'n',actor:'amy',admin:false,action:{type:'voice_confirm',count:512,noWeekly:true}});
    const body=(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[group,'n'])).rows[0]?.body;
    assert.match(body,/512/u);assert.match(body,/کس ذکر/u);
    await store.record({group,id:'e',actor:'amy',admin:false,action:{type:'edit',target:'n',version:Date.now(),updates:[{id:'durood_pak',count:512}]}});
    assert.equal((await store.current(group)).counts.durood_pak,512,'editing it to «درود پاک 512» counts it');
    await store.record({group,id:'r1',actor:'admin',admin:true,action:{type:'reset_request'}});
    const token=(await store.current(group)).reset_token!;
    await store.record({group,id:'r2',actor:'admin',admin:true,action:{type:'reset_confirm',token}});
    const reset=(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[group,'r2'])).rows[0]?.body;
    assert.match(reset,/\/zikr/u,'reset reminds the admin to set the new week\'s zikr');
  }finally{await store.pool.end();}
});
