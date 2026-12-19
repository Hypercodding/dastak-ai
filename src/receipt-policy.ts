// WhatsApp sends offline-delivery upserts as "append". History import stays disabled.
// Only recover recent reports in the seeded week; never replay administrative commands.
export const RECOVERY_WINDOW_MS=30*60_000;
export function acceptReceipt(type:string, timestampMs:number, receivedAt:number, startedAt:number|undefined, text:string){
  if(type!=='notify'&&type!=='append')return false;
  if(timestampMs>receivedAt+60_000)return false;
  if(startedAt!==undefined&&timestampMs>0&&timestampMs<startedAt-1000)return false;
  if(type==='notify')return true;
  if(startedAt===undefined||!Number.isFinite(timestampMs)||timestampMs<=0||timestampMs<receivedAt-RECOVERY_WINDOW_MS)return false;
  const raw=text.trim();
  return !raw.startsWith('/')||/^\/add\s+/iu.test(raw);
}

// Seed/reset time reflects the confirmation's place in the incoming FIFO, not
// a potentially much later database commit after a voice/API backlog.
export function weekBoundary(timestampMs:number,receivedAt:number){
  if(Number.isFinite(timestampMs)&&timestampMs>0&&timestampMs<=receivedAt+60_000&&timestampMs>=receivedAt-RECOVERY_WINDOW_MS)return Math.min(timestampMs,receivedAt);
  return receivedAt;
}
