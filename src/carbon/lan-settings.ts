import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isLanAddress,loadLanConfig,httpTestConfig} from './lan-config.js';

type Settings={adminHost?:string,enabled:boolean,https:boolean,host:string};
function parse(v:unknown):Settings {
  if(!v||typeof v!=='object'||!('enabled' in v)||typeof v.enabled!=='boolean'||
    !('https' in v)||typeof v.https!=='boolean'||!('host' in v)||typeof v.host!=='string'||
    ((v.enabled||v.host!=='')&&!isLanAddress(v.host)))throw Error('Invalid LAN settings');
  const adminHost='adminHost' in v?v.adminHost:'';
  if(adminHost!==''&&(!isLanAddress(adminHost)||adminHost==='127.0.0.1'))throw Error('Invalid admin address');
  return {...(adminHost?{adminHost}:{}),enabled:v.enabled,https:v.https,host:v.host};
}
export function lanSettings(root:string):Settings {
  const file=join(root,'lan-settings.json');
  return existsSync(file)?parse(JSON.parse(readFileSync(file,'utf8'))):{enabled:false,https:true,host:''};
}
function writePrivate(path:string,body:string){
  const tmp=path+'.'+randomUUID();
  writeFileSync(tmp,body,{mode:0o600,flag:'wx'});
  renameSync(tmp,path);
}
export function saveLanSettings(root:string,input:unknown){
  const v=parse(input);
  if((v.adminHost||v.enabled&&!v.https)&&(!input||typeof input!=='object'||!('confirmHttp' in input)||input.confirmHttp!==true))
    throw Error('Confirm HTTP');
  writePrivate(join(root,'lan-settings.json'),JSON.stringify(v)+'\n');
  return v;
}
export function savedListener(root:string){
  const v=lanSettings(root);
  if(!v.enabled)return;
  const base=join(root,'lan-private');
  mkdirSync(base,{recursive:true,mode:0o700});
  if(!v.https){
    const config=httpTestConfig(v.host);
    writePrivate(join(base,'http-token'),config.token+'\n');
    console.warn('HTTP 不加密口令和信件。本次密码文件：',join(base,'http-token'));
    return config;
  }
  const dir=join(base,v.host);
  if(!existsSync(dir)){
    const temp=dir+'-'+randomUUID();
    try{
      const script=fileURLToPath(new URL('../../../scripts/lan-init.mjs',import.meta.url));
      const result=spawnSync(process.execPath,[script,v.host,'--dir',temp],{timeout:30000});
      if(result.status!==0)throw Error('Cannot initialize HTTPS. Check OpenSSL and directory permissions.');
      renameSync(temp,dir);
    }finally{rmSync(temp,{force:true,recursive:true})}
  }
  const config=loadLanConfig(join(dir,'config.json'));
  if(config.host!==v.host||config.port!==8766)throw Error('Unexpected LAN certificate profile');
  console.log('HTTPS 证书 ca.crt 和密码文件 token 所在目录：',dir);
  return config;
}

export function adminPasswordFile(root:string,password:string){
  const path=join(root,'admin-http-token');
  writePrivate(path,password+'\n');
  return path;
}
