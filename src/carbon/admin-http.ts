import {createServer,type IncomingMessage,type Server} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {isLanAddress} from './lan-config.js';

// Request identity is process-local. No forwarded header grants browser access.
const authenticated=new WeakMap<IncomingMessage,string>();
export const adminOrigin=(req:IncomingMessage)=>authenticated.get(req);

export function createAdminHttp(host:string,app:Server){
  if(!isLanAddress(host))throw Error('Use a private IPv4 address for CARBON_ADMIN_HTTP');
  const password=randomBytes(24).toString('base64url');
  const expected=Buffer.from('Basic '+Buffer.from('carbon:'+password).toString('base64'));
  const listener=createServer({headersTimeout:10000,requestTimeout:120000},(req,res)=>{
    const port=req.socket.localPort;
    const authority=host+(port===80?'':':'+port);
    const origin='http://'+authority;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    const headers=req.headersDistinct;
    const read=req.method==='GET'||req.method==='HEAD';
    if(req.socket.localAddress!==host||headers.host?.length!==1||req.headers.host!==authority||
       ((!read||headers.origin)&&(headers.origin?.length!==1||req.headers.origin!==origin))||
       (headers['sec-fetch-site']&&!['none','same-origin'].includes(req.headers['sec-fetch-site']??''))||
       Object.keys(headers).some(k=>k==='forwarded'||k.startsWith('x-forwarded-')||k.startsWith('x-hc-'))||
       !req.url?.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')){
      res.writeHead(403).end();return;
    }
    const auth=Buffer.from(req.headers.authorization??'');
    if(headers.authorization?.length!==1||auth.length!==expected.length||!timingSafeEqual(auth,expected)){
      res.writeHead(401,{'WWW-Authenticate':'Basic realm="Carbon Chain Admin"'}).end();return;
    }
    delete req.headers.authorization;
    delete headers.authorization;
    authenticated.set(req,origin);
    app.emit('request',req,res);
  });
  listener.on('upgrade',(_,s)=>s.destroy());
  listener.on('connect',(_,s)=>s.destroy());
  return {listener,password};
}
