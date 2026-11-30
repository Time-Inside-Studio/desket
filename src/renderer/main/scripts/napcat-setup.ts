// @ts-nocheck — Legacy browser script or shared CommonJS module.
(()=>{if(window.desket.platformManaged)return;
  const api=window.desket,host=document.getElementById('qq-options');if(!api.napcat||!host)return;
  const section=document.getElementById('napcat-options');if(!section)return;
  const $=id=>section.querySelector('#'+id),form=$('napcat-address'),status=$('napcat-status');
  const installButton=$('napcat-install'),autoStart=form.elements.autoStart;
  let lastShow=null,noticeText='',noticeValues={};
  const tr = (value, values = {}) => typeof value === 'function' ? window.panelTranslate?.(value, values) ?? '' : String(value ?? '');
  const notice=(text,values={})=>{noticeText=text;noticeValues=values;status.textContent=tr(text,values);};
  async function run(action,input){const result=await api.napcat(action,input);if(result.error)throw Error(result.error);return result;}
  function show(value){
    lastShow=value;
    const ready=value.ready??value.downloaded;
    installButton.disabled=ready||!value.bundled||!!value.installing||installing;
    installButton.textContent=tr(value.installing||installing?(($) => $['panel-installing']):ready?(($) => $['panel-napcat-installed']):(($) => $['panel-install-napcat']));
    $('napcat-start').disabled=!ready||value.installing||installing||value.starting||value.process?.state==='running'||!!value.admin?.reachable||value.bridge?.state==='connected';
    $('napcat-start').textContent=tr(value.starting&&value.process?.state!=='running'?(($) => $['panel-starting']):(($) => $['panel-start-napcat']));
    if(!value.process)return;
    $('napcat-log').textContent=tr((($) => $['panel-background-startup-log-may-contain-an-admin-token-keep-private']),{log:value.log});
    const health=[];
    const row=(label,text,ok)=>health.push({label:tr(label),text:tr(text||(($) => $['panel-unknown-status'])),ok});
    row((($) => $['panel-process']),({running:(($) => $['panel-running']),stopped:value.starting?(($) => $['panel-starting-waiting-for-process']):(($) => $['panel-not-running']),unknown:(($) => $['panel-check-failed-does-not-mean-stopped'])})[value.process.state],value.process.state==='running');
    row((($) => $['panel-admin-page']),value.admin.reachable?(($) => $['panel-reachable']):(($) => $['panel-no-response-check-the-admin-address-or-wait-for-startup']),value.admin.reachable);
    row((($) => $['panel-onebot-service']),({connected:value.bridge.bound?(value.bridge.listening?(($) => $['panel-connected-and-bound-companion-event-listener-running']):(($) => $['panel-service-connected-but-companion-event-listener-is-stopped'])):(($) => $['panel-service-responded-account-binding-is-not-confirmed']),offline:(($) => $['panel-not-connected-check-http-service-token-and-qq-login']),mismatch:(($) => $['panel-logged-in-account-differs-from-the-bound-account']),unconfigured:(($) => $['panel-companion-qq-module-is-not-ready']),changed:(($) => $['panel-settings-changed-check-again'])})[value.bridge.state]||(($) => $['panel-unknown-status']),value.bridge.state==='connected'&&value.bridge.bound&&value.bridge.listening);
    if(value.process.state==='stopped'&&value.admin.reachable)row((($) => $['panel-notice']),(($) => $['panel-the-admin-page-responded-but-no-process-was-found-in-this-installation-directory-it-may-have-been-started-elsewhere']),false);
    window.characterSettingsLists.health(health);
  }
  form.onsubmit=async event=>{event.preventDefault();try{const value=await run('save',{url:form.elements.url.value,autoStart:autoStart.checked});form.elements.url.value=value.url;autoStart.checked=value.autoStart;notice(value.autoStart?(($) => $['panel-saved-next-time-the-companion-starts-napcat-will-start-automatically-and-try-to-restore-the-enabled-bound-qq-account']):(($) => $['panel-saved-start-napcat-manually-next-time']));}catch(error){notice(error.message);}};
  function button(id,action){$(id).onclick=async()=>{const button=$(id);button.disabled=true;try{await run(action);notice(action==='open'?(($) => $['panel-requested-the-browser-to-open-the-saved-admin-address-if-unavailable-start-napcat-and-check-the-admin-port']):(($) => $['panel-opened-the-napcat-installation-directory']));}catch(error){notice(error.message);}finally{button.disabled=false;}};}
  button('napcat-folder','folder');button('napcat-open','open');
  let checking=false,launching=false,installing=false;
  installButton.onclick=async()=>{
    if(installing||launching)return;installing=true;installButton.disabled=true;installButton.textContent=tr((($) => $['panel-installing']));$('napcat-start').disabled=true;
    notice((($) => $['panel-verifying-and-extracting-bundled-napcat-the-first-installation-needs-about-350-mb']));
    try{const value=await run('install');notice(value.alreadyInstalled?(($) => $['panel-existing-complete-installation-detected-files-were-not-overwritten']):(($) => $['panel-installation-complete-and-detected-by-the-companion-you-can-start-napcat']),{folder:value.folder});}
    catch(error){notice(error.message);}
    finally{installing=false;try{show(await run('status'));}catch{installButton.disabled=false;installButton.textContent=tr((($) => $['panel-install-napcat']));}}
  };
  async function check(manual=false){
    if(checking||launching||installing)return;checking=true;$('napcat-check').disabled=true;
    if(manual)notice((($) => $['panel-checking-the-process-and-local-services']));
    try{const value=await run('check');if(installing)return;show(value);if(value.startupError)notice((($) => $['panel-automatic-recovery-did-not-complete-start-manually-and-check-again']),{error:value.startupError});else if(manual)notice((($) => $['panel-check-complete-a-running-process-does-not-guarantee-qq-is-logged-in-also-check-the-service-status']));}
    catch(error){notice(error.message);}
    finally{checking=false;$('napcat-check').disabled=false;}
  }
  $('napcat-check').onclick=()=>check(true);
  $('napcat-start').onclick=async()=>{
    if(launching||checking||installing)return;launching=true;$('napcat-start').disabled=true;
    notice((($) => $['panel-checking-whether-napcat-is-already-running']));
    try{const value=await run('start');show(value);if(value.alreadyRunning)notice((($) => $['panel-a-running-process-or-service-was-detected-no-duplicate-was-started']));else notice((($) => $['panel-background-startup-requested-if-enabled-and-bound-the-original-account-will-be-restored-when-possible-if-still-logged-out-open-the-browser-configuration-page-startup-log']),{log:value.log});}
    catch(error){notice(error.message);$('napcat-start').disabled=false;}
    finally{launching=false;}
  };
  run('status').then(value=>{show(value);form.elements.url.value=value.url;autoStart.checked=value.autoStart;if(value.ready)notice((($) => $['panel-napcat-found']),{folder:value.folder});else if(value.bundled)notice((($) => $['panel-bundled-napcat-v-is-ready-to-install-installation-location']),{version:value.version,folder:value.installFolder});else notice((($) => $['panel-offline-installer-not-found-extract-the-complete-companion-package-again']));return check();}).catch(error=>{notice(error.message);});
  window.desketI18n?.on('languageChanged',()=>{if(lastShow)show(lastShow);if(noticeText)notice(noticeText,noticeValues);});
  host.addEventListener('toggle',()=>{if(host.open)check();});
  setInterval(()=>{if(host.open&&document.visibilityState==='visible'&&section.offsetParent!==null)check();},10000);
})();
