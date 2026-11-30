// @ts-nocheck — Legacy browser script or shared CommonJS module.
(async()=>{if(window.desket.platformManaged)return;
  const api=window.desket;if(!api.companion)return;const host=document.getElementById('qq-options');if(!host)return;
  const $=s=>host.querySelector(s),form=$('#qq-form'),status=$('#qq-status');let proof=null,revision=-1,loading=false,lastVision=null,lastView=null,noticeText='',noticeValues={};
  const tr = (value, values = {}) => typeof value === 'function' ? window.panelTranslate?.(value, values) ?? '' : String(value ?? '');
  function paintVision(s){lastVision=s;$('#qq-vision-status').textContent=(s.aiVisionStatus?(window.panelVisionStatus?.(s.aiVisionStatus)||s.aiVisionStatus):tr((($) => $['panel-image-understanding-has-not-been-verified-images-are-not-uploaded-by-default'])))+' '+tr((($) => $['panel-configure-or-test-it-under-text-chat-up-to-three-gif-frames-are-sampled-locally-and-combined-for-recognition']));}
  api.get().then(paintVision).catch(()=>{if(window.desket.platformManaged)return;});
  const fields=['baseUrl','player','eventPort','minHours','maxHours','quietStart','quietEnd'];
  function notice(text,values={}){noticeText=text;noticeValues=values;status.textContent=tr(text,values);}
  async function run(command,input){const result=await api.companion(command,input);if(result.error)throw Error(result.error);return result;}
  function input(){return {...Object.fromEntries(fields.map(k=>[k,form.elements[k].value])),token:form.elements.token.value,eventSecret:form.elements.eventSecret.value,enabled:form.elements.enabled.checked,proactive:form.elements.proactive.checked};}
  async function action(fn){try{await fn();await refresh();}catch(error){notice(error.message);}}
  const bind=$('#qq-bind');
  function wire(id,fn){const button=$(id);button.onclick=async()=>{button.disabled=true;try{await action(fn);}finally{button.disabled=false;}};}
  wire('#qq-test',async()=>{notice((($) => $['panel-reading-the-bridge-login-account']));proof=await run('qq:test');notice((($) => $['panel-bridge-account-player-verify-them-and-confirm-the-binding']),{self:proof.self,nickname:proof.nickname,player:form.elements.player.value});bind.hidden=false;});
  wire('#qq-bind',async()=>{if(!proof)return;if(!await api.confirm(tr((($) => $['panel-third-party-qq-access-carries-account-restriction-risks-confirm-as-the-companion-account-and-as-the-only-player-once-bound-private-messages-can-be-received-and-answered-by-the-dialogue-model']),{self:proof.self,player:form.elements.player.value})))return;await run('qq:bind',{self:proof.self,confirmed:true});proof=null;bind.hidden=true;notice((($) => $['panel-binding-confirmed-and-local-event-listening-started-complete-napcat-event-reporting-configuration-then-send-a-private-message-to-verify-it']));});bind.hidden=true;
  wire('#qq-clear',async()=>{if(!await api.confirm(tr((($) => $['panel-clear-the-access-token-and-event-secret-and-disable-the-bridge']))))return;await run('qq:save',{...input(),enabled:false,proactive:false,token:'',eventSecret:'',clearToken:true,clearSecret:true});form.elements.token.value='';form.elements.eventSecret.value='';proof=null;bind.hidden=true;notice((($) => $['panel-bridge-credentials-cleared-configure-and-bind-again']));});
  form.onsubmit=async e=>{e.preventDefault();try{await run('qq:save',input());form.elements.token.value='';form.elements.eventSecret.value='';proof=null;bind.hidden=true;await refresh();notice((($) => $['panel-qq-settings-saved-test-and-confirm-the-binding-on-first-use-or-after-changing-identities']));}catch(e){notice(e.message);}};
  $('#qq-disable').onclick=async()=>{try{await run('qq:disable');await refresh();notice((($) => $['panel-qq-disabled-event-listening-and-proactive-tasks-stopped']));}catch(e){notice(e.message);}};
  function renderView(d){const q=d.qq,s=d.qqStatus||{};
    $('#qq-callback').textContent=tr((($) => $['panel-connection-credentials-help']),{url:s.eventUrl||'http://127.0.0.1:3001/onebot/events',token:tr(s.hasToken?(($) => $['panel-saved']):(($) => $['panel-not-set'])),secret:tr(s.hasEventSecret?(($) => $['panel-saved']):(($) => $['panel-not-set']))});
    $('#qq-summary').textContent=[tr(q.enabled?(($) => $['panel-bridge-enabled']):(($) => $['panel-bridge-disabled'])),s.bound?tr((($) => $['panel-bound-account-player']),{self:q.self,player:q.player}):tr((($) => $['panel-binding-not-confirmed'])),tr(s.listening?(($) => $['panel-event-listener-running']):(($) => $['panel-event-listener-stopped'])),tr(s.connected?(($) => $['panel-latest-connection-check-succeeded']):(($) => $['panel-not-connected-or-not-checked'])),tr((($) => $['panel-proactive-generation-attempts']),{day:d.proactive.day||tr((($) => $['panel-not-started-today'])),count:d.proactive.attempts})].join(' · ')+(s.error?'；'+s.error:'');
    window.characterSettingsLists.outbox([...d.outbox].reverse().slice(0,50).map(item=>{
      const retryable=['failed','uncertain'].includes(item.status);
      const kind={reply:(($) => $['panel-private-reply']),event:(($) => $['panel-important-event']),proactive:(($) => $['panel-proactive-check-in'])}[item.kind];
      const state={pending:(($) => $['panel-pending']),sending:(($) => $['panel-sending']),sent:(($) => $['panel-sent']),failed:(($) => $['panel-send-failed']),uncertain:(($) => $['panel-delivery-uncertain-check-first']),expired:(($) => $['panel-expired-binding-changed'])}[item.status];
      const progress=item.parts?' · '+tr((($) => $['panel-sentences-sent']),{sent:item.partIndex,total:item.parts.length})+(retryable?' · '+tr((($) => $['panel-check-sentence']),{number:item.partIndex+1}):''):'';
      async function retry(){
        await action(async()=>{if(await api.confirm(tr((($) => $['panel-confirm-that-the-sentence-to-retry-was-not-received-in-qq-successfully-sent-sentences-will-not-be-resent-only-the-undelivered-portion-continues-without-calling-the-model']))))await run('qq:retry',{id:item.id,confirmed:true});});
      }
      return {id:item.id,title:(kind?tr(kind):item.kind)+' · '+(state?tr(state):item.status)+' · '+tr((($) => $['panel-player']),{player:item.player})+progress,text:item.text+(item.error?'（'+item.error+'）':''),retry:retryable?retry:undefined};
    }));
    const states={pending:(($) => $['panel-queued']),generating:(($) => $['panel-generating']),done:(($) => $['panel-reply-generated-see-outgoing-records-for-delivery']),failed:(($) => $['panel-incomplete-start-again-in-qq']),expired:(($) => $['panel-expired'])};
    window.characterSettingsLists.inbox([...(d.qqInbox||[])].reverse().slice(0,10).map(item=>(states[item.status]?tr(states[item.status]):item.status)+' · '+item.text.slice(0,100)+(item.notice?' · '+item.notice:'')+(item.error?' · '+item.error:'')));
  }
  async function refresh(){if(loading)return;loading=true;try{
    const d=await run('view'),q=d.qq;revision=d.revision;lastView=d;
    if(!form.contains(document.activeElement)){for(const k of fields)form.elements[k].value=q[k]??({eventPort:3001,minHours:2,maxHours:6}[k]||'');for(const k of ['enabled','proactive'])form.elements[k].checked=q[k];}
    renderView(d);
  }finally{loading=false;}}
  host.ontoggle=()=>{if(host.open)refresh().catch(e=>notice(e.message));};api.onUpdate(s=>{paintVision(s);if(host.open&&s.companion?.revision!==revision&&!host.contains(document.activeElement))refresh().catch(e=>notice(e.message));});window.desketI18n?.on('languageChanged',()=>{if(lastVision)paintVision(lastVision);if(lastView)renderView(lastView);if(noticeText)notice(noticeText,noticeValues);});window.__qqReady=true;
})();
