// @ts-nocheck — Legacy browser script or shared CommonJS module.
(()=>{if(window.desket.platformManaged)return;
  const api=window.desket;if(!api.worldbook)return;
  const host=document.getElementById('worldbook-options');if(!host)return;
  const $=id=>host.querySelector('#'+id),reasons={'book-disabled':(($) => $['panel-worldbook-disabled']),disabled:(($) => $['panel-entry-disabled']),always:(($) => $['panel-always-included']),keyword:(($) => $['panel-keyword-matched']),unmatched:(($) => $['panel-no-match']),budget:(($) => $['panel-not-included-budget-exhausted']),timeline:($) => $['panel-worldbook-outside-timeline']};
  let book=null,revision=null,selected=null,dirty=false,busy=false,pack=null,previewResult=null,previewDirty=false,statusText='',statusValues={};
  const tr = (value, values = {}) => typeof value === 'function' ? window.panelTranslate?.(value, values) ?? '' : String(value ?? '');
  function status(text,values={}){statusText=text;statusValues=values;$('wb-status').textContent=tr(text,values);}
  async function run(command,input){const result=await api.worldbook(command,input);if(result.error)throw Error(result.error);return result;}
  function clearPreview(){previewResult=null;$('wb-preview-summary').textContent='';window.characterSettingsLists.matches([]);$('wb-context').textContent=''; }
  function changed(){dirty=true;clearPreview();status((($) => $['panel-unsaved-changes-save-to-apply-them-from-the-next-conversation']));}
  function list(){
    window.renderWindowOptions('wb-list',book.entries.map(entry=>({value:entry.id,label:(entry.enabled?'':tr((($) => $['panel-disabled']))+' ')+(entry.always?tr((($) => $['panel-always']))+' ':'')+entry.title})));
    if(!book.entries.some(row=>row.id===selected))selected=book.entries[0]?.id||null;
    $('wb-list').value=selected||'';
  }
  function editor(){
    const entry=book.entries.find(row=>row.id===selected);$('wb-editor').hidden=!entry;if(!entry)return;
    $('wb-title').value=entry.title;$('wb-content').value=entry.content;$('wb-keywords').value=entry.keywords.join('\n');$('wb-priority').value=entry.priority;$('wb-entry-enabled').checked=entry.enabled;$('wb-always').checked=entry.always;$('wb-keywords').disabled=entry.always;
  }
  function owner(){const name=pack?.presentation?.localized?.[window.desketI18n?.language]?.name||pack?.name||tr((($) => $['panel-current-character']));$('wb-owner').textContent=tr((($) => $['panel-current-character-entries']),{name,count:book.entries.length});}
  function apply(result){book=result.book;revision=result.revision;dirty=false;$('wb-enabled').checked=book.enabled;$('wb-budget').value=book.budget;owner();list();editor();clearPreview();}
  async function task(fn){if(busy)return;busy=true;$('wb-controls').disabled=true;$('wb-reload').disabled=true;try{await fn();}catch(error){status(error.message);}finally{busy=false;$('wb-controls').disabled=!book;$('wb-reload').disabled=false;}}
  async function load(){if(dirty&&!await api.confirm(tr((($) => $['panel-reload-and-discard-unsaved-worldbook-changes']))))return;pack=await api.characterPack();const result=await run('get');apply(result);status(book.entries.length?(($) => $['panel-loaded-edit-and-save-to-apply-changes']):(($) => $['panel-no-entries-yet-choose-add-entry-to-begin']));}
  host.ontoggle=()=>{if(host.open&&!book)void task(load);};
  $('wb-reload').onclick=()=>task(load);
  $('wb-list').onchange=()=>{selected=$('wb-list').value;editor();};
  for(const id of ['wb-title','wb-content','wb-keywords','wb-priority','wb-entry-enabled','wb-always'])$(id).addEventListener('input',()=>{
    const entry=book.entries.find(row=>row.id===selected);if(!entry)return;
    Object.assign(entry,{title:$('wb-title').value,content:$('wb-content').value,keywords:$('wb-keywords').value.split(/[\n,，;；]/).map(word=>word.trim()).filter(Boolean),priority:Number($('wb-priority').value),enabled:$('wb-entry-enabled').checked,always:$('wb-always').checked});
    $('wb-keywords').disabled=entry.always;list();changed();
  });
  $('wb-enabled').onchange=()=>{book.enabled=$('wb-enabled').checked;changed();};
  $('wb-budget').oninput=()=>{book.budget=Number($('wb-budget').value);changed();};
  $('wb-query').oninput=clearPreview;
  $('wb-add').onclick=()=>{
    if(book.entries.length>=200){status((($) => $['panel-the-limit-is-200-entries-remove-an-entry-first']));return;}
    const entry={id:crypto.randomUUID(),title:'新条目',content:'',keywords:[],enabled:true,always:false,priority:0};book.entries.push(entry);selected=entry.id;list();editor();changed();$('wb-title').focus();
  };
  $('wb-delete').onclick=()=>task(async()=>{if(window.desket.platformManaged)return;const entry=book.entries.find(row=>row.id===selected);if(!entry||!await api.confirm(tr((($) => $['panel-delete-the-change-takes-effect-when-the-worldbook-is-saved']),{title:entry.title})))return;book.entries=book.entries.filter(row=>row.id!==selected);list();editor();changed();});
  $('wb-save').onclick=()=>task(async()=>{const result=await run('save',{book,revision});apply(result);status((($) => $['panel-worldbook-saved-changes-apply-from-the-next-text-conversation']));});
  $('wb-export').onclick=()=>task(async()=>{if(dirty){status((($) => $['panel-save-changes-before-exporting-the-worldbook']));return;}const result=await run('export');status(result.cancelled?(($) => $['panel-export-canceled']):(($) => $['panel-worldbook-json-exported']));});
  $('wb-import').onclick=()=>task(async()=>{
    const result=await run('import-preview');if(result.cancelled){status((($) => $['panel-import-canceled']));return;}
    if(!await api.confirm(tr((($) => $['panel-import-worldbook-entries-and-replace-the-current-character-s-saved-worldbook-continue']),{count:result.book.entries.length,discard:dirty?tr((($) => $['panel-and-discard-unsaved-changes'])):'',source:result.sourceCharacterId!==book.characterId?tr((($) => $['panel-the-source-character-differs-entries-will-be-saved-independently-for-the-current-character'])):''}))){status((($) => $['panel-import-canceled-current-content-retained']));return;}
    apply(await run('import-apply',{token:result.token}));status((($) => $['panel-worldbook-imported-and-saved-it-applies-from-the-next-text-conversation']));
  });
  function renderPreview(){const result=previewResult;if(!result)return;
    $('wb-preview-summary').textContent=tr(previewDirty?(($) => $['panel-current-unsaved-draft']):(($) => $['panel-saved-content']))+tr((($) => $['panel-included-characters']),{count:result.entries.filter(row=>row.included).length,used:result.used,budget:result.budget});
    window.characterSettingsLists.matches(result.entries.map(row=>row.title+'：'+(row.included?tr((($) => $['panel-included']))+' · ':'')+(reasons[row.reason]?tr(reasons[row.reason]):row.reason)+(row.reason==='keyword'&&row.matched.length?'（'+row.matched.join('、')+'）':'')));
    $('wb-context').textContent=result.text||tr((($) => $['panel-no-additional-content-for-this-turn']));
  }
  $('wb-preview').onclick=()=>task(async()=>{previewResult=await run('preview',{book,text:$('wb-query').value});previewDirty=dirty;renderPreview();});
  window.desketI18n?.on('languageChanged',()=>{if(book){owner();list();renderPreview();}if(statusText)status(statusText,statusValues);});
})();
