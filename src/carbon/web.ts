import {adminOrigin} from './admin-http.js';
import {lanSettings,saveLanSettings} from './lan-settings.js';
import {existsSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {CompanionKernel} from "../domain/kernel.js";
import {assertLocalControlPlaneMutation,attachLocalControlPlaneCookie} from "../http/local-control-plane.js";
import {Mailbox,lanUuid,type RemoteMailbox} from "./mail.js";
import { checkDraft, tutorSummary } from "./tutor.js";
import {nativePost} from "./native.js";

const asset = (name: string) => readFileSync(new URL('../../../carbon/' + name, import.meta.url), 'utf8');

// The standalone mailbox and legacy overlay share the same reader, composer,
// and storage format. Only their navigation/recipient adapters differ.
export function standaloneMailbox() {
  return asset('index.html').replace('/* host adapter */', () => asset('standalone.js'));
}

const settingsPage=(name:string)=>asset(name).replace('/* settings styles */',()=>asset('settings.css'));
export function mailManagement() {
  return settingsPage('manage.html').replace('/* management */', () => asset('manage.js'));
}

export function dashboard() {
  const html=asset('index.html');
  const css=html.split('<style>')[1].split('</style>')[0]
    .replace(':root',':host').replace(/\bbody\b/g,'.cc');
  const view=html.split('<body>')[1].split('<script>')[0];
  const js=html.split('<script>')[1].split('</script>')[0];
  return '<style>'+asset('native.css')+'</style><div id="carbon-shell"></div>'+
    '<template id="carbon-template"><style>'+css+'</style><div class="cc">'+view+'</div></template>'+
    '<script>(()=>{'+asset('shell.js')+'\n'+js+'\n})();</script>';
}

// Only the authenticated admin listener and the literal local listener can approve submissions.
// Never trust forwarding headers or a LAN Auth credential as local authority.
function localReviewRequest(req:IncomingMessage){
  if(adminOrigin(req))return true;
  const local=req.socket.localAddress?.replace(/^::ffff:/i,"");
  const peer=req.socket.remoteAddress?.replace(/^::ffff:/i,"");
  const isLoop=(address:string|undefined)=>address==="::1"||/^127(?:\.\d{1,3}){3}$/.test(address||"");
  const port=req.socket.localPort;
  if(!isLoop(local)||!isLoop(peer)||!port)return false;
  const authority=(local==="::1"?"[::1]":local)+(port===80?"":":"+port);
  if(req.headers.host!==authority||req.rawHeaders.filter((v,i)=>i%2===0&&v.toLowerCase()==="host").length!==1)return false;
  if(Object.keys(req.headers).some(h=>h==="forwarded"||h.startsWith("x-forwarded-")||h==="x-hc-user-id"))return false;
  if(req.headers.origin!==undefined&&req.headers.origin!=="http://"+authority)return false;
  if(req.headers["sec-fetch-site"]!==undefined&&req.headers["sec-fetch-site"]!=="same-origin"&&req.headers["sec-fetch-site"]!=="none")return false;
  return true;
}

export function letterRoutes(kernel: CompanionKernel){
  const root=kernel.store.stateDir;
  const scope=createHash('sha256').update(root||'ephemeral').digest('hex');
  const delay=Number(process.env.CARBON_DELAY_SECONDS??30)*1000;
  if(!Number.isSafeInteger(delay)||delay<0)throw Error('Invalid delivery delay');
  const compose=nativePost(kernel);
  const retry=new Map<string,number>();
  let mail:Mailbox|undefined, running=false, stopped=false;
  function open(){
    return mail??=new Mailbox(root?join(root,'post.sqlite'):':memory:');
  }
  if(root&&existsSync(join(root,"post.sqlite")))open();
  async function tick(){
    if(!mail||running||stopped)return;
    running=true;
    try{
      for(const {id} of kernel.listCharacters()){
        if(stopped)break;
        if(Date.now()<(retry.get(id)??0))continue;
        try{await mail.step(id,compose,delay);retry.delete(id);}
        catch{retry.set(id,Date.now()+60000);}
      }
    }finally{running=false;if(stopped)mail.close();}
  }
  const timer=setInterval(()=>void tick().catch(()=>console.error('Mailbox unavailable')),1000);
  timer.unref();
  const people=()=>kernel.listCharacters().map(({id,name})=>({id,name}));
  const remoteMailbox:RemoteMailbox={
    snapshot(character){
      if(stopped)throw Error("Mailbox closed");
      const characters=people();
      if(character!==undefined&&!characters.some(c=>c.id===character))return null;
      return {characters,character:character??null,
        letters:character?open().lanDelivered(character,Date.now()):[],
        submissions:character?open().lanSubmissions(character):[]};
    },
    submit(character,id,body){
      if(stopped)throw Error("Mailbox closed");
      if(typeof character!=="string"||!character||!lanUuid(id)||typeof body!=="string"||!body.trim()||body.length>12000)return {error:"invalid"};
      if(!people().some(c=>c.id===character))return {error:"unknown-character"};
      return open().enqueueLan(character,id,body,Date.now());
    }
  };
  return {
    remoteMailbox,
    close(){stopped=true;clearInterval(timer);if(!running)mail?.close();},
    async handle(req:IncomingMessage,res:ServerResponse){
      const url=new URL(req.url||'/', 'http://localhost');
      if(!['/mail/settings/lan','/letters','/check','/mail/settings/tutor','/mail/settings/workspace','/mail/lan-review','/mail/lan-review/requests'].includes(url.pathname))return false;
      const json=(value:unknown,status=200)=>{
        res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify(value));return true;
      };
      if(url.pathname==='/mail/settings/lan'){
        if(!root||!localReviewRequest(req)||url.search)return json({},403);
        if(req.method==='GET')return json({...lanSettings(root),override:process.env.CARBON_ADMIN_HTTP!==undefined||process.env.CARBON_LAN_CONFIG!==undefined||process.env.CARBON_LAN_HTTP!==undefined});
        if(req.method!=='POST')return json({},405);
        assertLocalControlPlaneMutation(req);
        let body='';
        req.setEncoding('utf8');
        for await(const chunk of req){body+=chunk;if(body.length>1024)return json({},413)}
        try{return json(saveLanSettings(root,JSON.parse(body)))}
        catch{return json({error:'invalid-settings'},400)}
      }
      if(url.pathname==='/mail/lan-review'||url.pathname==='/mail/lan-review/requests'){
        res.setHeader('Cross-Origin-Resource-Policy','same-origin');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Referrer-Policy','no-referrer');
        if(!localReviewRequest(req)||url.search)return json({},403);
        if(url.pathname==='/mail/lan-review'){
          if(req.method!=='GET')return json({},405);
          attachLocalControlPlaneCookie(req,res);
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
            'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'});
          res.end(settingsPage('lan-review.html'));return true;
        }
        if(req.method==='GET'){
          const all=people();
          return json({submissions:open().pendingLan().map(entry=>({
            ...entry,name:all.find(c=>c.id===entry.character)?.name??null
          }))});
        }
        if(req.method!=='POST')return json({},405);
        assertLocalControlPlaneMutation(req);
        let raw='';req.setEncoding('utf8');
        for await(const chunk of req){raw+=chunk;if(raw.length>2048)return json({},413);}
        let value;try{value=JSON.parse(raw)}catch{return json({},400)}
        if(typeof value?.character!=="string"||!lanUuid(value.id)||(value.decision!=="approved"&&value.decision!=="rejected"))return json({},400);
        if(value.decision==="approved"){
          const current=people().find(c=>c.id===value.character);
          if(!current||current.name!==value.expectedName)return json({error:"笔友已移除或名字发生变化，请重新读取后再决定。"},409);
        }
        const result=open().decideLan(value.character,value.id.toLowerCase(),value.decision,Date.now(),delay);
        return json(result,"error" in result?(result.error==="unknown"?404:409):200);
      }
      const host=req.headers.host||'';
      if(!adminOrigin(req)&&!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host))return json({},403);
      if(req.method==='POST')assertLocalControlPlaneMutation(req);
      else if(req.method!=='GET'||url.pathname==='/check')return json({},405);
      if(url.pathname==='/mail/settings/workspace'){
        if(req.method!=='GET')return json({},405);
        // The landing page needs a directory, not other people's letters, credentials or role prompts.
        const people=kernel.listCharacters().map(({id,name})=>({id,name}));
        const profiles=kernel.listModelApiProfiles().profiles.filter(p=>p.enabled).map(({id,name,model})=>({id,name,model}));
        return json({people,profiles,tutor:tutorSummary(kernel,open().tutorChoice()).available});
      }
      if(url.pathname==='/mail/settings/tutor'){
        const box=open();
        if(req.method==='POST'){
          let raw='';req.setEncoding('utf8');
          for await(const chunk of req){raw+=chunk;if(raw.length>2048)return json({},413)}
          let value;
          try{value=JSON.parse(raw)}catch{return json({},400)}
          if(value?.mode==='env'||value?.mode==='off')box.setTutorChoice({mode:value.mode});
          else if(value?.mode==='profile'&&typeof value.profileId==='string'){
            const p=kernel.listModelApiProfiles().profiles.find(p=>p.id===value.profileId);
            if(!p?.enabled)return json({error:'请选择已启用的模型。'},400);
            box.setTutorChoice({mode:'profile',profileId:p.id});
          }else return json({},400);
        }
        return json(tutorSummary(kernel,box.tutorChoice()));
      }
      const characters=kernel.listCharacters().map(({name,id})=>({name,id}));
      const id=url.searchParams.get('character');
      const current=characters.find(c=>c.id===(id||process.env.CARBON_CHARACTER))??characters[0];
      const character=current?.id??'';
      const box=open();
      if(req.method==='GET'){
        box.deliver(Date.now());
        return json({characters,character,name:current?.name||'请先创建角色',scope,live:true,tutor:tutorSummary(kernel,box.tutorChoice()).available,
          retryAt:retry.get(character),letters:character?box.visible(character,'user'):[]});
      }
      if(!character||id!==character)return json({},409);
      let raw='';req.setEncoding('utf8');
      for await(const chunk of req){raw+=chunk;if(raw.length>80000)return json({},413);}
      try{
        const data=JSON.parse(raw);
        if(typeof data.body!=='string'||!data.body.trim()||data.body.length>12000)return json({},400);
        if(url.pathname==='/check'){
          const choice=box.tutorChoice();
          if(!tutorSummary(kernel,choice).available)return json({},400);
          return json({feedback:await checkDraft(kernel,choice,data.body)});
        }
        if(typeof data.id!=='string'||!/^[-0-9a-f]{36}$/.test(data.id))return json({},400);
        const sent=Date.now();
        const status=box.submitUser({id:character+':'+data.id,character,body:data.body,sent,due:sent+delay});
        return status==='conflict'?json({code:'LETTER_ID_CONFLICT',error:'请求标识与已寄出的正文不符。'},409):json({ok:true});
      }catch{return json({},502);}
    }
  };
}
