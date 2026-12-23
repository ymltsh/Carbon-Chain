const page=window.document;
const root=page.getElementById('carbon-shell').attachShadow({mode:'open'});
root.append(page.getElementById('carbon-template').content.cloneNode(true));
const document={
  body:root.querySelector('.cc'),
  getElementById:id=>root.getElementById(id),
  querySelector:selector=>root.querySelector(selector),
  querySelectorAll:selector=>root.querySelectorAll(selector),
  createElement:tag=>page.createElement(tag)
};
const style=page.createElement('style');
style.textContent=`
.cc{pointer-events:auto;position:relative}
.cc.panel{pointer-events:none;background:transparent}
.panel aside,.panel header,.panel #shade{pointer-events:auto}
.panel main>:not(header){display:none}
.panel header{background:var(--paper)}
.cc aside{padding-bottom:12px}
.cc aside small{margin:10px 14px 6px}
.cc aside button{margin-bottom:2px;padding:8px 12px}
.cc #write{margin:6px 0}
.cc .brand{height:62px}
#recipient{max-width:180px;background:var(--bg);color:var(--ink);border:none;padding:7px;border-radius:8px}
@media(max-width:710px){#recipient{max-width:115px}.cc header strong{display:none}}
`;
root.append(style);
const side=root.querySelector('aside'),anchor=side.querySelector('.grow');
const standaloneLink=page.createElement('a');
standaloneLink.href='/mail/inbox';standaloneLink.textContent='进入独立信箱 ↗';
standaloneLink.className='mail-link';side.insertBefore(standaloneLink,anchor);
const label=page.createElement('small');label.textContent='角色与系统';side.insertBefore(label,anchor);
const picker=page.createElement('select');picker.id='recipient';picker.setAttribute('aria-label','选择通信角色');
root.getElementById('mode').before(picker);
let recipient=localStorage.getItem('cc-recipient')||'';
picker.onchange=()=>{
  localStorage.setItem('cc-recipient',picker.value);
  location.reload();
};
function endpoint(path){return path+'?character='+encodeURIComponent(recipient)}
function updatePicker(data){
  if(recipient!==data.character){
    recipient=data.character;
    localStorage.setItem('cc-recipient',recipient);
  }
  picker.replaceChildren(...data.characters.map(c=>new Option(c.name,c.id,false,c.id===recipient)));
  picker.hidden=!recipient;
}
const panels=[
 ['normal','即时会话','M3 4h18v13H9l-6 4z'],
 ['characters','角色与世界','M8 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M1 21q0-7 7-7t7 7M15 4q7 4 0 8m2 2q6 1 6 7'],
 ['schedule','日程安排','M3 5h18v16H3zM8 3v5m8-5v5M3 11h18'],
 ['workspaceFiles','工作区','M3 5h7l2 3h9v12H3z'],
 ['management','能力管理','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
 ['settings','系统设置','M3 7h5m4 0h9M3 17h10m4 0h4M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0'],
 ['debug','调试记录','M2 12h5l3-9 4 18 3-9h5']
];
function showPanel(active){
  const panel=panels.find(([id])=>id===active);
  const on=!!panel;
  page.body.classList.toggle('cc-panel',on);
  document.body.classList.toggle('panel',on);
  document.body.classList.remove('drawer');
  root.querySelector('header strong').textContent=panel?.[1]||'异界信箱';
  for(const [id] of panels)root.getElementById('cc-'+id).classList.toggle('active',id===active);
  if(on)for(const id of Object.keys(titles))root.getElementById(id).classList.remove('active');
}
for(const [id,title,path] of panels){
  const control=page.getElementById(id+'Btn');
  const button=page.createElement('button');
  button.id='cc-'+id;
  button.innerHTML='<svg viewBox="0 0 24 24"><path d="'+path+'"/></svg>'+title;
  button.onclick=()=>{
    if(control.disabled||control.hidden)return;
    control.click();syncPanel();
  };
  side.insertBefore(button,anchor);
}
function syncPanel(){
  const active=panels.find(([id])=>page.getElementById(id+'Btn').classList.contains('active'));
  if(active)showPanel(active[0]);
}
new MutationObserver(()=>{if(page.body.classList.contains('cc-panel'))syncPanel()})
  .observe(page.body,{attributes:true,attributeFilter:['data-ui-mode']});
root.addEventListener('click',event=>{
  const id=event.target.closest('button')?.id;
  if(['inbox','draft','favorite','sent','write','new'].includes(id))showPanel(null);
},true);
new MutationObserver(()=>{
  page.body.style.setProperty('--cc-width',document.body.classList.contains('collapsed')?'0px':'222px');
}).observe(document.body,{attributes:true,attributeFilter:['class']});
queueMicrotask(()=>{
  const apply=()=>document.body.classList.toggle('dark',page.documentElement.dataset.theme==='dark');
  apply();
  root.getElementById('theme').onclick=()=>window.yourcharAppearance.apply(document.body.classList.contains('dark')?'light':'dark',true);
  new MutationObserver(apply).observe(page.documentElement,{attributes:true,attributeFilter:['data-theme']});
});
