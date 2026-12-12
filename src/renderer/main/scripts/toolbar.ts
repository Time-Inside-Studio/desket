// @ts-nocheck — Legacy browser script or shared CommonJS module.
(async()=>{
 const api=window.desket,$=s=>document.querySelector(s),ids=Array.from(document.querySelectorAll('#actions button'),button=>button.id);let layout=null,state=null;
 let pack, themedBadge;
 function geometry(el,r){for(const key of ['x','y','width','height'])el.style[key==='x'?'left':key==='y'?'top':key]=r[key]+'px';}
 function render(){
  if(!layout)return;
  const i=window.desketI18n,badge=$('#badge');
  const label=i?.t(layout.expanded?(($) => $['core-toolbar-collapse']):(($) => $['core-toolbar-expand']))||(layout.expanded?'收起桌宠操作':'展开桌宠操作');
  badge.setAttribute('aria-label',label);
  badge.title=label;
  geometry(badge,layout.badge);
  ids.forEach((id,index)=>{
   const button=$('#'+id),interaction=id==='feed'||id==='rest';
   geometry(button,layout.buttons[index]);
   button.disabled=interaction&&state?.interactionEnabled===false;
   if(interaction)button.title=button.disabled?(i?.t(($) => $['core-toolbar-interaction-disabled'])||'本地互动插件已停用，请在插件中启用。'):(i?.t(id==='feed'?(($) => $['core-toolbar-feed']):(($) => $['core-toolbar-rest-title']))||(id==='feed'?'喂食':'休息或叫醒'));
  });
  $('#rest').textContent=i?.t(state?.sleeping?(($) => $['core-toolbar-wake']):(($) => $['core-toolbar-rest']))||(state?.sleeping?'叫醒':'休息');
  const image=$('#badge-image');
  const url=themedBadge||layout.asset&&api.characterAsset(layout.asset);
  image.hidden=!url;
  $('#generic-badge').hidden=!!url;
  if(url&&image.getAttribute('src')!==url)image.src=url;
  window.__toolbarLayout=layout;
 }
 function labels(){
  const i=window.desketI18n,name=pack?.presentation?.localized?.[i?.language]?.name||pack?.name;
  const title=i?.t(($) => $['core-toolbar-title'])||'桌宠操作';
  document.title=name?name+' · '+title:title;
  render();
 }
 window.desketI18n?.on('languageChanged',labels);
 api.onToolbarLayout(next=>{layout=next;render();});api.onUpdate(next=>{state=next;render();});
 void api.currentRoleTheme().then(theme=>{themedBadge=theme?.badge;render();}).catch(()=>{});
 $('#badge').onclick=()=>api.toolbarMenu('toggle');
 $('#file-search').onclick=()=>api.openFileSearch();
 $('#feed').onclick=()=>{api.toolbarMenu('collapse');api.action('feed');};$('#rest').onclick=()=>{api.toolbarMenu('collapse');api.action('rest');};$('#chat').onclick=()=>{api.openMini();api.toolbarMenu('collapse');};$('#hide').onclick=()=>{api.toolbarMenu('collapse');api.hide();};
 document.body.onpointerenter=()=>api.toolbar(true);document.body.onpointerleave=()=>api.toolbar(false);document.addEventListener('focusin',()=>api.toolbar(true));document.addEventListener('focusout',e=>{if(!e.relatedTarget)api.toolbar(false);});document.addEventListener('keydown',e=>{if(e.key==='Escape')api.toolbarMenu('collapse');});document.addEventListener('contextmenu',e=>{e.preventDefault();api.menu();});
 pack=await api.characterPack();
 if(!state){const initial=await api.get();state??=initial;}
 labels();window.__toolbarReady=true;
})();
