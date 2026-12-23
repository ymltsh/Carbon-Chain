import {defineStore} from 'pinia';
import {computed,ref} from 'vue';
export type Person={id:string,name:string};
export type Profile=Person&{model:string};
type Catalog={people:Person[],profiles:Profile[],tutor:boolean};
export async function api<T>(path:string,data?:unknown):Promise<T>{
  const r=await fetch(path,{method:data===undefined?'GET':'POST',credentials:'same-origin',
    signal:AbortSignal.timeout(25000),...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
  if(!r.ok)throw Error('HTTP '+r.status);
  return r.json();
}
const stored=(k:string)=>{try{return localStorage.getItem(k)}catch{return null}};
export const useDesk=defineStore('desk',()=>{
  const catalog=ref<Catalog>({people:[],profiles:[],tutor:false}),selected=ref(stored('cc-recipient')||'');
  const lang=ref(stored('cc-workspace-language')==='en'?'en':'zh-CN'),dark=ref(stored('cc-theme')==='dark');
  const busy=ref(false),failed=ref(false);let serial=0;
  const current=computed(()=>catalog.value.people.find(p=>p.id===selected.value));
  function t(zh:string,en:string){return lang.value==='en'?en:zh}
  function settings(){document.documentElement.lang=lang.value;document.documentElement.classList.toggle('dark',dark.value)}
  function setLang(v:string){lang.value=v==='en'?'en':'zh-CN';settings();try{localStorage.setItem('cc-workspace-language',lang.value)}catch{}}
  function theme(){dark.value=!dark.value;settings();try{localStorage.setItem('cc-theme',dark.value?'dark':'light')}catch{}}
  function recipient(id:string){if(!catalog.value.people.some(p=>p.id===id))return false;
    try{localStorage.setItem('cc-recipient',id)}catch{return false}selected.value=id;return true}
  async function load(){
    const seq=++serial;busy.value=true;failed.value=false;
    try{const value=await api<Catalog>('/mail/settings/workspace');
      if(seq!==serial)return false;catalog.value=value;selected.value=stored('cc-recipient')||'';return true;
    }catch{if(seq===serial)failed.value=true;return false}finally{if(seq===serial)busy.value=false}
  }
  settings();return {catalog,selected,current,lang,dark,busy,failed,t,theme,setLang,recipient,load};
});
