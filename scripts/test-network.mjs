import {request as httpRequest} from "node:http";
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {randomUUID} from 'node:crypto';
import {CompanionKernel} from '../dist/src/domain/index.js';
import {createHttpServer} from '../dist/src/http/router.js';
import {readNetwork,saveNetwork,webAccess} from '../dist/src/carbon/network.js';

const root=mkdtempSync(join(tmpdir(),'carbon-network-'));
const kernel=new CompanionKernel({stateDir:root,imGateway:false,startScheduler:false});
const host='192.168.31.90';
try{
  const character=kernel.createCharacter({name:'Ana',soulMarkdown:'# Test'}).id;
  assert.deepEqual(readNetwork(root),{host:'',https:true});
  for(const ip of ['0.0.0.0','8.8.8.8','invalid'])assert.throws(()=>saveNetwork(root,{host:ip,https:true}));
  assert.throws(()=>saveNetwork(root,{host,https:false}));
  for(const secure of [false,true]){
    const access=webAccess(root,{host,https:secure});
    // Bind only to loopback in tests. Verify the generated certificate for its real IP.
    const server=createHttpServer({kernel,access:{...access,host:'127.0.0.1'}});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin=(secure?'https':'http')+'://127.0.0.1:'+server.address().port;
    const authorization='Basic '+Buffer.from('carbon:'+access.password).toString('base64');
    const send=(path,headers={},body)=>new Promise((resolve,reject)=>{
      const opts={headers,method:body?'POST':'GET',agent:false};
      if(secure)Object.assign(opts,{ca:readFileSync(join(root,'tls-'+host,'ca.crt')),checkServerIdentity:(_,cert)=>checkServerIdentity(host,cert)});
      const req=(secure?request:httpRequest)(origin+path,opts,res=>{
        let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}));
      });
      req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
    });
    try{
      for(const path of ['/mail/inbox','/ui','/letters','/mail/settings/network'])assert.equal((await send(path)).status,401);
      const page=await send('/mail/network',{authorization});
      assert.equal(page.status,200);
      const issued=page.headers['set-cookie'][0];
      assert.equal(issued.includes('Secure'),secure);
      const headers={authorization,origin,cookie:issued.split(';')[0],'content-type':'application/json'};
      const settings={host,https:secure,confirmHttp:true};
      for(const bad of [{cookie:''},{origin:'http://example.org'},{'x-forwarded-host':'localhost'}])
        assert.equal((await send('/mail/settings/network',{...headers,...bad},settings)).status,403);
      assert.equal((await send('/mail/settings/network',headers,settings)).status,200);
      assert.equal(readNetwork(root).https,secure);
      for(const path of ['/mail/manage','/mail/inbox','/ui'])assert.equal((await send(path,{authorization})).status,200);
      const body='Hello '+randomUUID(),path='/letters?character='+character;
      assert.equal((await send(path,headers,{body,id:randomUUID()})).status,200);
      assert.ok(JSON.parse((await send(path,{authorization})).text).letters.some(l=>l.body===body));
    }finally{await new Promise(resolve=>server.close(resolve))}
  }
  console.log('PASS unified WebUI');
}finally{kernel.dispose();rmSync(root,{force:true,recursive:true})}
