'use strict';
document.documentElement.classList.toggle('dark',localStorage.getItem('cc-theme')==='dark');
const $=id=>document.getElementById(id);
const main=document.querySelector('main');
const ids=['models','people','tutor','move'];
let modelBaseline,personBaseline;
let models=[],people=[],providers=[],tutor,modelDirty=false,personDirty=false,busy=false,transfer;
const model=()=>models.find(x=>x.id===$('model-select').value);
const person=()=>people.find(x=>x.id===$('person-select').value);
const itemPath=(root,id)=>root+'/'+encodeURIComponent(id);
const modelPath=id=>itemPath('/api/v1/model-profiles',id);
const personPath=id=>itemPath('/api/v1/characters',id);
const avatarPath=id=>itemPath('/api/v1/avatars/characters',id);
function say(id,message){$(id).textContent=message}
async function api(url,method='GET',data){
  const response=await fetch(url,{method,credentials:'same-origin',signal:AbortSignal.timeout(40000),
    ...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
  if(!response.ok){
    if(response.status===409){
      const problem=await response.json().catch(()=>null);
      if(problem?.code==='CONTROL_PLANE_BUSY')throw Error('后台任务仍在执行，操作未执行。请稍后再试。');
      throw Error('配置发生冲突（HTTP 409）。请重新读取，核对当前状态后再操作。');
    }
    throw Error('请求未完成（HTTP '+response.status+'）。请重新读取确认，不要重复提交。');
  }
  return response.json();
}
async function run(note,job){
  if(busy)return;
  say(note,'');busy=true;main.inert=true;main.setAttribute('aria-busy','true');
  try{await job()}catch(e){say(note,e instanceof Error?e.message:'操作未完成。')}
  finally{main.inert=false;main.removeAttribute('aria-busy');busy=false}
}
function options(el,items,wanted=el.value){
  el.replaceChildren(...items.map(([id,label])=>new Option(label,id)));
  if(items.some(([id])=>id===wanted))el.value=wanted;
}
function selectedTab(){
  const tab=ids.includes(location.hash.slice(1))?location.hash.slice(1):'models';
  for(const id of ids){$(id).hidden=id!==tab;const link=document.querySelector('nav a[href="#'+id+'"]');
    if(id===tab)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
}
window.addEventListener('hashchange',selectedTab);selectedTab();
function fillModel(){
  const p=model(),descriptor=providers.find(d=>d.id===p?.provider);
  modelBaseline=p;modelDirty=false;$('replacement').value='';$('remove-key').checked=false;$('model-list').replaceChildren();
  $('model-edit').hidden=!p;$('compatible').hidden=p?.provider!=='openai_compatible';
  $('discover').disabled=!p||!descriptor?.modelDiscoverySupported;
  $('probe').disabled=!p||!descriptor?.connectionTestSupported;
  $('remove-model').disabled=!p||models.length<=1;$('default').disabled=!p||p.isDefault;
  if(!p)return;
  $('model-name').value=p.name;$('base-url').value=p.baseUrl;$('model-id').value=p.model;
  $('temperature').value=p.temperature??'';$('tokens').value=p.maxTokens??'';$('enabled').checked=p.enabled;
  say('provider',(descriptor?.label||p.provider)+(p.isDefault?' · 全局默认':'')+
    (p.apiKeySet?' · 已配置密钥':'')+(p.provider==='openai_compatible'?'':' · 此供应商的专属参数和登录请用旧版工作台'));
}
function fillPerson(){
  const c=person();personBaseline=c;personDirty=false;
  $('person-edit').hidden=!c;$('upload').disabled=$('remove-photo').disabled=$('depart').disabled=!c;
  $('photo').value='';$('portrait').hidden=!c?.avatarUrl;
  if(c?.avatarUrl)$('portrait').src=c.avatarUrl;else $('portrait').removeAttribute('src');
  if(!c)return;
  $('person-name').value=c.name;$('soul').value=c.soulMarkdown||'';
  options($('bound-model'),[['','跟随全局默认'],...models.map(p=>[p.id,p.name+(p.enabled?'':'（未启用）')])],c.modelProfileId||'');
}
function updateTutor(){
  $('tutor-mode').value=tutor.mode;
  const active=models.filter(p=>p.enabled).map(p=>[p.id,p.name+' · '+p.model]);
  if(tutor.mode==='profile'&&!active.some(([id])=>id===tutor.profileId))
    active.unshift([tutor.profileId,'所选模型已删除或停用']);
  options($('tutor-profile'),active,tutor.profileId);
  $('tutor-profile-label').hidden=tutor.mode!=='profile';
  say('tutor-note','当前生效：'+tutor.label+'（'+(tutor.available?'可用':'不可用')+'）；环境变量'+(tutor.envConfigured?'已配置。':'未配置。'));
}
async function load(){
  const mId=$('model-select').value,cId=$('person-select').value;
  const [m,c,p,t]=await Promise.all([api('/api/v1/model-profiles'),api('/api/v1/characters'),api('/api/v1/model-providers'),api('/mail/settings/tutor')]);
  models=m.profiles;people=c.characters;providers=p.providers;tutor=t;
  options($('model-select'),models.map(p=>[p.id,p.name]));
  options($('person-select'),people.map(c=>[c.id,c.name]));
  options($('move-person'),people.map(c=>[c.id,c.name]));
  if(!modelDirty||mId!==$('model-select').value)fillModel();
  if(!personDirty||cId!==$('person-select').value)fillPerson();
  updateTutor();resetTransfer();say('notice','');
}
function resetTransfer(){transfer=undefined;$('restore').disabled=true;say('move-note','')}
let editingModel='',editingPerson='';
function choose(select,dirty,previous,fill){
  if(dirty&&!confirm('放弃当前表单中尚未保存的修改？')){select.value=previous;return}
  fill();
}
$('model-select').onchange=()=>{choose($('model-select'),modelDirty,editingModel,fillModel);say('model-note','')};
$('person-select').onchange=()=>{choose($('person-select'),personDirty,editingPerson,fillPerson);say('person-note','')};
$('model-edit').oninput=()=>{modelDirty=true;editingModel=$('model-select').value};
$('person-edit').oninput=()=>{personDirty=true;editingPerson=$('person-select').value};
$('tutor-mode').onchange=()=>{$('tutor-profile-label').hidden=$('tutor-mode').value!=='profile'};
$('reload').onclick=()=>run('notice',async()=>{
  if((modelDirty||personDirty)&&!confirm('重新读取将放弃未保存的编辑，继续？'))return;
  modelDirty=personDirty=false;await load();say('notice','已重新读取。');
});
function safeUrl(s){
  const url=new URL(s);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)
    throw Error('请输入不含账号、密码、查询参数或片段的 HTTP(S) 服务地址。');
  return url;
}
$('model-edit').onsubmit=e=>{e.preventDefault();run('model-note',async()=>{
  const p=model();if(!p)return;
  const patch={name:$('model-name').value.trim(),enabled:$('enabled').checked};
  if(!patch.name)throw Error('请填写配置名称。');
  const latest=(await api('/api/v1/model-profiles')).profiles.find(x=>x.id===p.id);
  if(!latest||latest.updatedAt!==modelBaseline?.updatedAt||latest.credentialRevision!==modelBaseline?.credentialRevision)
    throw Error('配置已变化，请重新读取后再编辑。');
  if(p.provider==='openai_compatible'){
    const secret=$('replacement').value,remove=$('remove-key').checked;
    const url=safeUrl($('base-url').value.trim());
    if(!secret&&!remove&&p.apiKeySet&&url.origin!==safeUrl(p.baseUrl).origin)
      throw Error('更换服务主机时，请重新输入该服务的密钥，或明确清除旧密钥。');
    if(secret&&remove)throw Error('不能同时替换和清除密钥。');
    patch.baseUrl=url.href;patch.model=$('model-id').value.trim();if(!patch.model)throw Error('请填写模型 ID。');
    patch.maxTokens=$('tokens').value===''?null:Number($('tokens').value);
    patch.temperature=$('temperature').value===''?null:Number($('temperature').value);
    if(secret||remove){patch.expectedCredentialRevision=p.credentialRevision||0;
      if(remove)patch.clearApiKey=true;else patch.apiKey=secret;}
  }
  await api(modelPath(p.id),'PATCH',patch);modelDirty=false;$('replacement').value='';
  await load();say('model-note','已保存模型配置。');
})};
$('discover').onclick=()=>run('model-note',async()=>{
  const p=model();if(modelDirty)throw Error('请先保存或者放弃草稿参数，再读取服务端模型。');
  const r=await api('/api/v1/diagnostics/model/models?profileId='+encodeURIComponent(p.id));
  $('model-list').replaceChildren(...r.models.map(id=>new Option(id,id)));
  say('model-note',r.models.length?'可用模型：'+r.models.join('、'):'服务未返回模型。');
});
$('probe').onclick=()=>run('model-note',async()=>{
  const p=model();if(modelDirty)throw Error('请先保存或者放弃草稿参数，再测试连接。');
  if(!confirm('使用已保存的「'+p.name+'」向供应商发送测试请求？可能产生费用。'))return;
  const r=await api('/api/v1/diagnostics/model/test?profileId='+encodeURIComponent(p.id),'POST',{});
  say('model-note',r.ok?'连接成功 · '+r.latencyMs+' ms':'连接测试未通过。');
});
$('default').onclick=()=>run('model-note',async()=>{
  const p=model();if(!confirm('将「'+p.name+'」设为全局默认？未绑定模型的笔友将使用它。'))return;
  await api(modelPath(p.id)+'/default','POST',{});await load();say('model-note','已更新全局默认模型。');
});
$('remove-model').onclick=()=>run('model-note',async()=>{
  const p=model();if(!confirm('删除模型「'+p.name+'」？绑定它的笔友会回退到全局默认模型，绑定的写作指导将不可用。'))return;
  await api(modelPath(p.id),'DELETE',{});modelDirty=false;await load();say('model-note','模型已删除。');
});
$('person-edit').onsubmit=e=>{e.preventDefault();run('person-note',async()=>{
  const c=person(),latest=(await api(personPath(c.id))).character;
  if(latest.updatedAt!==personBaseline?.updatedAt)throw Error('笔友资料已变化，请重新读取后再编辑。');
  await api(personPath(c.id),'PATCH',{name:$('person-name').value.trim(),soulMarkdown:$('soul').value,
    modelProfileId:$('bound-model').value||null});
  personDirty=false;await load();say('person-note','已保存；信箱收件人未改变。');
})};
$('upload').onclick=()=>run('person-note',async()=>{
  const c=person(),file=$('photo').files[0];
  if(!file||file.size>512*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('请选择不超过 512 KiB 的 PNG、JPEG 或 WebP。');
  const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('无法读取图片。'));reader.readAsDataURL(file)});
  await api(avatarPath(c.id),'PUT',{dataUrl});await load();say('person-note','头像已保存。');
});
$('remove-photo').onclick=()=>run('person-note',async()=>{
  const c=person();if(!confirm('移除「'+c.name+'」的自定义头像？'))return;
  await api(avatarPath(c.id),'DELETE',{});await load();say('person-note','已移除自定义头像。');
});
$('depart').onclick=()=>run('person-note',async()=>{
  const c=person();
  const typed=prompt('将移除该角色及其会话，保留世界中的离开记录。该笔友的在途来信不会继续生成回信，旧信与浏览器草稿将不能从笔友列表访问。请先备份。如确定，请输入准确名字：'+c.name);
  if(typed===null)return;if(typed!==c.name)throw Error('名字不符，未移除。');
  await api(personPath(c.id),'DELETE',{confirmation:typed,mode:'depart'});
  personDirty=false;await load();say('person-note','笔友已移除。');
});
$('tutor-edit').onsubmit=e=>{e.preventDefault();run('tutor-note',async()=>{
  const mode=$('tutor-mode').value,profileId=$('tutor-profile').value;
  if(mode==='profile'&&!models.some(p=>p.enabled&&p.id===profileId))throw Error('请选择已启用的配置。');
  tutor=await api('/mail/settings/tutor','POST',mode==='profile'?{mode,profileId}:{mode});
  updateTutor();
})};
$('old-path').oninput=$('move-person').onchange=resetTransfer;
const suffixes=['','stars','id'];
function snapshot(key){return suffixes.map(s=>localStorage.getItem(key+s))}
function keyFor(scope,id){return ['carbon',scope,true,id].join(':')}
async function movePlan(){
  const from=$('old-path').value.trim(),id=$('move-person').value;
  if(!id||!from||!(/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(from)))throw Error('请选择笔友并输入原状态目录的绝对路径。');
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(from));
  const oldScope=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  const mail=await api('/letters?character='+encodeURIComponent(id));
  if(!mail.live||mail.character!==id)throw Error('目标笔友不在当前真实信箱中。');
  if(mail.scope===oldScope)throw Error('当前目录未改变，无需迁移。');
  const source=keyFor(oldScope,id),target=keyFor(mail.scope,id),old=snapshot(source),now=snapshot(target);
  const [draft,rawStars,uuid]=old;
  let stars;try{stars=JSON.parse(rawStars||'[]')}catch{throw Error('旧星标数据格式异常；未做改动。')}
  if(!Array.isArray(stars)||stars.some(s=>typeof s!=='string')||(draft?.length||0)>12000||
    (uuid&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid)))throw Error('旧数据格式不兼容；未做改动。');
  if(!draft&&!stars.length)throw Error('未找到可恢复数据。请核对路径、浏览器、端口和笔友。');
  const visible=new Set(mail.letters.map(l=>l.id));
  if(stars.some(s=>!visible.has(s)))throw Error('有星标不属于当前可见信件，请先确认复制了同一份信箱数据库。');
  if(now.some((v,i)=>v!==null&&v!==old[i]))throw Error('目标已有不同数据，为避免覆盖，请先备份并处理冲突。');
  return {source,target,old,now,id,count:stars.length,size:draft?.length||0};
}
$('inspect').onclick=()=>run('move-note',async()=>{
  resetTransfer();transfer=await movePlan();$('restore').disabled=false;
  say('move-note','草稿 '+transfer.size+' 字符，星标 '+transfer.count+' 条。仍未写入；请关闭其他编辑此信箱的标签页。');
});
$('restore').onclick=()=>run('move-note',async()=>{
  const prior=transfer;resetTransfer();if(!prior)return;
  const fresh=await movePlan();
  if(JSON.stringify(prior)!==JSON.stringify(fresh))throw Error('预览后数据已变化，请重新预览。');
  const changed=[];
  try{for(let i=0;i<suffixes.length;i++)if(prior.old[i]!==null&&prior.now[i]!==prior.old[i]){
    localStorage.setItem(prior.target+suffixes[i],prior.old[i]);changed.push(i);
  }}catch{for(const i of changed)if(localStorage.getItem(prior.target+suffixes[i])===prior.old[i]){
    if(prior.now[i]===null)localStorage.removeItem(prior.target+suffixes[i]);else localStorage.setItem(prior.target+suffixes[i],prior.now[i]);
  }throw Error('浏览器未能保存，旧数据仍保留。')}
  say('move-note','已复制。原数据仍保留；未发送信件。');
});
void run('notice',load);
