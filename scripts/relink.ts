import {Store} from '../src/db.ts';
const url=process.env.DATABASE_URL;
if(!url||!process.argv.includes('--confirm'))throw Error('Stop the running worker, unlink the dedicated account in WhatsApp, then run with --confirm.');
const store=new Store(url);
try{
  await store.init();
  await store.tx(async c=>{
    const lock=(await c.query('SELECT pg_try_advisory_xact_lock(1729310101) AS locked')).rows[0];
    if(!lock.locked)throw Error('Worker is running; stop it first.');
    await c.query('DELETE FROM dastak_auth');
  });
  console.log('Encrypted WhatsApp session cleared. Weekly records are unchanged. Restart in discovery mode to pair.');
}finally{await store.pool.end();}
