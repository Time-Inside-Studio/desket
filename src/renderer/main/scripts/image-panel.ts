// @ts-nocheck — Legacy browser script or shared CommonJS module.
(async()=>{if(window.desket.platformManaged)return;
  const api=window.desket;if(!api.companion)return;
  const host=document.getElementById('image-options');if(!host)return;
  const $=s=>host.querySelector(s),form=$('#image-form'),status=$('#image-status');let models=[],candidates=[],serial=0,busy=false,dirty=false,keyView=null,noticeText='',noticeValues={};
  const tr = (value, values = {}) => typeof value === 'function' ? window.panelTranslate?.(value, values) ?? '' : String(value ?? '');
  const notice=(text,values={})=>{noticeText=text;noticeValues=values;status.textContent=tr(text,values);};
  async function run(command,input){const result=await api.companion(command,input);if(result.error)throw Error(result.error);return result;}
  const input=()=>({baseUrl:form.elements.baseUrl.value,apiKey:form.elements.apiKey.value,model:form.elements.model.value});
  function pending(value){busy=value;$('#image-models').disabled=value;$('#image-cancel').disabled=!value;}
  function clearResults(){models=[];candidates=[];$('#image-results').hidden=true;window.renderWindowOptions('image-model-list',[]);}
  function renderCount(){$('#image-count').textContent=tr((($) => $['panel-the-service-returned-models-are-name-based-candidates-and-match-the-filter-none-have-been-tested-for-image-generation']),{total:models.length,candidates:candidates.length,shown:$('#image-model-list').options.length});}
  function render(){const filter=$('#image-filter').value.trim().toLowerCase(),only=$('#image-candidates').checked,list=$('#image-model-list');window.renderWindowOptions('image-model-list',models.filter(id=>(!only||candidates.includes(id))&&id.toLowerCase().includes(filter)).map(id=>({value:id,label:id})));renderCount();$('#image-select').disabled=!list.options.length;if(list.options.length)list.selectedIndex=0;}
  function keyStatus(d){keyView=d;$('#image-key-status').textContent=tr(d.hasKey?(d.keyPersisted?(($) => $['panel-the-key-is-encrypted-and-saved-it-will-not-be-displayed-in-the-window']):(($) => $['panel-system-encryption-is-unavailable-the-key-remains-in-memory-for-this-session-and-must-be-entered-again-after-exit'])):(($) => $['panel-no-key-is-saved-local-services-that-require-no-key-are-also-supported']));}
  async function refresh(){const d=await run('view');keyStatus(d.image);if(!dirty){form.elements.baseUrl.value=d.image.baseUrl||'';form.elements.model.value=d.image.model||'';}}
  form.addEventListener('input',()=>{dirty=true;serial++;clearResults();if(busy){void run('image:cancel').catch(e=>notice(e.message));notice((($) => $['panel-settings-changed-previous-search-results-are-invalid']));}});
  form.onsubmit=async e=>{e.preventDefault();serial++;clearResults();try{const d=await run('image:save',input());dirty=false;form.elements.apiKey.value='';form.elements.baseUrl.value=d.image.baseUrl;form.elements.model.value=d.image.model;keyStatus(d.image);notice((($) => $['panel-image-generation-settings-saved-choose-retrieve-models-to-list-models-without-generating-images']));}catch(e){notice(e.message);}};
  $('#image-clear').onclick=async()=>{if(!await api.confirm(tr((($) => $['panel-clear-the-saved-image-service-key-other-model-settings-are-unaffected']))))return;serial++;clearResults();try{const d=await run('image:save',{...input(),apiKey:'',clearKey:true});form.elements.apiKey.value='';keyStatus(d.image);notice((($) => $['panel-image-service-key-cleared']));}catch(e){notice(e.message);}};
  $('#image-models').onclick=async()=>{if(!form.reportValidity())return;const version=++serial;clearResults();pending(true);notice((($) => $['panel-retrieving-models-get-models-up-to-20-seconds-v1-models-is-tried-only-after-a-404-405-at-the-root']));try{const result=await run('image:models',input());if(version!==serial)return;models=result.models;candidates=result.candidates;$('#image-results').hidden=false;render();notice((($) => $['panel-model-list-retrieved-without-an-image-generation-request-retrieval-does-not-save-settings-save-after-choosing-a-model-list-url']),{url:result.baseUrl+'/models'});}catch(e){if(version===serial)notice(e.message);}finally{pending(false);}};
  $('#image-cancel').onclick=async()=>{serial++;try{await run('image:cancel');notice((($) => $['panel-retrieval-canceled-old-results-will-not-be-applied']));}catch(e){notice(e.message);}};
  $('#image-filter').oninput=render;$('#image-candidates').onchange=render;
  function select(){const value=$('#image-model-list').value;if(value){form.elements.model.value=value;dirty=true;notice((($) => $['panel-model-id-filled-in-but-not-saved-image-generation-capability-has-not-been-verified']));}}
  $('#image-select').onclick=select;$('#image-model-list').ondblclick=select;
  window.desketI18n?.on('languageChanged',()=>{if(keyView)keyStatus(keyView);if(noticeText)notice(noticeText,noticeValues);if(!$('#image-results').hidden)renderCount();});
  host.ontoggle=()=>{if(host.open)refresh().catch(e=>notice(e.message));};await refresh().catch(e=>notice(e.message));window.__imageReady=true;
})();
