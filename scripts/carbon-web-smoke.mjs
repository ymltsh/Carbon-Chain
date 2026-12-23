// Runs an isolated production entry point. All model/tutor traffic goes to
// a loopback fixture; the user's normal settings and mailbox are untouched.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,cp} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const stateDir=await mkdtemp(join(tmpdir(),'carbon-web-'));
const movedDir=await mkdtemp(join(tmpdir(),'carbon-relocated-'));
const rp=[],tutor=[];
const fixture=createServer(async(req,res)=>{
  if(req.url==='/v1/models'){
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:[{id:'fixture'},{id:'coach'}]}));return;
  }
  let raw='';for await(const chunk of req)raw+=chunk;
  const data=JSON.parse(raw),coaching=req.url==='/tutor'||data.model==='coach';
  (coaching?tutor:rp).push(data);
  const content=coaching?'Tutor only: violet-pencil':'Dear Lin, the piano is ready.';
  const base={id:'smoke',model:'fixture',created:1};
  if(data.stream){
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.end('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
  }else{
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content},finish_reason:'stop'}]}));
  }
});
let browser,app;
let service;
async function startApp(dir,port='0',delay='3'){
  // "npm start" is kept as the entry point, not a development-only HTTP server.
  assert.ok(process.env.npm_execpath,'Run via npm run test:carbon:web');
  app=spawn(process.execPath,[process.env.npm_execpath,'--silent','start'],{
    detached:process.platform!=='win32',stdio:['ignore','pipe','pipe'],
    env:{...process.env,CARBON_HOST:'127.0.0.1',CARBON_PORT:port,CARBON_LAN_CONFIG:undefined,PORT:port,HOST:'127.0.0.1',CARBON_STATE_DIR:dir,CARBON_IM_RUNTIME_MODE:'off',
      CARBON_DELAY_SECONDS:delay,TUTOR_MODEL:'local-fixture',TUTOR_URL:service+'/tutor',TUTOR_KEY:''}
  });
  let output='';
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('startup timeout: '+output.slice(-1000))),45000);
    const fail=message=>{clearTimeout(timeout);reject(Error(message))};
    app.once('error',e=>fail(e.message));
    app.once('exit',code=>fail('start exited: '+code+' '+output.slice(-1000)));
    app.stderr.on('data',b=>{output+=b.toString()});
    app.stdout.on('data',b=>{
      output+=b.toString();const found=output.match(/Carbon Chain listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if(found){clearTimeout(timeout);resolve(found[1])}
    });
  });
}
async function stopApp(){
  if(app && app.exitCode===null){
    const done=once(app,'close').catch(()=>{});
    if(process.platform==='win32')await new Promise(resolve=>spawn('taskkill',['/PID',String(app.pid),'/T','/F'],{stdio:'ignore'}).once('close',resolve));
    else process.kill(-app.pid,'SIGTERM');
    await done;app=undefined;
  }
}
try{
  fixture.listen(0,'127.0.0.1');await once(fixture,'listening');
  service='http://127.0.0.1:'+fixture.address().port;
  const address=await startApp(stateDir);
  browser=await chromium.launch({headless:true,...(process.env.CARBON_CHROMIUM?{executablePath:process.env.CARBON_CHROMIUM}:{})});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(12000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // The default home is served from the production Vite build: no CDN, old DOM,
  // stale account selection or duplicate router mounts on history navigation.
  await page.goto(address+'/');await page.getByRole('heading',{name:'今天写给谁？'}).waitFor();
  assert.equal(await page.locator('#carbon-shell').count(),0);
  const assets=await page.locator('script[src],link[rel=stylesheet]').evaluateAll(nodes=>nodes.map(n=>n.src||n.href));
  assert.equal(assets.length,2);for(const url of assets){
    assert.equal(new URL(url).origin,address);assert.match(new URL(url).pathname,/^\/mail\/app\/assets\/index-/);
    const res=await page.request.get(url);assert.equal(res.status(),200);assert.match(res.headers()['cache-control'],/immutable/);
  }
  assert.equal((await page.request.get(address+'/mail/app/assets/index-missing.js')).status(),404);
  const catalog=await(await page.request.get(address+'/mail/settings/workspace')).json();
  assert.deepEqual(Object.keys(catalog).sort(),['people','profiles','tutor']);
  assert.ok(catalog.people.every(p=>Object.keys(p).sort().join(',')==='id,name'));
  assert.ok(catalog.profiles.every(p=>Object.keys(p).sort().join(',')==='id,model,name'));
  await page.getByRole('combobox',{name:'Workspace language'}).selectOption('en');
  await page.getByRole('heading',{name:'Who will you write to?'}).waitFor();
  await page.getByRole('link',{name:'First-time setup'}).click();await page.waitForURL('**/mail/setup');
  await page.reload();await page.getByRole('heading',{name:'Prepare your first letter'}).waitFor();
  await page.goBack();await page.getByRole('heading',{name:'Who will you write to?'}).waitFor();
  await page.getByRole('combobox',{name:'Workspace language'}).selectOption('zh-CN');
  await page.goto(address+'/ui');assert.equal(await page.locator('#carbon-shell').count(),0);
  await page.goto(address+'/mail/legacy');
  await page.locator('#carbon-shell #menu').click();
  await page.locator('#carbon-shell').getByRole('link',{name:'进入独立信箱 ↗'}).click();
  await page.waitForURL('**/mail/inbox');
  await page.locator('#theme').click();
  assert.ok(await page.locator('body').evaluate(b=>b.classList.contains('dark')));
  await page.locator('#menu').click();
  await page.getByRole('link',{name:'配置模型与笔友'}).click();
  await page.waitForURL('**/mail/setup');
  assert.ok(await page.locator('html').evaluate(h=>h.classList.contains('dark')));

  const model=page.locator('#model-form');
  await model.getByLabel('配置名称').fill('本地验收');
  await model.getByLabel('服务地址').fill(service+'/v1');
  await model.getByLabel('模型名称').fill('fixture');
  await model.getByRole('button').click();
  await page.locator('#model-status').getByText(/已新增/).waitFor();
  const form=page.locator('#character-form');
  async function make(name){
    await form.getByLabel('笔友名字').fill(name);
    await form.getByLabel('角色设定、通信语言').fill('Writes friendly letters in English.');
    await form.getByLabel('笔友使用的模型').selectOption({label:'本地验收 · fixture'});
    await form.getByRole('button').click();
    await page.locator('#character-status').getByText('已创建 '+name+'。',{exact:false}).waitFor();
    await page.waitForFunction(n=>document.querySelector('#correspondent').selectedOptions[0]?.text===n,name);
    return page.locator('#correspondent').inputValue();
  }
  const a=await make('Aster'),b=await make('Birch');
  assert.equal(rp.length,0,'saving settings alone must not call the model');
  await page.goto(address+'/mail/home');await page.locator('#ws-recipient').selectOption(a);
  await page.getByRole('button',{name:'打开信箱'}).click();await page.waitForURL('**/mail/inbox');
  await page.waitForFunction(id=>document.querySelector('#mail-recipient')?.value===id,a);
  await page.goto(address+'/mail/setup');await page.locator('#correspondent option').filter({hasText:'Aster'}).waitFor({state:'attached'});
  await page.locator('#correspondent').selectOption(a);
  await page.getByRole('button',{name:'进入这位笔友的信箱'}).click();
  await page.locator('#mail-recipient').waitFor();
  assert.equal(await page.locator('#carbon-shell').count(),0,'legacy overlay must not be mounted');
  await page.evaluate(()=>{window.testWitness=42});
  const editor=page.locator('textarea');
  await page.locator('#new').click();await editor.fill('A draft to keep');
  await page.locator('#mail-recipient').selectOption(b);
  await page.locator('#new').click();assert.equal(await editor.inputValue(),'');
  await editor.fill('Private B draft');
  await page.locator('#mail-recipient').selectOption(a);
  await page.locator('#new').click();assert.equal(await editor.inputValue(),'A draft to keep');
  assert.equal(await page.evaluate(()=>window.testWitness),42,'switch should not reload');
  // Hold a completed tutor response while switching to another correspondent.
  // The old response must not appear beside, or overwrite, Birch's draft.
  let releaseTutor;
  const released=new Promise(resolve=>{releaseTutor=resolve});
  let intercepted;
  const interceptedTutor=new Promise(resolve=>{intercepted=resolve});
  await page.route('**/check?**',async route=>{
    const response=await route.fetch();intercepted();await released;await route.fulfill({response});
  },{times:1});
  await page.locator('#check').click();await interceptedTutor;
  await page.locator('#mail-recipient').selectOption(b);
  await page.locator('#new').click();assert.equal(await editor.inputValue(),'Private B draft');
  const staleDone=page.waitForResponse(r=>r.url().includes('/check?'));
  releaseTutor();await staleDone;
  assert.equal(await page.locator('#feedback').textContent(),'');
  await page.locator('#mail-recipient').selectOption(a);await page.locator('#new').click();
  await editor.fill('violet-pencil');
  await page.locator('#check').click();await page.locator('#feedback').getByText(/Tutor only/).waitFor();
  assert.equal(tutor.length,2);
  await editor.fill('Can you hear the piano?');
  // Commit the first POST, lose only the acknowledgement, then retry.
  const ids=[];
  await page.route('**/letters?**',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    ids.push(route.request().postDataJSON().id);
    if(ids.length===1){await route.fetch();return route.abort('failed')}
    return route.continue();
  });
  await page.locator('#send').click();await page.locator('#feedback').getByText(/未确认寄出/).waitFor();
  assert.equal(await editor.inputValue(),'Can you hear the piano?');
  await page.locator('#send').click();await page.waitForURL('**/mail/sent');
  await page.locator('#list button').filter({hasText:'Can you hear the piano?'}).click();
  assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);
  await page.locator('#star').click();await page.locator('#menu').click();await page.locator('#favorite').click();
  await page.waitForURL('**/mail/favorite');await page.goBack();await page.waitForURL('**/mail/sent');
  await page.goForward();await page.waitForURL('**/mail/favorite');
  await page.locator('#list button').filter({hasText:'Can you hear the piano?'}).waitFor();
  await page.reload();await page.locator('#list button').filter({hasText:'Can you hear the piano?'}).waitFor();
  await page.goto(address+'/mail/inbox');await page.locator('#list button').filter({hasText:'the piano is ready'}).waitFor({timeout:45000});
  const letters=await page.evaluate(async id=>(await(await fetch('/letters?character='+id)).json()).letters,a);
  assert.equal(letters.filter(l=>l.sender==='user').length,1);
  assert.equal(letters.filter(l=>l.sender==='character').length,1);
  assert.ok(rp.length>0);assert.ok(!JSON.stringify(rp).includes('violet-pencil'));
  await page.locator('#mail-recipient').selectOption(b);await page.locator('#new').click();
  assert.equal(await editor.inputValue(),'Private B draft');
  // A fixed fixture in the OLD namespace loads without a migration/rename.
  await page.evaluate(async id=>{
    const snap=await(await fetch('/letters?character='+id)).json();
    const k=['carbon',snap.scope,snap.live,id].join(':');
    localStorage.setItem(k,'legacy draft');localStorage.setItem(k+'id','00000000-0000-4000-8000-000000000001');
  },b);
  await page.goto(address+'/mail/draft');await editor.waitFor();assert.equal(await editor.inputValue(),'legacy draft');
  const {managementAcceptance}=await import('./carbon-management-smoke.mjs');
  await managementAcceptance({page,address,service,stateDir,movedDir,cp,a,b,rp,tutor,ids,stopApp,startApp});
  assert.deepEqual(errors,[]);
  console.log('PASS: npm start, mobile setup, two isolated drafts, upgrade, direct routes, stars, lost ACK retry, tutor isolation and local model reply');
}finally{
  await browser?.close();
  await stopApp();
  fixture.closeAllConnections();await new Promise(resolve=>fixture.close(resolve));await rm(stateDir,{recursive:true,force:true});await rm(movedDir,{recursive:true,force:true});
}
