import {jidNormalizedUser,type GroupParticipant} from '@whiskeysockets/baileys';
import {cleanName,type MemberIdentity} from './member-reports.ts';

export type HashActor=(jid:string)=>string;
const directJid=(id:string|undefined|null)=>id?jidNormalizedUser(id):'';
const validDirectJid=(jid:string)=>/^\d+@(?:lid|s\.whatsapp\.net)$/u.test(jid);
export function memberJids(member:GroupParticipant):string[]{
  return [...new Set([member.id,member.lid,member.phoneNumber].map(directJid).filter(validDirectJid))];
}
export function isGroupAdmin(member:GroupParticipant){
  return member.admin==='admin'||member.admin==='superadmin'||member.isAdmin===true||member.isSuperAdmin===true;
}
export function rosterMember(member:GroupParticipant,hash:HashActor):MemberIdentity|null{
  const ids=memberJids(member);
  if(!ids.length)return null;
  const phone=ids.find(id=>id.endsWith('@s.whatsapp.net'));
  return {actor:hash(ids[0]),aliases:ids.map(hash),name:cleanName(member.name||member.notify||member.verifiedName),lastFour:phone?.split('@')[0].slice(-4)};
}
// Resolve from fresh, authenticated metadata, not user-supplied numbers or
// display names. An ambiguous match, deleted admin or group JID fails closed.
export function privateAdminDestination(participants:GroupParticipant[],actor:string,hash:HashActor):string|null{
  const matches=participants.filter(member=>memberJids(member).some(j=>hash(j)===actor));
  if(matches.length!==1||!isGroupAdmin(matches[0]))return null;
  const ids=memberJids(matches[0]);
  return ids.find(j=>j.endsWith('@s.whatsapp.net'))||ids.find(j=>j.endsWith('@lid'))||null;
}
