import {randomBytes,randomUUID,timingSafeEqual,X509Certificate} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isIPv4} from 'node:net';
import {execFileSync} from 'node:child_process';
import {createServer as http,type IncomingMessage,type RequestListener} from 'node:http';
import {createServer as https} from 'node:https';

export type Network={host:string,https:boolean};
export type WebAccess={host:string,password:string,tls?:{key:Buffer,cert:Buffer}};
export function privateIP(host:unknown):host is string {
  if(typeof host!=='string'||!isIPv4(host))return false;
  const [a,b]=host.split('.').map(Number);
  return a===10||(a===192&&b===168)||(a===172&&b>=16&&b<=31);
}
function parse(input:unknown):Network{
  if(!input||typeof input!=='object'||!('host' in input)||!('https' in input)||
    typeof input.https!=='boolean'||(input.host!==''&&!privateIP(input.host)))throw Error('Expected a private IPv4 or an empty address');
  return {host:input.host,https:input.https};
}
export function readNetwork(root:string):Network{
  const file=join(root,'network.json');
  return existsSync(file)?parse(JSON.parse(readFileSync(file,'utf8'))):{host:'',https:true};
}
function write(path:string,body:string){
  const tmp=path+'.'+randomUUID();
  writeFileSync(tmp,body,{mode:0o600,flag:'wx'});
  renameSync(tmp,path);
}
export function saveNetwork(root:string,input:unknown){
  const v=parse(input);
  if(v.host&&!v.https&&(!input||typeof input!=='object'||!('confirmHttp' in input)||input.confirmHttp!==true))
    throw Error('Confirm HTTP');
  write(join(root,'network.json'),JSON.stringify(v)+'\n');
  return v;
}

function certificate(root:string,host:string){
  const dir=join(root,'tls-'+host);
  if(!existsSync(dir)){
    const temp=dir+'-'+randomUUID();
    mkdirSync(temp,{mode:0o700});
    try{
      const ssl=(...args:string[])=>execFileSync('openssl',args,{cwd:temp,stdio:'ignore',timeout:30000});
      ssl('req','-new','-x509','-days','366','-newkey','rsa:3072','-nodes','-keyout','issuer.key',
          '-subj','/CN=Carbon Chain '+randomUUID(),'-addext','basicConstraints=critical,CA:TRUE,pathlen:0',
          '-addext','keyUsage=critical,keyCertSign,cRLSign','-out','ca.crt');
      ssl('req','-new','-newkey','rsa:3072','-nodes','-keyout','server.key','-subj','/CN='+host,'-out','request.csr');
      writeFileSync(join(temp,'leaf.ext'),'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:'+host+'\n');
      ssl('x509','-req','-days','180','-in','request.csr','-CA','ca.crt','-CAkey','issuer.key','-set_serial',
          '0x'+randomBytes(16).toString('hex'),'-extfile','leaf.ext','-out','server.crt');
      for(const file of ['issuer.key','request.csr','leaf.ext'])rmSync(join(temp,file));
      renameSync(temp,dir);
    }finally{rmSync(temp,{recursive:true,force:true})}
  }
  const cert=readFileSync(join(dir,'server.crt'));
  const leaf=new X509Certificate(cert);
  if(!leaf.checkIP(host)||Date.parse(leaf.validTo)<=Date.now()||Date.parse(leaf.validFrom)>Date.now())
    throw Error('Invalid certificate in '+dir);
  console.log('Carbon Chain CA:',join(dir,'ca.crt'));
  return {cert,key:readFileSync(join(dir,'server.key'))};
}

export function webAccess(root:string,network:Network):WebAccess{
  const {host}=parse(network);
  if(!host)throw Error('Missing WebUI address');
  const tls=network.https?certificate(root,host):undefined;
  if(!tls)console.warn('HTTP 不加密口令、模型密钥和信件，仅限可信测试网络。');
  const password=randomBytes(24).toString('base64url');
  const file=join(root,'web-password');
  write(file,password+'\n');
  console.log('Carbon Chain 用户 carbon，本次密码文件',file);
  return {host,password,tls};
}

const authenticated=new WeakMap<IncomingMessage,string>();
export const webOrigin=(req:IncomingMessage)=>authenticated.get(req);
export function createWebServer(access:WebAccess|undefined,handler:RequestListener){
  if(!access)return http(handler);
  const {host,password,tls}=access;
  const expected=Buffer.from('Basic '+Buffer.from('carbon:'+password).toString('base64'));
  const guarded:RequestListener=(req,res)=>{
    const port=req.socket.localPort;
    const authority=host+(port===(tls?443:80)?'':':'+port);
    const origin=(tls?'https://':'http://')+authority;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    const h=req.headersDistinct;
    const read=req.method==='GET'||req.method==='HEAD';
    if(req.socket.localAddress!==host||h.host?.length!==1||req.headers.host!==authority||
       ((!read||h.origin)&&(h.origin?.length!==1||req.headers.origin!==origin))||
       (h['sec-fetch-site']&&!['none','same-origin'].includes(req.headers['sec-fetch-site']??''))||
       Object.keys(h).some(k=>k==='forwarded'||k.startsWith('x-forwarded-')||k.startsWith('x-hc-'))||
       !req.url?.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')){
      res.writeHead(403).end();return;
    }
    const auth=Buffer.from(req.headers.authorization??'');
    if(h.authorization?.length!==1||auth.length!==expected.length||!timingSafeEqual(auth,expected)){
      res.writeHead(401,{'WWW-Authenticate':'Basic realm="Carbon Chain"'}).end();return;
    }
    delete req.headers.authorization;
    delete h.authorization;
    authenticated.set(req,origin);
    handler(req,res);
  };
  const server=tls?https({...tls,minVersion:'TLSv1.2'},guarded):http(guarded);
  server.on('upgrade',(_,s)=>s.destroy());
  server.on('connect',(_,s)=>s.destroy());
  return server;
}
