<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,reactive,ref,watch} from 'vue';
import {onBeforeRouteLeave} from 'vue-router';import {api,useDesk,type Profile,type Person} from './store';
const s=useDesk(),t=s.t;
const model=reactive({name:'',url:'',model:'',key:''}),person=reactive({name:'',soul:'',profile:''});
const posting=ref(''),mNote=ref(''),pNote=ref(''),cNote=ref(''),choice=ref('');
const dirty=computed(()=>Boolean(model.name||model.url||model.model||model.key||person.name||person.soul));
watch(()=>s.catalog,(cat)=>{
 if(!cat.profiles.some(p=>p.id===person.profile))person.profile=cat.profiles[0]?.id||'';
 if(!cat.people.some(p=>p.id===choice.value))choice.value=cat.people.find(p=>p.id===s.selected)?.id||'';
},{immediate:true});
function guard(e:BeforeUnloadEvent){if(dirty.value||posting.value){e.preventDefault();e.returnValue=''}}
onMounted(()=>window.addEventListener('beforeunload',guard));onBeforeUnmount(()=>window.removeEventListener('beforeunload',guard));
onBeforeRouteLeave(()=>!(dirty.value||posting.value)||window.confirm(t('离开将丢弃未保存的表单，继续？','Discard unsaved form changes?')));
function enter(){if(s.recipient(choice.value))location.assign('/mail/inbox');else cNote.value=t('无法保存选择，请检查浏览器存储。','Could not save the recipient; check browser storage.')}
async function createModel(){
 if(posting.value)return;mNote.value='';posting.value='model';
 try{
  const url=new URL(model.url.trim());
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash){mNote.value=t('请输入无账号、密码、查询参数或片段的 HTTP(S) 服务地址。','Use an HTTP(S) endpoint without credentials, query parameters or fragments.');return}
  const {profile}=await api<{profile:Profile}>('/api/v1/model-profiles',{name:model.name.trim(),model:model.model.trim(),baseUrl:url.href,enabled:true,provider:'openai_compatible',...(model.key?{apiKey:model.key}:{})});
  Object.assign(model,{name:'',url:'',model:'',key:''});mNote.value=t('已新增 ','Added ')+profile.name+t('，请继续创建笔友。','. You can now create a pen pal.');
  await s.load();person.profile=profile.id;
 }catch{mNote.value=t('未能确认保存。请先重新读取列表，避免重复新增。','Save not confirmed. Reload the list before trying again.')}
 finally{posting.value=''}
}
async function createPerson(){
 if(posting.value||!person.profile)return;pNote.value='';posting.value='person';
 try{
  const {character}=await api<{character:Person}>('/api/v1/characters',{name:person.name.trim(),soulMarkdown:person.soul.trim(),modelProfileId:person.profile});
  person.name=person.soul='';pNote.value=t('已创建 ','Created ')+character.name+t('。可在下方进入信箱。','. Choose their inbox below.');
  await s.load();choice.value=character.id;
 }catch{pNote.value=t('未能确认创建。请先重新读取列表，避免重复新增。','Creation not confirmed. Reload the list before trying again.')}
 finally{posting.value=''}
}
</script>
<template><p class="kicker">02 / {{t('首次配置','FIRST LETTER')}}</p><h1>{{t('准备第一次通信','Prepare your first letter')}}</h1><p class="intro">{{t('已有模型可直接使用。创建笔友不会改变当前收件人，也不会调用模型。','Use an existing model or add your own. Creating a pen pal does not change your recipient or call a model.')}}</p>
<v-card class="paper" variant="outlined"><h2>{{t('1 · 角色模型','1 · Character model')}}</h2><p>{{t('支持 OpenAI 兼容服务。寄信后，角色设定和信件由所选服务处理。','OpenAI-compatible endpoints are supported. After you send a letter, the selected service processes the character profile and letter.')}}</p>
<form id="model-form" @submit.prevent="createModel"><fieldset :disabled="!!posting">
<label>{{t('配置名称','Profile name')}}<input v-model="model.name" name="name" required maxlength="100"></label>
<label>{{t('服务地址','Service URL')}}<input v-model="model.url" name="url" type="url" required placeholder="http://127.0.0.1:8000/v1"></label>
<label>{{t('模型名称','Model ID')}}<input v-model="model.model" name="model" required></label>
<label>{{t('API 密钥（可选）','API key (optional)')}}<input v-model="model.key" name="key" type="password" autocomplete="off"></label>
<v-btn type="submit">{{t('新增角色模型','Add model')}}</v-btn></fieldset><p id="model-status" role="status">{{mNote}}</p></form></v-card>
<v-card class="paper" variant="outlined"><h2>{{t('2 · 新笔友','2 · New pen pal')}}</h2>
<form id="character-form" @submit.prevent="createPerson"><fieldset :disabled="!!posting">
<label>{{t('笔友名字','Pen pal name')}}<input v-model="person.name" name="name" required maxlength="100"></label>
<label>{{t('角色设定、通信语言','Personality and correspondence language')}}<textarea v-model="person.soul" name="soul" required rows="4"></textarea></label>
<label>{{t('笔友使用的模型','Character model profile')}}<select v-model="person.profile" required :disabled="!s.catalog.profiles.length"><option v-for="p in s.catalog.profiles" :value="p.id" :key="p.id">{{p.name}} · {{p.model}}</option></select></label>
<v-btn type="submit" :disabled="!person.profile">{{t('创建笔友','Create pen pal')}}</v-btn></fieldset><p id="character-status" role="status">{{pNote}}</p></form></v-card>
<v-card class="paper" variant="outlined"><h2>{{t('3 · 选择通信对象','3 · Choose a correspondent')}}</h2>
<label>{{t('收件人','Recipient')}}<select id="correspondent" v-model="choice" :disabled="!s.catalog.people.length"><option disabled value="">{{t('请选择笔友','Choose a pen pal')}}</option><option v-for="p in s.catalog.people" :value="p.id" :key="p.id">{{p.name}}</option></select></label>
<v-btn id="enter" :disabled="!choice||!!posting" @click="enter">{{t('进入这位笔友的信箱','Open this pen pal’s inbox')}}</v-btn>
<p id="load-status" role="status">{{cNote}}</p><button id="reload" :disabled="s.busy||!!posting" @click="s.load">{{t('重新读取列表','Reload list')}}</button></v-card></template>
