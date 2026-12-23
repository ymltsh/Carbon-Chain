import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createAdminHttp,adminOrigin} from '../dist/src/carbon/admin-http.js';
import {attachLocalControlPlaneCookie,assertLocalControlPlaneMutation} from '../dist/src/http/local-control-plane.js';

const app=createServer((req,res)=>{
  if(!adminOrigin(req)||req.headers.authorization)return res.writeHead(403).end();
  if(req.method==='GET')attachLocalControlPlaneCookie(req,res);
  else try{assertLocalControlPlaneMutation(req)}catch{return res.writeHead(403).end()}
  res.end('ok');
});
for(const host of ['0.0.0.0','8.8.8.8','example.org'])assert.throws(()=>createAdminHttp(host,app));
const {listener,password}=createAdminHttp('127.0.0.1',app);
listener.listen(0,'127.0.0.1');
await once(listener,'listening');
try{
  const origin='http://127.0.0.1:'+listener.address().port;
  const authorization='Basic '+Buffer.from('carbon:'+password).toString('base64');
  assert.equal((await fetch(origin)).status,401);
  assert.equal((await fetch(origin,{headers:{authorization:'Basic xxx'}})).status,401);
  const page=await fetch(origin,{headers:{authorization}});
  assert.equal(page.status,200);
  const cookie=page.headers.get('set-cookie').split(';')[0];
  const post=headers=>fetch(origin+'/mail/settings/lan',{method:'POST',headers:{authorization,origin,cookie,'content-type':'application/json',...headers},body:'{}'});
  assert.equal((await post({})).status,200);
  for(const bad of [{cookie:''},{origin:'http://example.org'},{'x-forwarded-host':'localhost'}])
    assert.equal((await post(bad)).status,403);
  assert.equal((await post({authorization:'Basic bad'})).status,401);
  console.log('PASS admin HTTP');
}finally{listener.close();listener.closeAllConnections()}
