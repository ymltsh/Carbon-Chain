'use strict';
const $=id=>document.getElementById(id), drafts=new Map();let current='',version=0,sending=false;
function note(s){$('status').textContent=s}
function article(label,body){const a=document.createElement('article'),b=document.createElement('strong'),p=document.createElement('p');b.textContent=label;p.textContent=body;a.append(b,p);return a}
function fill(el,records,renderer){el.replaceChildren(...records.map(renderer));if(!records.length)el.textContent='暂无记录。'}
async function load(id){
  const seq=++version;note('读取中…');$('correspondence').hidden=true;
  try{const r=await fetch('/api/mailbox'+(id?'?character='+encodeURIComponent(id):''),{credentials:'same-origin',cache:'no-store'});
    if(!r.ok)throw Error();const d=await r.json();if(seq!==version)return;
    $('people').replaceChildren(new Option('请选择笔友',''),...d.characters.map(c=>new Option(c.name,c.id)));
    current=d.character||'';$('people').value=current;$('correspondence').hidden=!current;
    $('draft').value=drafts.get(current)?.body||'';
    fill($('letters'),d.letters,l=>article(l.sender==='user'?'我的信':'笔友的信',l.body));
    fill($('queue'),d.submissions,l=>article(({pending:'待本机批准',approved:'本机已批准',rejected:'本机已拒绝'})[l.status],l.body));note('');
  }catch{if(seq===version){current='';note('读取失败，请确认连接或重新登录。')}}
}
$('people').onchange=()=>load($('people').value);$('refresh').onclick=()=>load(current);
$('draft').oninput=()=>{const old=drafts.get(current),body=$('draft').value;drafts.set(current,{body,id:old?.body===body?old.id:submissionId()})};
window.addEventListener('beforeunload',e=>{if([...drafts.values()].some(d=>d.body)){e.preventDefault();e.returnValue=''}});
$('submit').onclick=async()=>{
 const id=current,draft=drafts.get(id);if(sending||!id||!draft?.body.trim())return;
 sending=true;$('submit').disabled=$('people').disabled=$('refresh').disabled=$('draft').disabled=true;
 try{const r=await fetch('/api/submissions',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({character:id,...draft})});
   if(!r.ok){note('未确认提交（HTTP '+r.status+'）。正文已保留，请先刷新状态。');return}
   drafts.delete(id);await load(id);note('提交已确认。审批结果请刷新查看。');
 }catch{note('未确认提交。请先刷新状态；重试相同正文不会重复建单。')}
 finally{sending=false;$('submit').disabled=$('people').disabled=$('refresh').disabled=$('draft').disabled=false}
};void load('');

function submissionId(){
  if(crypto.randomUUID)return crypto.randomUUID();
  // HTTP outside localhost lacks randomUUID. Use browser random bytes for UUID v4.
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  return Array.from(bytes,(v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('');
}
if(location.protocol==='http:')$('status').before(Object.assign(document.createElement('p'),{
  textContent:'临时 HTTP 测试 · 登录口令和信件未加密，请勿填写私人内容。'
}));
