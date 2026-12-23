import assert from 'node:assert/strict';
import {once} from 'node:events';
import {httpTestConfig} from '../dist/src/carbon/lan-config.js';
import {createLanServer} from '../dist/src/carbon/lan.js';

for(const host of ['0.0.0.0','8.8.8.8',''])assert.throws(()=>httpTestConfig(host));
const config=httpTestConfig('127.0.0.1');
assert.notEqual(config.token,httpTestConfig(config.host).token);
let submitted=0;
const server=createLanServer(config,{
  snapshot:()=>({characters:[],letters:[],submissions:[],character:null}),
  submit:()=>{submitted++;return {status:'pending'}}
});
server.listen(0,config.host);
await once(server,'listening');
try{
  const origin='http://'+config.host+':'+server.address().port;
  const headers={authorization:'Basic '+Buffer.from('carbon:'+config.token).toString('base64'),
    host:config.host+':'+config.port,origin:'http://'+config.host+':'+config.port};
  const {request}=await import('node:http');
  const send=(path,h={},body)=>new Promise((resolve,reject)=>{
    const req=request(origin+path,{headers:h,method:body?'POST':'GET'},r=>{r.resume();resolve(r.statusCode)});
    req.on('error',reject);req.end(body);
  });
  assert.equal(await send('/',{host:headers.host}),401);
  assert.equal(await send('/',headers),200);
  assert.equal(await send('/api/mailbox',headers),200);
  assert.equal(await send('/mail/lan-review',headers),404);
  assert.equal(await send('/',{...headers,host:'example.org'}),403);
  const data=JSON.stringify({character:'test',id:crypto.randomUUID(),body:'Hello'});
  headers['content-type']='application/json';
  assert.equal(await send('/api/submissions',{...headers,origin:'http://example.org'},data),403);
  assert.equal(await send('/api/submissions',headers,data),200);
  assert.equal(submitted,1);
  console.log('PASS HTTP mailbox');
}finally{server.close();server.closeAllConnections()}
