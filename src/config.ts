export function config(){
  function required(name:string){const v=process.env[name]?.trim();if(!v)throw Error('Missing '+name);return v;}
  const group=process.env.DASTAK_GROUP_ID?.trim()||'';
  const discover=process.argv.includes('--groups')||process.env.DISCOVERY_MODE==='true';
  const basicTest=process.env.BASIC_TEST_MODE==='true';
  if(!discover&&!/^\d+(?:-\d+)?@g\.us$/.test(group))throw Error('Set DASTAK_GROUP_ID or enable DISCOVERY_MODE first');
  const phone=process.env.PAIRING_PHONE?.replace(/\D/g,'')||'';
  if(phone&&!/^\d{8,15}$/.test(phone))throw Error('PAIRING_PHONE must include country code');
  return {database:required('DATABASE_URL'),encryption:required('AUTH_ENCRYPTION_KEY'),openai:discover||basicTest?(process.env.OPENAI_API_KEY?.trim()||''):required('OPENAI_API_KEY'),group,discover,basicTest,phone,model:process.env.OPENAI_MODEL||'gpt-4.1-mini',replyMode:(process.env.REPLY_MODE==='full'?'full':'receipt') as 'full'|'receipt',transcription:process.env.TRANSCRIPTION_MODEL||'gpt-transcribe'};
}
