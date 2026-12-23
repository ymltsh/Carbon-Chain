import {createServer} from "node:https";
import {createHash,timingSafeEqual} from "node:crypto";
import {readFileSync} from "node:fs";
import {createServer as createHttp, type RequestListener,type IncomingMessage,type ServerResponse} from "node:http";
import type {LanConfig,HttpTestConfig} from "./lan-config.js";
import type {RemoteMailbox as Mail} from "./mail.js";
const hash=(s:string)=>createHash("sha256").update(s).digest();
const text=(f:string)=>readFileSync(new URL("../../../carbon/"+f,import.meta.url),"utf8");
function only(req:IncomingMessage,k:string){const a=req.headersDistinct[k];return a?.length===1?a[0]:undefined}
function json(res:ServerResponse,status:number,body:unknown){res.writeHead(status,{"content-type":"application/json; charset=utf-8"});res.end(JSON.stringify(body))}
async function readSmallJson(req:IncomingMessage){const chunks:Buffer[]=[];let n=0;
  for await(const b of req){n+=b.length;if(n>64000)throw Error("length");chunks.push(b)}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
// A distinct mailbox server with a narrow domain adapter. It has no reference to
// the local HTTP router, browser control token, filesystem APIs, or model tools.
export function createLanServer(config:LanConfig|HttpTestConfig,mail:Mail){
  const origin=("httpTest" in config?"http://":"https://")+config.host+":"+config.port,authority=config.host+":"+config.port;
  const expected=hash("Basic "+Buffer.from("carbon:"+config.token).toString("base64"));
  const assets=new Map([["/",["text/html","lan.html"]],["/app.js",["text/javascript","lan.js"]],["/app.css",["text/css","lan.css"]]]
    .map(([path,files])=>[path,[files[0],text(files[1])]] as [string,string[]]));
  const attempts=new Map<string,{n:number,since:number}>(),windowMs=60_000;
  const handler:RequestListener=async(req,res)=>{
    res.setHeaders(new Headers({"cache-control":"no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff","x-frame-options":"DENY",
      "cross-origin-resource-policy":"same-origin","content-security-policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"}));
    try{
      if(only(req,"host")!==authority||req.headers.origin!==undefined&&only(req,"origin")!==origin||
         req.headers["sec-fetch-site"]!==undefined&&!["same-origin","none"].includes(only(req,"sec-fetch-site")||""))
        return json(res,403,{error:"origin"});
      const raw=req.url||"";
      if(!raw.startsWith("/")||raw.startsWith("//")||raw.includes("\\")||raw.includes("#"))return json(res,400,{error:"request"});
      const u=new URL(raw,origin);
      // Credentials in a URL are never accepted, even alongside a valid header.
      if([...u.searchParams.keys()].some(k=>u.pathname!=="/api/mailbox"||k!=="character")||u.searchParams.getAll("character").length>1)
        return json(res,400,{error:"query"});
      const peer=req.socket.remoteAddress||"",now=Date.now(),a=attempts.get(peer);
      if(a&&now-a.since<windowMs&&a.n>=10){res.setHeader("retry-after","60");return json(res,429,{error:"wait"})}
      const auth=only(req,"authorization");
      if(!auth||!timingSafeEqual(hash(auth),expected)){
        if(auth){if(attempts.size>=1024){for(const [k,v] of attempts)if(now-v.since>=windowMs)attempts.delete(k)}
          if(attempts.size<1024||a)attempts.set(peer,a&&now-a.since<windowMs?{n:a.n+1,since:a.since}:{n:1,since:now});
          else return json(res,429,{error:"wait"})}
        res.setHeader("www-authenticate",'Basic realm="Carbon Chain LAN", charset="UTF-8"');return json(res,401,{error:"sign-in"});
      }
      attempts.delete(peer);
      if(req.method==="GET"&&assets.has(u.pathname)){const [mime,body]=assets.get(u.pathname)!;res.writeHead(200,{"content-type":mime+"; charset=utf-8"});res.end(body);return}
      if(req.method==="GET"&&u.pathname==="/api/mailbox"){
        const v=mail.snapshot(u.searchParams.get("character")??undefined);return json(res,v?200:404,v??{error:"unknown-character"});
      }
      if(req.method==="POST"&&u.pathname==="/api/submissions"){
        if(only(req,"origin")!==origin||only(req,"content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return json(res,403,{error:"origin-or-type"});
        let v;try{v=await readSmallJson(req)}catch{return json(res,400,{error:"invalid"})}
        if(typeof v?.character!=="string"||typeof v.id!=="string"||typeof v.body!=="string")return json(res,400,{error:"invalid"});
        const result=mail.submit(v.character,v.id,v.body);
        if("error" in result){const statuses={invalid:400,"unknown-character":404,conflict:409,full:429};
          return json(res,statuses[result.error],result)}
        return json(res,200,result);
      }
      return json(res,404,{error:"not-found"});
    }catch{if(!res.headersSent)json(res,500,{error:"unavailable"});else res.destroy()}
  };
  const limits={requestTimeout:15000,headersTimeout:8000,maxHeaderSize:8192};
  const server="httpTest" in config?createHttp(limits,handler):
    createServer({...limits,key:config.key,cert:config.cert,minVersion:"TLSv1.2"},handler);
  server.maxConnections=32;server.maxRequestsPerSocket=100;server.keepAliveTimeout=5000;
  // No WebSocket, CONNECT tunnel, forwarded headers, or authenticated fallback.
  server.on("upgrade",(_r,s)=>s.destroy());server.on("connect",(_r,s)=>s.destroy());
  return server;
}
