// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable eslint/no-unused-vars */
(async()=>{
  const api=window.desket,$=s=>document.querySelector(s);let state=await api.get(),error='',appearanceNotice='',composing=false,settling=false,pending='',sizeKey='',draftTimer;
  const message=$('#message'),action=$('#action');message.value=state.composerDraft||'';action.value=state.composerActionDraft||'';
  const pack=await api.characterPack();
  window.syncChatActionDraft?.(action.value);
  void api.currentRoleTheme?.().then(window.renderMiniTheme).catch(()=>{});
  function labels(){const i=window.desketI18n,name=pack.presentation?.localized?.[i?.language]?.name||pack.name;document.title=name+' · '+(i?.t(($) => $['core-toolbar-quick'])||'快速聊天');message.placeholder=i?.t(($) => $['core-chat-message-placeholder'],{name})||'和'+name+'说点什么……';message.setAttribute('aria-label',i?.t(($) => $['core-chat-message-label'],{name})||'对'+name+'说的话');}
  window.desketI18n?.on('languageChanged',()=>{labels();render(state);});labels();
  function draft(){clearTimeout(draftTimer);api.composerDraft({dialogue:message.value,action:action.value});}
  function size(){for(const field of [message,action]){field.style.height='35px';const height=Math.min(81,Math.max(35,field.scrollHeight));field.style.height=height+'px';field.style.overflowY=field.scrollHeight>81?'auto':'hidden';}const h=Math.ceil($('#form').getBoundingClientRect().height+6);if(sizeKey!==h){sizeKey=h;api.composerSize({height:h});}}
  let sizeFrame=0;
  function scheduleSize(){if(!sizeFrame)sizeFrame=requestAnimationFrame(()=>{sizeFrame=0;size();});}
  // Edge layout and font loading can reflow text without an input/state event.
  window.addEventListener('resize',scheduleSize);new ResizeObserver(scheduleSize).observe($('#form'));
  document.fonts.ready.then(scheduleSize);
  function render(next){state=next;const i=window.desketI18n,unconfigured=!state.ai.baseUrl||!state.ai.model;$('#send').hidden=state.busy;$('#send').disabled=state.busy;$('#cancel').hidden=!state.busy;$('#status').textContent=error||appearanceNotice||(state.busy?(state.chatPending?.draft?(i?.t(($) => $['core-chat-draft'],{text:state.chatPending.draft})||'生成中草稿：'+state.chatPending.draft):'')||(window.desketChatPhase?.(state.chatPending?.phase)||state.chatPending?.phase||i?.t(($) => $['core-chat-waiting'])||'等待回复')+'…':unconfigured?(i?.t(($) => $['core-chat-not-configured'])||'本地互动可用，聊天需先设置接口。'):state.journalError||'');$('#status-row').hidden=!$('#status').textContent;$('#status-row').classList.toggle('error',!!error||!!state.journalError);$('#settings').hidden=!unconfigured;size();}
  DesketChatInput.wire($('#form'),()=>{size();clearTimeout(draftTimer);draftTimer=setTimeout(draft,150);});
  if(pack.characterId===DesketChatWardrobe.characterId)try{DesketChatWardrobe.wire($('#form'),await api.characterResource('appearance'),()=>state,pack);}catch{}
  $('#form').onsubmit=async e=>{e.preventDefault();const entry=DesketChatInput.capture($('#form'));if((!entry.dialogue.trim()&&!entry.action.trim())||state.busy||pending)return;try{DesketChatInput.normalize(entry.payload);}catch(e){error=e.message;render(state);return;}if(!state.ai.baseUrl||!state.ai.model){error=window.desketI18n?.t(($) => $['core-chat-setup-required'])||'先设置接口和模型，就能开始聊天。';render(state);return;}pending='sending';error='';appearanceNotice='';DesketChatInput.clear($('#form'),entry);window.syncChatActionDraft?.(action.value);draft();render({...state,busy:true});try{const result=await api.chat(entry.payload);if(result.error){error=result.error;if(!message.value&&!action.value){message.value=entry.dialogue;action.value=entry.action;window.syncChatActionDraft?.(action.value);draft();}}else{appearanceNotice=result.notice||'';}}catch{error=window.desketI18n?.t(($) => $['core-chat-disconnected'])||'连接中断，请稍后重试。';if(!message.value&&!action.value){message.value=entry.dialogue;action.value=entry.action;window.syncChatActionDraft?.(action.value);draft();}}finally{pending='';render(await api.get());}};
  $('#cancel').onclick=()=>api.cancelChat();$('#close').onclick=()=>{draft();api.closeMini();};$('#settings').onclick=()=>api.openPanel('settings');document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){draft();api.closeMini();}});
  $('#open-dialogue').onclick=()=>{draft();api.openLongChat();};
  api.onUpdate(next=>{if(state.appearanceDiagnostic?.status==='held'&&!next.appearanceDiagnostic)appearanceNotice='';render(next);});api.onComposerFocus(()=>{scheduleSize();message.focus();});api.onActivity(a=>{if(!a.active)draft();else scheduleSize();});render(state);message.focus();window.__miniReady=true;api.composerReady();
})();
