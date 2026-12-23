// Functional acceptance of the two configured listeners. All endpoints are loopback
// and all generated credentials and certificates are confined to one disposable dir.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {once} from 'node:events';
import {spawn,spawnSync} from 'node:child_process';import {createServer} from 'node:http';
import {request as httpsRequest} from 'node:https';import {randomUUID} from 'node:crypto';import {loadLanConfig,isLanAddress} from '../dist/src/carbon/lan-config.js';
const root=await mkdtemp(join(tmpdir(),'carbon-lan-')),dir=join(root,'lan'),state=join(root,'state'),host='127.0.0.1';
const npm=process.env.npm_execpath;assert.ok(npm,'use npm run test:carbon:lan');let app,log='',cookie='',local='',modelCalls=0;
const listen=async s=>{s.listen(0,host);await once(s,'listening');return s.address().port};
const free=async()=>{const s=createServer(),p=await listen(s);await new Promise(done=>s.close(done));return p};
const port=await free(),origin='https://'+host+':'+port;
const fixture=createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;const call=JSON.parse(raw);modelCalls++;
 const text='Approved local fixture reply.';res.writeHead(200,{'content-type':call.stream?'text/event-stream':'application/json'});
 const base={id:'lan-smoke',model:'fixture',created:1};
 res.end(call.stream?'data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n':
   JSON.stringify({...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:text},finish_reason:'stop'}]}))});
let auth,token,ca;
async function start(){
 log='';app=spawn(process.execPath,[npm,'--silent','start'],{detached:process.platform!=='win32',stdio:['ignore','pipe','pipe'],
   env:{...process.env,CARBON_LAN_CONFIG:join(dir,'config.json'),CARBON_STATE_DIR:state,CARBON_HOST:host,CARBON_PORT:'0',CARBON_DELAY_SECONDS:'0',CARBON_IM_RUNTIME_MODE:'off'}});
 const output=async()=>new Promise((done,fail)=>{const t=setTimeout(()=>fail(Error('entry point did not start')),40000);
   const append=b=>{log+=b.toString();const m=log.match(/Carbon Chain listening on (http:\/\/127\.0\.0\.1:\d+)/);if(m){clearTimeout(t);done(m[1])}};
   app.stdout.on('data',append);app.stderr.on('data',append);app.once('exit',()=>{clearTimeout(t);fail(Error('entry point exited'))})});
 local=await output();cookie=(await fetch(local+'/mail/lan-review')).headers.get('set-cookie').split(';')[0];
 assert.ok(!log.includes(token)&&!log.includes(auth));
}
async function stop(){if(!app||app.exitCode!==null)return;const closed=once(app,'close').catch(()=>{});
 if(process.platform==='win32')spawnSync('taskkill',['/PID',String(app.pid),'/T','/F'],{stdio:'ignore'});else process.kill(-app.pid,'SIGTERM');
 await closed;assert.ok(!log.includes(token)&&!log.includes(auth));app=undefined;}
function remote(path,opts={}){const h={...(opts.auth===false?{}:{authorization:opts.auth??auth}),...opts.headers};
 return new Promise((done,fail)=>{const r=httpsRequest(origin+path,{method:opts.method??'GET',headers:h,ca:opts.trust===false?undefined:ca,timeout:5000},s=>{
   const chunks=[];s.on('data',b=>chunks.push(b));s.on('end',()=>done({status:s.statusCode,headers:s.headers,body:Buffer.concat(chunks).toString()}))});
 r.on('error',fail);r.on('timeout',()=>r.destroy(Error('timeout')));r.end(opts.body?JSON.stringify(opts.body):undefined)})}
