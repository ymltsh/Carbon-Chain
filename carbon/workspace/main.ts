import {createApp} from 'vue';
import {createPinia} from 'pinia';
import {createRouter,createWebHistory} from 'vue-router';
import {createVuetify} from 'vuetify';
import {VApp,VBtn,VCard} from 'vuetify/components';
import 'vuetify/styles';
import './workspace.css';
import App from './App.vue';
import Home from './Home.vue';
import Setup from './Setup.vue';
const router=createRouter({history:createWebHistory(),routes:[
  {path:'/',alias:'/mail/home',name:'home',component:Home},
  {path:'/mail/setup',name:'setup',component:Setup}
]});
const ui=createVuetify({components:{VApp,VBtn,VCard},theme:false});
createApp(App).use(createPinia()).use(router).use(ui).mount('#workspace');
