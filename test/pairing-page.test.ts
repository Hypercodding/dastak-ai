import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {pairingPage} from '../src/pairing-page.ts';
import type {AddressInfo} from 'node:net';
test('Pairing page QR requires a strong bearer key, updates, and never exposes QR after connection',async()=>{
  const key='a'.repeat(64),p=pairingPage(key,Date.now()+60000,0);
  await once(p.server,'listening');const url='http://127.0.0.1:'+(p.server.address() as AddressInfo).port;
  try{
    assert.equal((await fetch(url)).status,200);
    assert.equal((await fetch(url+'/?utm_source=chatgpt.com')).status,200);
    p.update('scan','test-only QR payload');
    assert.equal((await fetch(url+'/api/pairing')).status,401);
    assert.equal((await fetch(url+'/api/pairing',{headers:{Authorization:'Bearer wrong'}})).status,401);
    const get=()=>fetch(url+'/api/pairing',{headers:{Authorization:'Bearer '+key}});
    const response=await get();assert.equal(response.headers.get('cache-control'),'no-store, max-age=0');
    const data=await response.json();assert.equal(data.state,'scan');assert.match(data.svg,/^<svg/);
    p.update('reconnecting');assert.equal((await (await get()).json()).svg,undefined);
    p.update('connected');p.update('scan','should never appear');assert.deepEqual(await (await get()).json(),{state:'connected'});
  }finally{p.server.close();}
});
