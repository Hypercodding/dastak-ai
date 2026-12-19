import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
const url=process.env.DATABASE_URL;
if(!url)throw Error('DATABASE_URL required');
const output=resolve(process.argv[2]||('backups/dastak-'+new Date().toISOString().replace(/[:.]/g,'-')+'.dump'));
await mkdir(dirname(output),{recursive:true,mode:0o700});
// Do not put the connection URL into command-line arguments or logs.
const parsed=new URL(url);
const env={...process.env,PGHOST:parsed.hostname,PGPORT:parsed.port||'5432',PGUSER:decodeURIComponent(parsed.username),PGPASSWORD:decodeURIComponent(parsed.password),PGDATABASE:decodeURIComponent(parsed.pathname.slice(1)),PGSSLMODE:parsed.searchParams.get('sslmode')||'prefer'};
await new Promise<void>((resolve,reject)=>{
  const child=spawn('pg_dump',['--format=custom','--file',output],{env,stdio:['ignore','ignore','inherit']});
  child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error('pg_dump failed')));
});
console.log('Backup saved:',output);
