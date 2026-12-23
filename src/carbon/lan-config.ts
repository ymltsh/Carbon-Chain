import {readFileSync,statSync} from "node:fs";
import {dirname,resolve,isAbsolute} from "node:path";
import {isIPv4} from "node:net";
import {X509Certificate,randomBytes} from "node:crypto";
import {createSecureContext} from "node:tls";

export function isLanAddress(host:unknown):host is string {
  if(typeof host!=="string"||!isIPv4(host))return false;
  const [a,b]=host.split(".").map(Number);
  return host==="127.0.0.1"||a===10||(a===192&&b===168)||(a===172&&b>=16&&b<=31);
}
export type LanConfig={host:string,port:number,cert:Buffer,key:Buffer,token:string};
export function loadLanConfig(file:string):LanConfig{
  if(!file||!isAbsolute(file))throw Error("CARBON_LAN_CONFIG must name an absolute config file");
  let c;
  try{c=JSON.parse(readFileSync(file,"utf8"));}catch{throw Error("LAN: missing or invalid configuration file");}
  if(c?.version!==1||!isLanAddress(c.host)||!Number.isInteger(c.port)||c.port<1024||c.port>65535)
    throw Error("LAN: choose one literal private IPv4 address and port 1024–65535; wildcard/public binds are not supported");
  function material(name:unknown,secret=false){
    if(typeof name!=="string"||!name)throw Error("LAN: missing TLS or token file");
    const path=resolve(dirname(file),name),info=statSync(path);
    if(!info.isFile()||info.size>1024*1024)throw Error("LAN: invalid credential file");
    if(secret&&process.platform!=="win32"&&(info.mode&0o077))throw Error("LAN: private keys and tokens must be owner-only (chmod 600)");
    return readFileSync(path);
  }
  const token=material(c.tokenFile,true).toString("utf8").trim(),cert=material(c.certFile),key=material(c.keyFile,true);
  if(!/^[A-Za-z0-9_-]{43}$/.test(token)||Buffer.from(token,"base64url").toString("base64url")!==token || new Set(token).size<12)
    throw Error("LAN: expected a 32-byte randomly generated base64url token from lan:init");
  const leaf=new X509Certificate(cert);
  if(!leaf.checkIP(c.host)||Date.parse(leaf.validTo)<=Date.now()||Date.parse(leaf.validFrom)>Date.now())
    throw Error("LAN: certificate must be currently valid and match the configured IP address");
  createSecureContext({key,cert,minVersion:"TLSv1.2"});
  return {host:c.host,port:c.port,cert,key,token};
}

export type HttpTestConfig={httpTest:true,host:string,port:number,token:string};
export function httpTestConfig(host:string):HttpTestConfig {
  if(!isLanAddress(host))throw Error("CARBON_LAN_HTTP requires a private IPv4 address");
  return {httpTest:true,host,port:8766,token:randomBytes(18).toString("base64url")};
}
