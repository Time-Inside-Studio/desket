// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable eslint/no-unused-vars */
(async()=>{
 const api=window.desket,$=s=>document.querySelector(s),input=$('#message');let state=await api.get(),rows=[],revision=-1,epoch=0,renderKey='',pending='',error='',composing=false,settling=false;
 const pack=await api.characterPack();
 window.renderLongChatPack?.(pack);
 void api.currentRoleTheme?.().then(window.renderLongChatTheme).catch(()=>{});
 const roleName=()=>pack.presentation?.localized?.[window.desketI18n?.language]?.name||pack.name;
 function labels(){const i=window.desketI18n,name=roleName();document.title=name+' · '+(i?.t(($) => $['core-chat-title'])||'对话窗口');$('#chat-head').setAttribute('aria-label',i?.t(($) => $['core-chat-expression'],{name})||name+'当前的表情');$('#current-reply').setAttribute('aria-label',i?.t(($) => $['core-chat-latest-reply'],{name})||name+'的最新回复');input.setAttribute('aria-label',i?.t(($) => $['core-chat-message-label'],{name})||'对'+name+'说的话');if($('#current-text').classList.contains('placeholder'))$('#current-text').textContent=i?.t(($) => $['core-chat-reply-placeholder'],{name})||name+'的回复会显示在这里。';renderKey='';draw();}
 const manifest=await window.desket.characterResource('appearance').then(manifest=>window.DesketComposition.configureManifest(manifest)),avatars=new DesketChatAvatars(manifest,$('#chat-head'),row=>{const text=$('#current-text'),name=roleName();text.textContent=row?.text||window.desketI18n?.t(($) => $['core-chat-reply-placeholder'],{name})||name+'的回复会显示在这里。';text.classList.toggle('placeholder',!row);$('#current-reply').dataset.id=row?.id||'';$('#current-reply').scrollTop=0;});await avatars.update(state);window.__longChatHead=avatars;let clearRevision=state.chatClearRevision;
 function fitInput(){for(const field of [input,$('#action')]){const style=getComputedStyle(field),line=parseFloat(style.lineHeight)||27;field.style.height='0px';field.style.height=Math.min(line*4+4,Math.max(line*2+4,field.scrollHeight))+'px';}}
 let inputSizeFrame=0;
 function scheduleFitInput(){if(!inputSizeFrame)inputSizeFrame=requestAnimationFrame(()=>{inputSizeFrame=0;fitInput();});}
 // Resize outside the observer callback so input reflow cannot recurse in one frame.
 DesketChatInput.wire($('#form'),fitInput);new ResizeObserver(scheduleFitInput).observe($('#form'));window.addEventListener('beforeunload',()=>avatars.dispose());
 if(pack.characterId===DesketChatWardrobe.characterId)DesketChatWardrobe.wire($('#form'),manifest,()=>state,pack);
 async function remember(row,memoryOwner){
  if(!await api.confirm(window.desketI18n?.t(($) => $['core-chat-remember-confirm'])||'将这条用户消息交给已配置的记忆模型整理？会产生一次请求。'))return;
  if(memoryOwner!==state.companion?.memoryOwner||state.companion?.memoryEnabled===false)return;
  try{const result=await api.companion('memory:remember',{text:row.text,sourceId:row.id,memoryOwner});error=result.error||window.desketI18n?.t(($) => $['core-chat-remembered'])||'已整理，可在偏好设置查看记忆及待确认事件。';}
  catch{error=window.desketI18n?.t(($) => $['core-chat-remember-error'])||'记忆整理失败';}
  render(state);
 }
 function draw(){
  const key=JSON.stringify([rows.map(r=>r.id),state.chatPending?.id,state.chatPending?.draft,state.busy,state.companion?.memoryOwner,state.companion?.memoryEnabled]);
  if(key===renderKey)return;renderKey=key;
  const log=$('#conversation'),bottom=log.scrollHeight-log.scrollTop-log.clientHeight<70,top=log.scrollTop;
  window.renderLongChatMessages({rows,name:roleName(),busy:state.busy,pending:state.chatPending,memoryOwner:state.companion?.memoryOwner,memoryEnabled:state.companion?.memoryEnabled,remember});
  log.scrollTop=bottom?log.scrollHeight:top;$('#latest').hidden=bottom;
 }
 async function render(next){state=next;const i=window.desketI18n;if(clearRevision!==state.chatClearRevision){clearRevision=state.chatClearRevision;avatars.clear();}avatars.update(state);$('#send').disabled=state.dialogueEnabled===false||state.busy||!!pending;$('#cancel').hidden=!state.busy;$('#settings').hidden=!!(state.ai.baseUrl&&state.ai.model);$('#status').textContent=error||(state.dialogueEnabled===false?(i?.t(($) => $['core-chat-disabled'])||'角色对话插件已停用，聊天记录仍可查看。'):state.busy||pending?(window.desketChatPhase?.(state.chatPending?.phase)||state.chatPending?.phase||i?.t(($) => $['core-chat-waiting'])||'等待回复')+'…':!state.ai.baseUrl||!state.ai.model?(i?.t(($) => $['core-chat-not-configured'])||'聊天需先设置接口，本地互动仍可用。'):'');$('#form').classList.toggle('error',!!error);$('.composer-footer').hidden=!$('#status').textContent&&$('#settings').hidden&&$('#cancel').hidden;$('#form').setAttribute('aria-busy',String(state.busy||!!pending));if(revision!==state.chatRevision){const id=++epoch;const data=await api.chatSession();if(id!==epoch)return;rows=data.rows;revision=data.revision;avatars.sync(rows);}draw();}
 $('#form').onsubmit=async e=>{e.preventDefault();const draft=DesketChatInput.capture($('#form'));if((!draft.dialogue.trim()&&!draft.action.trim())||state.busy||pending)return;try{DesketChatInput.normalize(draft.payload);}catch(e){error=e.message;render(state);return;}if(!state.ai.baseUrl||!state.ai.model){error=window.desketI18n?.t(($) => $['core-chat-setup-required'])||'先在偏好设置中填写接口和模型。';render(state);return;}error='';pending='sending';render(state);try{const r=await api.chat(draft.payload);if(r.error)error=r.error;else{DesketChatInput.clear($('#form'),draft);window.syncChatActionDraft?.($('#action').value);fitInput();}}catch{error=window.desketI18n?.t(($) => $['core-chat-disconnected'])||'连接中断，请稍后重试。';}finally{pending='';await render(await api.get());}};
 api.onPresentation?.(update=>avatars.patch(update));
 let surfaceActive=true;const playbackActivity=()=>surfaceActive&&!document.hidden?avatars.resume():avatars.pause();
 api.onSpeech(line=>avatars.receive(line));api.onActivity(({active})=>{surfaceActive=active;playbackActivity();});document.addEventListener('visibilitychange',playbackActivity);
 $('#cancel').onclick=()=>api.cancelChat();$('#close').onclick=()=>api.closeLongChat();$('#records').onclick=()=>api.openPanel('chat');$('#settings').onclick=()=>api.openPanel('settings');$('#latest').onclick=()=>{$('#conversation').scrollTop=$('#conversation').scrollHeight;$('#latest').hidden=true;};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing)api.closeLongChat();});window.desketI18n?.on('languageChanged',()=>{labels();void render(state);});labels();api.onUpdate(render);await render(state);fitInput();input.focus();window.__longChatReady=true;
})();