const lanPost=(data,overrides={})=>remote('/api/submissions',{method:'POST',headers:{origin,'content-type':'application/json',...overrides},body:data});
const localPost=(path,data)=>fetch(local+path,{method:'POST',headers:{origin:local,cookie,'content-type':'application/json'},body:JSON.stringify(data)});
try{
 const modelPort=await listen(fixture);
 const init=spawnSync(process.execPath,['scripts/lan-init.mjs',host,'--dir',dir,'--port',String(port)],{encoding:'utf8',timeout:40000});assert.equal(init.status,0,init.stderr);
 token=(await readFile(join(dir,'token'),'utf8')).trim();ca=await readFile(join(dir,'ca.crt'));auth='Basic '+Buffer.from('carbon:'+token).toString('base64');
 assert.equal(isLanAddress('0.0.0.0'),false);assert.equal(isLanAddress('8.8.8.8'),false);
 assert.equal(isLanAddress('192.168.1.30'),true);assert.equal(isLanAddress('192.168.1.30.example'),false);
 const configPath=join(dir,'config.json'),rawConfig=JSON.parse(await readFile(configPath,'utf8'));
 assert.throws(()=>loadLanConfig(join(dir,'missing.json')));
 await writeFile(join(dir,'invalid.json'),JSON.stringify({...rawConfig,host:'0.0.0.0'}));assert.throws(()=>loadLanConfig(join(dir,'invalid.json')));
 await writeFile(join(dir,'weak.token'),'password',{mode:0o600});
 await writeFile(join(dir,'invalid.json'),JSON.stringify({...rawConfig,tokenFile:'weak.token'}));assert.throws(()=>loadLanConfig(join(dir,'invalid.json')));
 await writeFile(join(dir,'weak.token'),'A'.repeat(43));assert.throws(()=>loadLanConfig(join(dir,'invalid.json')));
 assert.equal(await stat(join(dir,'issuer.tmp.key')).then(()=>true,()=>false),false);
 assert.ok(!init.stdout.includes(token));assert.equal((await readFile(join(dir,'config.json'),'utf8')).includes(token),false);
 await start();
 assert.equal((await remote('/',{auth:false})).status,401);assert.equal((await remote('/',{auth:'Basic invalid'})).status,401);
 await assert.rejects(remote('/',{trust:false}));
 const home=await remote('/');assert.equal(home.status,200);assert.match(home.body,/局域网信箱/);assert.equal(home.headers['referrer-policy'],'no-referrer');assert.equal(home.headers['set-cookie'],undefined);
 assert.equal((await remote('/?token=not-a-secret')).status,400);
 for(const path of ['/ui','/mail/lan-review/requests','/check','/api/v1/model-profiles','/api/v1/sessions','/api/debug/context-logs'])assert.equal((await remote(path)).status,404,path);
 assert.equal((await remote('/',{headers:{host:host+':1'}})).status,403);
 assert.equal((await remote('/',{headers:{origin:'https://other.invalid'}})).status,403);
 const p=await(await localPost('/api/v1/model-profiles',{name:'local test',model:'fixture',enabled:true,provider:'openai_compatible',baseUrl:'http://'+host+':'+modelPort+'/v1'})).json();
 assert.ok(p.profile?.id);
 const c=await(await localPost('/api/v1/characters',{name:'LAN pen pal',soulMarkdown:'Letters only.',modelProfileId:p.profile.id})).json();assert.ok(c.character?.id);
 const character=c.character.id,name=c.character.name,submission={id:randomUUID(),character,body:'First draft sent from a LAN device.'};
 const snap=async()=>JSON.parse((await remote('/api/mailbox?character='+encodeURIComponent(character))).body);
 assert.equal(JSON.parse((await remote('/api/mailbox')).body).character,null);
 assert.equal((await lanPost(submission,{origin:'https://other.invalid'})).status,403);
 assert.equal((await lanPost(submission,{'content-type':'text/plain'})).status,403);
 assert.equal((await remote('/api/submissions',{method:'POST',headers:{'content-type':'application/json'},body:submission})).status,403);
 assert.equal((await lanPost(submission)).status,200);assert.equal((await lanPost(submission)).status,200);
 assert.equal((await lanPost({...submission,body:'Other text'})).status,409);
 assert.equal((await snap()).letters.length,0);assert.equal((await snap()).submissions.length,1);
 assert.equal(modelCalls,0,'no model call before local approval');
 // A reconnected client sees the same pending draft but cannot approve it.
 await stop();await start();assert.equal((await snap()).submissions[0].status,'pending');
 const decision={character,id:submission.id,expectedName:name,decision:'approved'};
 assert.equal((await remote('/mail/lan-review/requests',{method:'POST',headers:{origin,'content-type':'application/json'},body:decision})).status,404);
 const withoutCookie=await fetch(local+'/mail/lan-review/requests',{method:'POST',headers:{origin:local,'content-type':'application/json'},body:JSON.stringify(decision)});assert.equal(withoutCookie.status,403);
 assert.equal((await localPost('/mail/lan-review/requests',decision)).status,200);
 assert.equal((await localPost('/mail/lan-review/requests',decision)).status,200);
 const deadline=Date.now()+45000;let m;do{m=await snap();if(m.letters.some(l=>l.sender==='character'))break;await new Promise(d=>setTimeout(d,250))}while(Date.now()<deadline);
 assert.equal(m.letters.filter(l=>l.sender==='user').length,1);assert.equal(m.letters.filter(l=>l.sender==='character').length,1);assert.ok(modelCalls>0);
 assert.equal(m.submissions[0].status,'approved');
 if(process.env.CARBON_LAN_CHROMIUM)await(await import('./carbon-lan-browser.mjs')).checkLanBrowser({root,dir,token,origin,local,character});
 for(let i=0;i<10;i++)assert.equal((await remote('/',{auth:'Basic invalid'})).status,401);
 assert.equal((await remote('/')).status,429,'bound repeated credential failures');
 console.log('PASS: real npm start, trusted TLS, owner login, scoped routes, origin checks, private role selection, duplicate submit, pending restart, mandatory local approval, one delivered reply from local fixture');
}finally{await stop();fixture.closeAllConnections();await new Promise(done=>fixture.close(done));await rm(root,{recursive:true,force:true})}
