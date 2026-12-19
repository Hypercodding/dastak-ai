import {createServer,type Server} from 'node:http';
import {createHash, timingSafeEqual, randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const QRCode=require('qrcode-terminal/vendor/QRCode') as new (type:number,level:number)=>{addData(s:string):void;make():void;modules:boolean[][]};
const levels=require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel') as {L:number};
export function qrSvg(data:string){
  const q=new QRCode(-1,levels.L);q.addData(data);q.make();
  const n=q.modules.length+8;
  const path=q.modules.flatMap((row,y)=>row.flatMap((on,x)=>on?['M'+(x+4)+' '+(y+4)+'h1v1h-1z']:[])).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path fill="#000" d="${path}"/></svg>`;
}
export type PairingStatus='waiting'|'scan'|'pairing'|'connected'|'reconnecting'|'blocked';
export function pairingPage(token:string,expiresAt:number,port:number){
  if(!/^[a-f0-9]{64}$/.test(token)||!Number.isFinite(expiresAt)||expiresAt<=Date.now())throw Error('Invalid pairing page token or expiry');
  const hash=createHash('sha256').update(token).digest();
  let state:PairingStatus='waiting',svg:string|undefined,created=0,completed=false;
  const page=(nonce:string)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dastak AI · Link WhatsApp</title><style nonce="${nonce}">:root{color-scheme:light;font-family:system-ui,sans-serif;background:#eef4ee;color:#19372a}*{box-sizing:border-box}body{margin:0;display:grid;min-height:100vh;place-items:center;padding:24px}main{background:white;max-width:490px;width:100%;padding:32px;border:1px solid #d7e6da;border-radius:24px;box-shadow:0 14px 40px #293c2c15}h1{font-size:27px;letter-spacing:-.04em;margin:0 0 10px}p{line-height:1.55;color:#53665a;margin:8px 0 20px}label{font-size:14px;font-weight:600;display:block;margin-bottom:8px}input,button{font:inherit;width:100%;padding:13px 14px;border:1px solid #b7c8bc;border-radius:10px}button{border:0;background:#1e6647;color:white;font-weight:650;margin-top:12px;cursor:pointer}#status{font-size:15px;font-weight:650;margin:18px 0 6px}#qr{display:block;width:100%;max-width:350px;aspect-ratio:1;margin:14px auto;background:white;border:1px solid #d7e6da;border-radius:10px;object-fit:contain}#qr[hidden],#hint[hidden]{display:none}small{color:#62736a}ol{padding-left:20px;font-size:14px;line-height:1.6;color:#43574b}</style></head><body><main><h1>Link Dastak AI</h1><p>Private device setup for your dedicated WhatsApp account.</p><form id="form"><label for="token">Pairing access key</label><input id="token" type="password" autocomplete="off" spellcheck="false" required placeholder="Paste your access key"><button type="submit">Show live QR</button></form><div id="status" role="status" aria-live="polite"></div><img id="qr" alt="Live WhatsApp linking QR" hidden><div id="hint" hidden><ol><li>Open WhatsApp Business on your phone.</li><li>Choose Linked devices → Link a device.</li><li>Scan the QR above. It refreshes automatically.</li></ol><small>Keep this page private. The QR disappears when the bot connects.</small></div></main><script nonce="${nonce}">const form=document.getElementById('form'),input=document.getElementById('token'),status=document.getElementById('status'),img=document.getElementById('qr'),hint=document.getElementById('hint');let key='',timer=null,last=null,url=null;function hide(){if(url)URL.revokeObjectURL(url);url=null;last=null;img.removeAttribute('src');img.hidden=true;hint.hidden=true}async function update(){try{const r=await fetch('/api/pairing',{headers:{Authorization:'Bearer '+key},cache:'no-store'});if(r.status===401||r.status===410){hide();status.textContent=r.status===401?'Access key is incorrect.':'Pairing access has expired. Ask for a new key.';form.hidden=false;key='';return}if(!r.ok)throw Error('Unavailable');const data=await r.json();form.hidden=true;if(data.state==='connected'){hide();status.textContent='WhatsApp connected successfully. You can close this page.';key='';return}if(data.state==='blocked'){hide();status.textContent='WhatsApp declined the connection. Contact the bot administrator.';key='';return}if(data.svg){if(last!==data.svg){if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(new Blob([data.svg],{type:'image/svg+xml'}));last=data.svg;img.src=url}img.hidden=false;hint.hidden=false;status.textContent='Scan this live QR code'}else{hide();status.textContent=data.state==='pairing'?'Pairing accepted. Waiting for WhatsApp to finish…':'Waiting for fresh QR…'}timer=setTimeout(update,1800)}catch{hide();status.textContent='Reconnecting to the server…';timer=setTimeout(update,2500)}}form.addEventListener('submit',e=>{e.preventDefault();clearTimeout(timer);key=input.value.trim();input.value='';status.textContent='Opening pairing session…';update()});</script></body></html>`;
  const server:Server=createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store, max-age=0');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
    if(req.method!=='GET'){res.writeHead(405).end();return;}
    const pathname=(req.url||'/').split('?',1)[0];
    if(pathname==='/'){
      const nonce=randomBytes(18).toString('base64');
      res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(page(nonce));return;
    }
    if(pathname!=='/api/pairing'){res.writeHead(404).end();return;}
    const supplied=req.headers.authorization;
    const authorized=typeof supplied==='string'&&supplied.startsWith('Bearer ')&&timingSafeEqual(hash,createHash('sha256').update(supplied.slice(7)).digest());
    if(!authorized){res.writeHead(401).end();return;}
    if(Date.now()>=expiresAt){res.writeHead(410).end();return;}
    const currentSvg=!completed&&svg&&Date.now()-created<65_000?svg:undefined;
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({state:completed?'connected':state,...(currentSvg?{svg:currentSvg}:{})}));
  });
  server.listen(port,'0.0.0.0');
  return {server,update(status:PairingStatus,data?:string){
    if(completed)return;state=status;svg=status==='scan'&&data?qrSvg(data):undefined;created=Date.now();if(status==='connected')completed=true;
  }};
}
