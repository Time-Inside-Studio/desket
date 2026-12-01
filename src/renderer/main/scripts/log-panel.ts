// @ts-nocheck — Legacy browser script or shared CommonJS module.
(()=>{
  const api=window.desket,$=id=>document.getElementById(id);
  let active=false,data={rows:[]},filtered=[],timer=null,loading=false,again=false,statusKey='',aboutKey='',aboutValues={};
  const tr = (value, values = {}) => typeof value === 'function' ? window.panelTranslate?.(value, values) ?? '' : String(value ?? '');
  const status=key=>{statusKey=key;$('model-log-status').textContent=tr(key);};
  const rawStatus=text=>{statusKey='';$('model-log-status').textContent=text;};
  const aboutStatus=(key,values={})=>{aboutKey=key;aboutValues=values;if($('about-status'))$('about-status').textContent=tr(key,values);};
  let aboutReady=false,aboutLoading=false;
  async function loadAbout(){
    if(aboutReady||aboutLoading||!$('app-about'))return;aboutLoading=true;
    aboutStatus((($) => $['panel-loading-version-and-component-information']));if($('about-retry'))$('about-retry').hidden=true;
    try{
      const info=await api.about();if(info.error)throw Error(info.error);
      window.renderPanelAbout(info);
      aboutStatus((($) => $['panel-listed-main-runtime-components-and-direct-dependencies']),{count:info.components.length});aboutReady=true;
    }catch(error){if(error.message){aboutKey='';if($('about-status'))$('about-status').textContent=error.message;}else aboutStatus((($) => $['panel-version-and-component-information-is-temporarily-unavailable']));if($('about-retry'))$('about-retry').hidden=false;}
    finally{aboutLoading=false;}
  }
  $('app-about')?.addEventListener('toggle',()=>{if($('app-about').open)void loadAbout();});
  if($('about-retry'))$('about-retry').onclick=loadAbout;
  $('usage-day').onchange=render;
  $('usage-price').onsubmit=async e=>{e.preventDefault();const f=e.target.elements;try{data=await api.logs('price',{model:f.model.value,input:Number(f.input.value),output:Number(f.output.value),currency:f.currency.value});if(data.error)throw Error(data.error);render();status((($) => $['panel-estimated-prices-saved-no-model-request-was-made']));}catch(error){rawStatus(error.message);}};
  function renderCount(){$('model-log-count').textContent=tr(($) => $['panel-entries-updated-locally'],{filtered:filtered.length,total:data.rows.length});}
  function render(){
    $('model-log-level').value=data.level;
    const filter=$('model-log-filter').value;
    filtered=data.rows.filter(r=>filter==='all'||filter==='issues'&&(['error','cancelled','interrupted'].includes(r.status)||r.diagnostic?.fallback||r.diagnostic?.reason&&!['model','disabled'].includes(r.diagnostic.reason))||r.role===filter);
    renderCount();
    $('model-log-copy').disabled=!filtered.length;
    const usage=(data.totals||[]).filter(item=>!$('usage-day').value||item.day===$('usage-day').value).slice(-100).reverse();
    window.renderModelLogs({rows:filtered,level:data.level,usage,prices:data.prices||[],copy:copyRows});
    if(data.error)rawStatus(data.error);
    window.__modelLogsReady=true;
  }
  async function refresh(){
    if(loading){again=true;return;}loading=true;
    try{const result=await api.logs('view');if(result.error&&!result.rows)throw Error(result.error);data=result;render();}
    catch(error){if(error.message)rawStatus(error.message);else status((($) => $['panel-logs-are-temporarily-unavailable']));}
    finally{loading=false;if(again){again=false;if(active)refresh();}}
  }
  async function copyRows(ids){
    try{const result=await api.logs('copy',ids);if(result.error)rawStatus(result.error);else status((($) => $['panel-copied-to-the-clipboard-review-private-content-before-sharing-for-debugging']));}catch{status((($) => $['panel-copy-failed-try-again']));}
  }
  $('model-log-filter').onchange=render;
  $('model-log-refresh').onclick=refresh;
  $('model-log-copy').onclick=()=>copyRows(filtered.map(r=>r.id));
  $('model-log-clear').onclick=async()=>{
    if(!await api.confirm(tr(($) => $['panel-clear-local-model-logs-chat-history-configuration-and-api-keys-will-be-retained'])))return;
    try{const result=await api.logs('clear');if(result.error&&!result.rows)throw Error(result.error);data=result;render();if(result.error)rawStatus(result.error);else status((($) => $['panel-logs-cleared']));}catch(error){rawStatus(error.message);}
  };
  $('model-log-level').onchange=async()=>{
    const select=$('model-log-level');select.disabled=true;
    try{const result=await api.logs('level',select.value);if(result.error&&!result.rows)throw Error(result.error);data=result;render();if(result.error)rawStatus(result.error);else status(data.level==='detailed'?(($) => $['panel-detailed-logging-is-enabled-new-requests-may-contain-private-chat-review-them-before-sharing']):data.level==='off'?(($) => $['panel-new-logging-is-disabled-existing-records-are-retained-and-can-be-cleared-separately']):(($) => $['panel-basic-logging-is-enabled-new-conversation-text-is-not-recorded']));}catch(error){select.value=data.level;rawStatus(error.message);}finally{select.disabled=false;}
  };
  api.onLogs(()=>{if(!active||timer)return;timer=setTimeout(()=>{timer=null;if(active)refresh();},120);});
  window.desketI18n?.on('languageChanged',()=>{if(statusKey)status(statusKey);if(aboutKey)aboutStatus(aboutKey,aboutValues);if(window.__modelLogsReady)renderCount();});
  window.DesketLogPanel={activate(value){active=value;if(active)refresh();else{clearTimeout(timer);timer=null;}}};
})();
