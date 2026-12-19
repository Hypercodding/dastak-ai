import {proto,normalizeMessageContent,type WAMessage,type WAMessageUpdate} from '@whiskeysockets/baileys';
import {createHash} from 'node:crypto';
import {seal,unseal} from './auth.ts';
import type {InboxInput,InboxRow} from './db.ts';
import {acceptReceipt} from './receipt-policy.ts';
const context=(group:string,id:string)=>JSON.stringify(['dastak-inbox',group,id]);
export function makeInboxInput(m:WAMessage,group:string,delivery:'notify'|'append',receivedAt:number,key:Buffer):InboxInput|null{
  const id=m.key.id;
  if(m.key.remoteJid!==group||!id||m.key.fromMe||!m.key.participant)return null;
  if(m.message?.editedMessage)return null;
  const content=normalizeMessageContent(m.message);
  if(!content||content.protocolMessage)return null;
  // An image caption ("درود پاک 500" on a counter screenshot) is a text report.
  const text=content.conversation||content.extendedTextMessage?.text||content.imageMessage?.caption||'';
  if(!text&&!content.audioMessage)return null;
  if(!acceptReceipt(delivery,Number(m.messageTimestamp||0)*1000,receivedAt,delivery==='append'?0:undefined,text))return null;
  const wire=Buffer.from(proto.WebMessageInfo.encode(m).finish()).toString('base64');
  // Preserve extra Baileys key fields (including participantAlt) outside protobuf.
  return {id,payload:seal({wire,key:m.key},key,context(group,id)),delivery,receivedAt};
}
export type EditMetadata={targetId:string;version:number;operation?:'delete'};
function revokeInput(target:string,actorKey:WAMessage['key'],group:string,receivedAt:number,version:number,key:Buffer,delivery:'notify'|'append'):InboxInput|null{
  if(actorKey.remoteJid!==group||actorKey.fromMe||!actorKey.participant||!target||!actorKey.id)return null;
  if(!acceptReceipt(delivery,version,receivedAt,delivery==='append'?0:undefined,''))return null;
  const id='delete_'+createHash('sha256').update(JSON.stringify([target,actorKey.id])).digest('hex');
  const m:WAMessage={key:{...actorKey,id},message:{conversation:'[deleted report]'},messageTimestamp:Math.floor(version/1000)};
  const wire=Buffer.from(proto.WebMessageInfo.encode(m).finish()).toString('base64');
  return {id,delivery,receivedAt,payload:seal({wire,key:m.key,edit:{targetId:target,version,operation:'delete'}},key,context(group,id))};
}
export function makeRevokeInboxInput(m:WAMessage,group:string,delivery:'notify'|'append',receivedAt:number,key:Buffer):InboxInput|null{
  const protocol=normalizeMessageContent(m.message)?.protocolMessage;
  if(protocol?.type!==proto.Message.ProtocolMessage.Type.REVOKE||!protocol.key?.id)return null;
  if(protocol.key.remoteJid&&protocol.key.remoteJid!==group)return null;
  return revokeInput(protocol.key.id,m.key,group,receivedAt,Number(m.messageTimestamp||0)*1000,key,delivery);
}
export function makeEditInboxInput(update:WAMessageUpdate,group:string,receivedAt:number,key:Buffer):InboxInput|null{
  const target=update.key.id;
  // Only the explicit WhatsApp REVOKE event means "delete for everyone".
  // Never turn a local chat deletion/history cleanup into a count correction.
  if(target&&update.update.message===null&&update.update.messageStubType===proto.WebMessageInfo.StubType.REVOKE&&update.update.key?.id){
    return revokeInput(target,update.update.key,group,receivedAt,Number(update.update.messageTimestamp||0)*1000||receivedAt,key,'notify');
  }
  const edited=update.update.message?.editedMessage?.message;
  if(!target||update.key.remoteJid!==group||update.key.fromMe||!update.key.participant||!edited)return null;
  const content=normalizeMessageContent(edited);const text=content?.conversation||content?.extendedTextMessage?.text||content?.imageMessage?.caption||'';
  if(!text||(text.trim().startsWith('/')&&!/^\/add\s+/iu.test(text.trim())))return null;
  const version=Number(update.update.messageTimestamp||0)*1000;
  if(!Number.isFinite(version)||version<=0||version>receivedAt+60000)return null;
  const id='edit_'+createHash('sha256').update(JSON.stringify([target,version,text])).digest('hex');
  const m:WAMessage={key:{...update.key,id},message:edited,messageTimestamp:Math.floor(version/1000)};
  const wire=Buffer.from(proto.WebMessageInfo.encode(m).finish()).toString('base64');
  return {id,delivery:'notify',receivedAt,payload:seal({wire,key:m.key,edit:{targetId:target,version}},key,context(group,id))};
}
function decodeWork(row:Pick<InboxRow,'message_id'|'payload'>,group:string,key:Buffer):{message:WAMessage;edit?:EditMetadata}{
  const stored=unseal<{wire:string;key:WAMessage['key'];edit?:EditMetadata}>(row.payload,key,context(group,row.message_id));
  if(stored.key.remoteJid!==group||stored.key.id!==row.message_id)throw Error('Inbox identity mismatch');
  const message:WAMessage={...proto.WebMessageInfo.decode(Buffer.from(stored.wire,'base64')),key:stored.key};
  return {message,edit:stored.edit};
}
export function decodeInbox(row:Pick<InboxRow,'message_id'|'payload'>,group:string,key:Buffer):WAMessage{
  return decodeWork(row,group,key).message;
}
// A persisted row is removed only after the application's idempotent event
// transaction has returned successfully. A later retry can safely repeat it.
export async function processInboxRow(row:InboxRow,group:string,key:Buffer,process:(m:WAMessage,delivery:InboxRow['delivery'],receivedAt:number,edit?:EditMetadata)=>Promise<void>,finish:(seq:string)=>Promise<void>){
  const work=decodeWork(row,group,key);
  await process(work.message,row.delivery,row.received_at.getTime(),work.edit);
  await finish(row.seq);
}
