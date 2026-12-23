<script setup lang="ts">
import {ref,watch} from 'vue';import {useDesk} from './store';
const s=useDesk(),t=s.t,choice=ref(''),message=ref('');
watch(()=>[s.catalog,s.selected],()=>{choice.value=s.current?.id||''},{immediate:true});
function enter(path:string){if(!s.recipient(choice.value)){message.value=t('请先选择收件人，并允许浏览器保存选择。','Choose a recipient and allow browser storage.');return}location.assign(path)}
</script>
<template><p class="kicker">01 / {{t('通信工作台','POST DESK')}}</p>
<h1>{{t('今天写给谁？','Who will you write to?')}}</h1><p class="intro">{{t('选好收件人，再打开信箱。未寄出的信会留在各自的草稿箱里。','Choose a pen pal before opening your mail. Each pen pal has a separate draft.')}}</p>
<v-card class="paper" variant="outlined"><h2>{{t('通信对象','Correspondent')}}</h2>
<p v-if="s.busy" role="status">{{t('正在读取…','Loading…')}}</p><template v-else-if="!s.failed">
<label v-if="s.catalog.people.length">{{t('本次收件人','Recipient for this visit')}}<select id="ws-recipient" v-model="choice"><option disabled value="">{{t('请选择笔友','Choose a pen pal')}}</option><option v-for="p in s.catalog.people" :key="p.id" :value="p.id">{{p.name}}</option></select></label>
<p v-else>{{t('还没有笔友。先配置模型，再创建第一个通信对象。','No pen pals yet. Set up a model, then create your first correspondent.')}}</p>
<div class="actions"><v-btn :disabled="!choice" @click="enter('/mail/inbox')">{{t('打开信箱','Open inbox')}}</v-btn><v-btn variant="outlined" :disabled="!choice" @click="enter('/mail/draft')">{{t('继续写信','Open draft')}}</v-btn></div></template><p role="status">{{message}}</p></v-card>
<h2>{{t('配置与指导','Setup and coaching')}}</h2><div class="grid"><v-card class="paper" variant="outlined"><h3>{{t('添加一位笔友','Add a pen pal')}}</h3><p>{{t('设置模型、笔友名字、人格和通信语言。','Set a model, a name, a personality and a language.')}}</p><RouterLink to="/mail/setup">{{t('配置模型与笔友','Set up a model and pen pal')}} →</RouterLink></v-card>
<v-card class="paper" variant="outlined"><h3>{{t('写作指导','Writing coach')}}</h3><p>{{s.failed||s.busy?t('状态未确认。','Status not available.'):s.catalog.tutor?t('已配置；仅在你点击检查时发送草稿。','Configured. A draft is sent only when you ask for a check.'):t('尚未启用；不影响寄信。','Not enabled. You can still send letters.')}}</p><a href="/mail/manage#tutor">{{t('管理指导来源','Manage coach settings')}} →</a></v-card></div></template>
