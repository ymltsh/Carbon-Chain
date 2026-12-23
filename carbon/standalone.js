// This adapter is used only on /mail routes. The standalone UI never loads
// or drives the old administration DOM, even when entering via a deep link.
function standaloneRoute(){
  const segment=location.pathname.split('/').filter(Boolean)[1];
  return ['inbox','sent','draft','favorite'].includes(segment)?segment:'inbox';
}
let activeRecipient=localStorage.getItem('cc-recipient')||'';
function endpoint(path){
  const url=new URL(path,location.origin);
  if(activeRecipient)url.searchParams.set('character',activeRecipient);
  return url;
}
const mailPicker=document.createElement('select');
mailPicker.id='mail-recipient';mailPicker.setAttribute('aria-label','通信笔友');
mailPicker.hidden=true;
document.getElementById('mode').before(mailPicker);
function updatePicker(data){
  activeRecipient=data.character;
  localStorage.setItem('cc-recipient',activeRecipient);
  mailPicker.replaceChildren(...data.characters.map(c=>new Option(c.name,c.id,false,c.id===activeRecipient)));
  mailPicker.hidden=!data.characters.length;
}
mailPicker.onchange=()=>{
  activeRecipient=mailPicker.value;localStorage.setItem('cc-recipient',activeRecipient);
  resetMailbox();void refresh();
};
const navigation=document.querySelector('aside');
for(const [href,label] of [['/','通信首页'],['/mail/setup','配置模型与笔友'],['/mail/manage','管理笔友与写作指导'],['/ui','旧版完整工作台 ↗']]){
  const link=document.createElement('a');link.href=href;link.textContent=label;link.className='mail-link';
  navigation.insertBefore(link,navigation.querySelector('.grow'));
}
