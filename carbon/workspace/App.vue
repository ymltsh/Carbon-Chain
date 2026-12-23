<script setup lang="ts">
import {onMounted} from 'vue';import {useDesk} from './store';
const s=useDesk(),t=s.t;onMounted(()=>s.load());
</script>
<template><v-app><div class="desk">
<header><RouterLink class="brand" to="/">Carbon Chain <small>／ POST</small></RouterLink>
<div class="tools"><button id="ws-theme" :aria-pressed="s.dark" @click="s.theme">{{s.dark?t('浅色','Light'):t('深色','Dark')}}</button>
<label><span class="sr">{{t('工作台语言','Workspace language')}}</span><select aria-label="Workspace language" :value="s.lang" @change="s.setLang(($event.target as HTMLSelectElement).value)"><option value="zh-CN">中文</option><option value="en">English</option></select></label></div></header>
<nav :aria-label="t('主导航','Primary')"><RouterLink to="/">{{t('通信首页','Mail home')}}</RouterLink><RouterLink to="/mail/setup">{{t('首次配置','First-time setup')}}</RouterLink><a href="/mail/inbox">{{t('信箱','Mailbox')}}</a><a href="/mail/manage">{{t('通信设置','Mail settings')}}</a><a href="/mail/lan-review">{{t('审核来稿','Review LAN submissions')}}</a></nav>
<main><div v-if="s.failed" class="notice" role="alert">{{t('未能读取工作台数据。','Could not load workspace data.')}} <button @click="s.load">{{t('重试','Retry')}}</button></div>
<RouterView/></main><footer><span>Carbon Chain</span><a href="/ui">{{t('旧版完整工作台','Classic workbench')}} ↗</a></footer>
</div></v-app></template>
