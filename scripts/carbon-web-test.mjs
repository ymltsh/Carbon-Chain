import {parseHTML} from 'linkedom';
import {runInNewContext} from 'node:vm';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
const root=mkdtempSync(join(tmpdir(),'carbon-web-'));
const tutor=createServer((req,res)=>res.end(JSON.stringify({choices:[{message:{content:'private feedback'}}]})));
tutor.listen(0,'127.0.0.1');await once(tutor,'listening');
const port=18788, url='http://127.0.0.1:'+port;
const child=spawn(process.execPath,['carbon/server.mjs'],{env:{...process.env,CARBON_PORT:port,YOURCHAR_STATE_DIR:root,CARBON_DELAY_SECONDS:1,TUTOR_KEY:'',TUTOR_MODEL:'fixture',TUTOR_URL:'http://127.0.0.1:'+tutor.address().port},stdio:['ignore','pipe','inherit']});

try{
  await once(child.stdout,'data');
  assert.equal((await fetch(url+'/letters',{headers:{Origin:'https://example.org'}})).status,403);
  const html=await (await fetch(url)).text();
  const dataStore=new Map();
  const localStorage={getItem:k=>dataStore.get(k),setItem:(k,v)=>dataStore.set(k,v),removeItem:k=>dataStore.delete(k)};
  async function page(){
    const {document}=parseHTML(html);
    const script=document.querySelector('script').textContent;
    await runInNewContext(script.replace('refresh();setInterval(refresh,1500);','refresh();'),{
      document,localStorage,crypto,fetch:(path,options)=>fetch(url+path,options)
    });
    return id=>document.getElementById(id)||document.querySelector(id);
  }
  let get=await page();
  get('star').onclick();
  get('theme').onclick();
  get=await page();
  assert.equal(dataStore.get('cc-theme'),'dark');
  get('favorite').onclick();
  assert.match(get('list').textContent,/Eleanor/);
  get('query').value='nonmatching text';
  get('query').oninput();
  assert.match(get('list').textContent,/没有匹配/);
  get('inbox').onclick();
  get('reply').onclick();
  get('textarea').value='Dear Eleanor, what happened to the piano?';
  get('textarea').oninput();
  get=await page();
  get('write').onclick();
  assert.match(get('textarea').value,/piano/);
  await get('check').onclick();
  assert.match(get('feedback').textContent,/private feedback/);
  await get('send').onclick();
  assert.match(get('list').textContent,/在途/);
  get=null;
  await new Promise(r=>setTimeout(r,3800));
  const until=Date.now()+7000;
  let data;
  do{
    await new Promise(r=>setTimeout(r,500));
    data=await (await fetch(url+'/letters')).json();
  }while(data.letters.length<3&&Date.now()<until);
  assert.equal(data.letters.length,3);assert.match(data.letters[2].body,/middle C/);
  assert.doesNotMatch(JSON.stringify(data),/private feedback/);
  console.log('PASS: draft, tutor, dispatch, background delivery, isolation');
}finally{child.kill();tutor.close();rmSync(root,{recursive:true,force:true})}
