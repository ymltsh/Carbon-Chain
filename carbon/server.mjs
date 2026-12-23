import {check} from "./tutor.mjs";
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Mailbox} from '../dist/src/carbon/mail.js';

const live=false;
if(process.argv.includes("--live")) throw Error("Use npm start for live mail"); 
const port=Number(process.env.CARBON_PORT||8788);
const delay=Number(process.env.CARBON_DELAY_SECONDS??2)*1000;
if(!Number.isSafeInteger(delay)||delay<0) throw Error('Invalid delay');
const statePath=process.env.CARBON_STATE_DIR ?? process.env.YOURCHAR_STATE_DIR ?? ".carbon";
if (!statePath.trim()) throw Error("State directory is set but empty");
const root=resolve(statePath);
mkdirSync(root,{recursive:true,mode:0o700});
const character='eleanor', name='Eleanor Whitmore';
const compose=async letter=>/piano/i.test(letter.body)
  ? 'Dear Lin,\n\nYou mentioned the piano. The key that sticks is middle C, of all things! Charlotte has started singing the missing note whenever I play. Yesterday I caught myself waiting for her voice.\n\nWhat sound would you miss most if your home fell silent?\n\nEleanor'
  : 'Dear Lin,\n\nYour letter arrived in the middle of rehearsal. I hid it between the pages of my score until the room emptied.\n\nI have until Friday to name my nocturne. What do you call the hour when the lamps come on but the sky is still blue?\n\nEleanor';
const mail=new Mailbox(join(root,'demo.sqlite'));
{
  const now=Date.now();
  mail.post({id:'opening',character,sender:'character',sent:now,due:now,body:'Dear Stranger,\n\nYesterday I found a wooden box among my grandfather’s scores. Inside, in his hand, were five words. “Write to the world beyond.”\n\nMy name is Eleanor Whitmore. I study composition at the Royal Academy in Asterfall. I am writing this beside an old piano with one broken key.\n\nIf this reaches someone, please tell me one thing. Does music exist in your world, too?\n\nYours in curiosity,\nEleanor'});
}
const tutor=Boolean(process.env.TUTOR_URL&&process.env.TUTOR_MODEL);

let running=false,retryAt=0;
async function tick(){
  if(running||Date.now()<retryAt)return;
  running=true;
  try{await mail.step(character,compose,delay);retryAt=0;}
  catch{retryAt=Date.now()+60000;console.error('Reply failed. Retrying in 60s.');}
  finally{running=false;}
}
const html=readFileSync(new URL('index.html',import.meta.url));
const host='127.0.0.1:'+port;
const server=createServer(async(req,res)=>{
  function json(value,status=200){
    res.writeHead(status,{'Content-Type':'application/json'});
    res.end(JSON.stringify(value));
  }
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host)) return json({},403);
  if(req.method==='GET'&&req.url==='/'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(html);
  }
  if(req.method==='GET'&&req.url==='/letters'){
    mail.deliver(Date.now());
    return json({name,character,scope:createHash('sha256').update(root).digest('hex'),live,tutor,retryAt,letters:mail.visible(character,'user')});
  }
  if(req.method!=='POST'||req.headers['content-type']!=='application/json')return json({},404);
  try{
    let raw='';req.setEncoding('utf8');
    for await(const part of req){raw+=part;if(raw.length>80000)return json({},413);}
    const {body,id}=JSON.parse(raw);
    if(typeof body!=='string'||!body.trim()||body.length>12000)return json({},400);
    if(req.url==='/check'&&tutor)return json({feedback:await check(body)});
    if(req.url!=='/letters'||typeof id!=='string'||!/^[-0-9a-f]{36}$/.test(id))return json({},400);
    const sent=Date.now();
    mail.post({id:character+':'+id,character,sender:'user',body,sent,due:sent+delay});
    json({ok:true});
  }catch{json({},502);}
});
server.listen(port,'127.0.0.1',()=>{
  console.log('Carbon Chain · http://'+host);
  void tick();setInterval(tick,1000);
});
