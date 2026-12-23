import {readFileSync} from "node:fs";
import type {ServerResponse} from "node:http";
// Built by Vite at npm run build, packaged alongside dist/src in production.
const root=new URL("../../mail-workspace/",import.meta.url);
export function workspaceHtml(){return readFileSync(new URL("index.html",root),"utf8");}
export function serveWorkspaceAsset(path:string,res:ServerResponse){
  if(!path.startsWith("/mail/app/"))return false;
  const m=/^\/mail\/app\/assets\/(index-[a-zA-Z0-9_-]+\.(js|css))$/.exec(path);
  if(m)try{
    const bytes=readFileSync(new URL("assets/"+m[1],root));
    res.writeHead(200,{"content-type":m[2]==="js"?"text/javascript; charset=utf-8":"text/css; charset=utf-8",
      "cache-control":"public, max-age=31536000, immutable","x-content-type-options":"nosniff"});
    res.end(bytes);return true;
  }catch{/* Missing or stale build asset. Never serve the fallback HTML as JavaScript. */}
  res.writeHead(404,{"cache-control":"no-store"});res.end();return true;
}
