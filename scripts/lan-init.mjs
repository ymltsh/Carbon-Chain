// Create a private, owner-operated TLS mailbox. No server is started here.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {homedir} from 'node:os';
import {mkdirSync,writeFileSync,chmodSync,unlinkSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {isLanAddress} from '../dist/src/carbon/lan-config.js';
const argv=process.argv.slice(2),host=argv.shift(),opts={};
for(let i=0;i<argv.length;i+=2){const k=argv[i],v=argv[i+1];if(!['--dir','--port','--cert','--key'].includes(k)||!v||opts[k])throw Error('Invalid lan:init option');opts[k]=v}
const port=Number(opts['--port']??8766);
if(!isLanAddress(host)||!Number.isInteger(port)||port<1024||port>65535||!!opts['--cert']!==!!opts['--key'])
  throw Error('Usage: npm run lan:init -- <private IPv4> [--port 8766] [--dir NEW_PRIVATE_DIR] [--cert trusted.pem --key private.pem]');
const dir=resolve(opts['--dir']??join(homedir(),'.config','carbon-chain','lan'));
mkdirSync(dirname(dir),{recursive:true,mode:0o700});mkdirSync(dir,{mode:0o700}); // never overwrite an existing configuration
function put(name,data,mode=0o600){writeFileSync(join(dir,name),data,{flag:'wx',mode})}
function ssl(args,input){const r=spawnSync('openssl',args,{cwd:dir,input,stdio:['pipe','pipe','pipe']});
  if(r.status!==0)throw Error('OpenSSL failed; use OpenSSL 1.1.1+ or provide an existing trusted --cert/--key pair. Existing files were not overwritten.')}
let certFile,keyFile;
if(opts['--cert']){certFile=resolve(opts['--cert']);keyFile=resolve(opts['--key'])}else{
  // Only this newly created private directory is used. Remove the temporary CA
  // signing key even on failure; only its public certificate is distributed.
  const ca='issuer.tmp.key';try{
  const commonName='Carbon Chain LAN '+randomBytes(6).toString('hex');
  ssl(['req','-new','-x509','-sha256','-days','366','-newkey','rsa:3072','-nodes','-keyout',ca,'-subj','/CN='+commonName,'-addext','basicConstraints=critical,CA:TRUE,pathlen:0','-addext','keyUsage=critical,keyCertSign,cRLSign','-out','ca.crt']);
  ssl(['req','-new','-newkey','rsa:3072','-nodes','-keyout','server.key','-subj','/CN='+host,'-out','request.csr']);
  chmodSync(join(dir,'server.key'),0o600);
  put('leaf.ext','basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:'+host+'\n');
  ssl(['x509','-req','-sha256','-days','180','-in','request.csr','-CA','ca.crt','-CAkey',ca,'-set_serial','0x'+randomBytes(16).toString('hex'),'-extfile','leaf.ext','-out','server.crt']);
  }finally{try{unlinkSync(join(dir,ca))}catch(e){if(e.code!=='ENOENT')throw e}}
  unlinkSync(join(dir,'leaf.ext'));unlinkSync(join(dir,'request.csr'));certFile='server.crt';keyFile='server.key';
}
put('token',randomBytes(32).toString('base64url')+'\n');
put('config.json',JSON.stringify({version:1,host,port,certFile,keyFile,tokenFile:'token'},null,2)+'\n');
console.log('Carbon Chain LAN ready: https://'+host+':'+port+'/');
console.log('Config file (CARBON_LAN_CONFIG): '+join(dir,'config.json'));
console.log('Sign in as carbon. Read the password locally from '+join(dir,'token')+'; never put it in a URL.');
if(!opts['--cert'])console.log('Transfer ONLY ca.crt to your own device over a trusted channel, verify it, then explicitly trust it. Never bypass certificate warnings.');
