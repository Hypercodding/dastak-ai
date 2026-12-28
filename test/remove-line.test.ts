import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/db.ts';
import {zeroCounts,render} from '../src/catalog.ts';
import {command} from '../src/commands.ts';
const url=process.env.TEST_DATABASE_URL;
test('PostgreSQL v1.1.36: /remove hides «یا محیی=0» and «یا مجیبو=0»; a line comes back only when read again',{skip:!url},async()=>{
  const store=new Store(url!),group='rm-'+randomBytes(8).toString('hex');
  try{
    await store.init();
    const body=async(id:string)=>(await store.pool.query('SELECT body FROM dastak_outbox WHERE group_id=$1 AND message_id=$2',[group,id])).rows[0]?.body as string;
    const list=async()=>{const s=await store.current(group);return render(s.counts,s.custom_items);};
    await store.record({group,id:'seed',actor:'admin',admin:true,action:{type:'seed',counts:zeroCounts()}});
    await store.record({group,id:'a',actor:'amy',admin:false,action:{type:'add',updates:[],newItems:[{label:'یا محیی',sourceName:'یا محیی',count:1},{label:'یا مجیبو',sourceName:'یا مجیبو',count:1},{label:'یا وہاب',sourceName:'یا وہاب',count:9}]}});
    await store.record({group,id:'d',actor:'amy',admin:false,action:{type:'delete',target:'a',version:Date.now()}});
    assert.match(await list(),/یا محیی=0/u);assert.match(await list(),/یا مجیبو=0/u);
    await store.record({group,id:'r0',actor:'bob',admin:false,action:command('/remove یا محیی') as any});
    assert.match(await list(),/یا محیی=0/u,'members cannot remove');
    await store.record({group,id:'r1',actor:'admin',admin:true,action:command('/remove یا محیی، یا مجیبو') as any});
    assert.doesNotMatch(await list(),/یا محیی|یا مجیبو/u);assert.match(await list(),/یا وہاب=0/u,'other lines stay');
    assert.match(await body('r1'),/یا محیی/u);assert.match(await body('r1'),/یا مجیبو/u);
    await store.record({group,id:'r2',actor:'admin',admin:true,action:command('/remove درود پاک') as any});
    assert.match(await body('r2'),/مستقل فہرست/u,'the fixed list cannot be removed');
    await store.record({group,id:'r3',actor:'admin',admin:true,action:command('/remove یا محیی') as any});
    assert.match(await body('r3'),/پہلے ہی/u);
    // Read again: that line comes back, the other stays removed.
    await store.record({group,id:'b',actor:'amy',admin:false,action:{type:'add',updates:[],newItems:[{label:'یا محیی',sourceName:'یا محیی',count:3}]}});
    assert.match(await list(),/یا محیی=3/u);assert.doesNotMatch(await list(),/یا مجیبو/u);
    // A /reset keeps removed lines removed.
    await store.record({group,id:'x1',actor:'admin',admin:true,action:{type:'reset_request'}});
    await store.record({group,id:'x2',actor:'admin',admin:true,action:{type:'reset_confirm',token:(await store.current(group)).reset_token!}});
    assert.doesNotMatch(await list(),/یا مجیبو/u);
  }finally{await store.pool.end();}
});
