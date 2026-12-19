import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {BufferJSON,initAuthCreds,proto,type AuthenticationState,type SignalKeyStore,type SignalDataTypeMap} from '@whiskeysockets/baileys';
import type {Store} from './db.ts';
export function encryptionKey(raw:string):Buffer{
  const key=Buffer.from(raw,'base64');if(key.length!==32)throw Error('AUTH_ENCRYPTION_KEY must be base64-encoded 32 bytes');return key;
}
export function seal(value:unknown,key:Buffer,context:string):string{
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(value,BufferJSON.replacer),'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),encrypted].map(b=>b.toString('base64')).join('.');
}
export function unseal<T>(value:string,key:Buffer,context:string):T{
  const [iv,tag,body]=value.split('.').map(s=>Buffer.from(s,'base64'));
  const d=createDecipheriv('aes-256-gcm',key,iv);d.setAAD(Buffer.from(context));d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(body),d.final()]).toString('utf8'),BufferJSON.reviver) as T;
}
// Baileys' QR pair-success supplies a signed account identity and the
// device JID, but does not necessarily set the legacy registered flag.
export function hasPairedIdentity(creds:AuthenticationState['creds']):boolean{
  return Boolean(creds.me?.id&&creds.account?.accountSignatureKey?.length&&creds.account?.deviceSignature?.length);
}
export async function authState(store:Store,key:Buffer):Promise<{state:AuthenticationState;saveCreds:()=>Promise<void>}>{
  const context=(k:string,id:string)=>JSON.stringify([k,id]);
  const fromRow=<T,>(kind:string,id:string,val:string):T=>{
    const data=unseal<T>(val,key,context(kind,id));
    return kind==='app-state-sync-key'?proto.Message.AppStateSyncKeyData.fromObject(data as object) as T:data;
  };
  const row=(await store.pool.query("SELECT value FROM dastak_auth WHERE kind='creds' AND key_id='account'")).rows[0];
  let creds=row?unseal<AuthenticationState['creds']>(row.value,key,context('creds','account')):initAuthCreds();
  console.log('WhatsApp auth metadata: signedIdentity='+hasPairedIdentity(creds)+', registeredFlag='+Boolean(creds.registered)+', hasAccountId='+Boolean(creds.me)+', stored='+Boolean(row));
  // Reset only abandoned phone-number pairing placeholders. Preserve signed
  // QR identities across the expected 515 restart even if registered=false.
  if(row&&!hasPairedIdentity(creds)&&Boolean(creds.me||creds.pairingCode)){
    creds=initAuthCreds();
    await store.pool.query("UPDATE dastak_auth SET value=$1 WHERE kind='creds' AND key_id='account'",[seal(creds,key,context('creds','account'))]);
    console.log('Cleared abandoned pairing placeholder; signed sessions preserved.');
  }
  const keys:SignalKeyStore={
    async get<T extends keyof SignalDataTypeMap>(type:T,ids:string[]){
      const result:Record<string,SignalDataTypeMap[T]>={};
      if(!ids.length)return result;
      const rows=(await store.pool.query('SELECT key_id,value FROM dastak_auth WHERE kind=$1 AND key_id=ANY($2::text[])',[type,ids])).rows;
      for(const r of rows)result[r.key_id]=fromRow<SignalDataTypeMap[T]>(type,r.key_id,r.value);
      return result;
    },
    async set(data){
      await store.tx(async c=>{
        for(const [kind,items] of Object.entries(data))for(const [id,value] of Object.entries(items||{})){
          if(value===null||value===undefined)await c.query('DELETE FROM dastak_auth WHERE kind=$1 AND key_id=$2',[kind,id]);
          else await c.query('INSERT INTO dastak_auth VALUES($1,$2,$3) ON CONFLICT(kind,key_id) DO UPDATE SET value=EXCLUDED.value',[kind,id,seal(value,key,context(kind,id))]);
        }
      });
    },
    async *list<T extends keyof SignalDataTypeMap>(type:T){
      const rows=(await store.pool.query('SELECT key_id,value FROM dastak_auth WHERE kind=$1',[type])).rows;
      for(const r of rows)yield [r.key_id,fromRow<SignalDataTypeMap[T]>(type,r.key_id,r.value)] as const;
    },
    async *listIds<T extends keyof SignalDataTypeMap>(type:T){
      const rows=(await store.pool.query('SELECT key_id FROM dastak_auth WHERE kind=$1',[type])).rows;
      for(const r of rows)yield r.key_id;
    }
  };
  return {state:{creds,keys},saveCreds:async()=>{
    await store.pool.query("INSERT INTO dastak_auth VALUES('creds','account',$1) ON CONFLICT(kind,key_id) DO UPDATE SET value=EXCLUDED.value",[seal(creds,key,context('creds','account'))]);
  }};
}
