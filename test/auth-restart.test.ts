import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {authState,hasPairedIdentity} from '../src/auth.ts';
import type {Store} from '../src/db.ts';
// Mimic only the auth table; no secret or real WhatsApp identity is used.
function fakeStore(){let saved:string|undefined;return {pool:{async query(sql:string,args?:string[]){if(sql.startsWith('SELECT value'))return {rows:saved?[{value:saved}]:[]};if(sql.startsWith('INSERT INTO dastak_auth')||sql.startsWith('UPDATE dastak_auth')){saved=args?.[0];return {rows:[]};}throw Error('Unexpected query');}}} as unknown as Store;}
test('QR pair-success identity survives 515 restart even when registered flag remains false',async()=>{
  const store=fakeStore(),key=randomBytes(32);const a=await authState(store,key);
  a.state.creds.me={id:'100:5@s.whatsapp.net',name:'Test'};
  a.state.creds.account={accountSignatureKey:Buffer.alloc(32,3),deviceSignature:Buffer.alloc(64,4)};
  assert.equal(a.state.creds.registered,false);assert.equal(hasPairedIdentity(a.state.creds),true);
  await a.saveCreds();const b=await authState(store,key);
  assert.equal(b.state.creds.registered,false);assert.equal(hasPairedIdentity(b.state.creds),true);
  assert.deepEqual(b.state.creds.noiseKey,a.state.creds.noiseKey);assert.deepEqual(b.state.creds.account,a.state.creds.account);
});
test('Abandoned phone-number pairing placeholder is reset, not mistaken for a signed device',async()=>{
  const store=fakeStore(),key=randomBytes(32);const a=await authState(store,key);
  a.state.creds.me={id:'100@s.whatsapp.net',name:'~'};a.state.creds.pairingCode='TESTCODE';await a.saveCreds();
  const b=await authState(store,key);assert.equal(b.state.creds.me,undefined);assert.equal(b.state.creds.pairingCode,undefined);assert.notDeepEqual(b.state.creds.noiseKey,a.state.creds.noiseKey);
});
