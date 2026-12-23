// @ts-nocheck — Legacy browser script or shared CommonJS module.
(()=>{
  const api=window.desket,view=window.DesketLibraryView,$=id=>document.getElementById('library-'+id);
  const tr = (value, values = {}) => typeof value === 'function' ? window.dialogueTranslate?.(value, values) ?? '' : String(value ?? '');
  let labels=window.DesketInteraction.labels;
  let state=null,data=null,settings=null,dirty=false,loading=false,page=0,serial=0,seenRevision=-1,rowVersion=0;
  const selected=new Set();
  let localSerial=0,localReady=false,localStatusKey='',progressKey='',progressValues={};const localDrafts=new Map();
  function localStatus(key){localStatusKey=key;$('local-status').textContent=tr(key);}
  function localError(text){localStatusKey='';$('local-status').textContent=text;}
  const localKey=()=>$('local-combo').value+'|'+$('local-part').value;
  function localOptions(){
    if(!data)return;
    const el=$('local-combo'),previous=el.value,current=`${state?.renderPose||state?.settings.pose}:${state?.settings.outfit}:${state?.settings.helmet?'helmet':'bare'}`;
    const edge=$('local-scope').value==='edge';$('local-combo-wrap').hidden=edge;
    const entries=data.catalog.filter(combo=>(combo.scope==='edge')===edge&&(!combo.restricted||state?.settings.adultMode));
    view.setOptions('local-combo',entries.map(combo=>[combo.id,view.comboLabel(combo)]));
    el.value=[...el.options].some(o=>o.value===previous)?previous:current;if(!el.value)el.selectedIndex=0;
    if(!localReady){localReady=true;localParts();}
  }
  function localParts(){
    const combo=data?.catalog.find(combo=>combo.id===$('local-combo').value),el=$('local-part'),old=el.value;
    view.setOptions('local-part',(combo?.parts||[]).map(part=>[part,labels[part]]));
    if(combo?.parts.includes(old))el.value=old;loadLocal();
  }
  async function loadLocal(){
    const epoch=++localSerial,key=localKey();$('local-save').disabled=true;$('local-reset').disabled=true;$('local-text').disabled=true;
    try{const result=await api.libraryLocalGet({comboId:$('local-combo').value,part:$('local-part').value});if(epoch!==localSerial)return;if(result.error)throw new Error(result.error);
      $('local-text').value=localDrafts.get(key)??result.lines.join('\n');localStatus(localDrafts.has(key)?(($) => $['dialogue-there-is-an-unsaved-draft']):result.custom?(($) => $['dialogue-using-manual-dialogue']):(($) => $['dialogue-using-built-in-default-dialogue']));
      $('local-text').disabled=false;$('local-save').disabled=false;$('local-reset').disabled=false;
    }catch(e){if(epoch===localSerial){if(e.message)localError(e.message);else localStatus((($) => $['dialogue-could-not-read-local-dialogue']));}}
  }
  async function saveLocal(reset=false){
    const key=localKey(),comboId=$('local-combo').value,part=$('local-part').value,lines=$('local-text').value.split(/\r?\n/).map(text=>text.trim()).filter(Boolean);
    $('local-save').disabled=true;$('local-reset').disabled=true;
    try{const result=await api.libraryLocalSave({comboId,part,lines,reset});if(result.error)throw new Error(result.error);localDrafts.delete(key);if(localKey()===key){await loadLocal();localStatus(reset?(($) => $['dialogue-default-dialogue-restored-for-this-item']):$('local-scope').value==='edge'?(($) => $['dialogue-saved-all-outfits-share-this-dialogue']):(($) => $['dialogue-saved-the-current-combination-takes-effect-immediately']));}}
    catch(e){if(localKey()===key){if(e.message)localError(e.message);else localStatus((($) => $['dialogue-save-failed-the-draft-was-kept']));}}
    finally{if(localKey()===key&&!$('local-text').disabled){$('local-save').disabled=false;$('local-reset').disabled=false;}}
  }
  $('local-combo').onchange=localParts;$('local-part').onchange=loadLocal;
  $('local-scope').onchange=()=>{localReady=false;localOptions();};
  $('local-text').oninput=()=>{localDrafts.set(localKey(),$('local-text').value);localStatus((($) => $['dialogue-there-is-an-unsaved-draft']));};
  $('local-save').onclick=()=>saveLocal();$('local-reset').onclick=()=>saveLocal(true);
  const message=(text,values={})=>{progressKey=text;progressValues=values;$('progress').textContent=tr(text,values);};
  const messageError=text=>{progressKey='';$('progress').textContent=text;};
  function selection(){
    view.setSelected(selected);
    $('selected').textContent=tr((($) => $['dialogue-selected']),{count:selected.size});
    for(const button of document.querySelectorAll('[data-library-action]')){button.hidden=($('view').value==='retained')!==(button.dataset.libraryAction==='delete');button.disabled=!selected.size||loading;}
    $('select-all').checked=!!data?.rows.length&&selected.size===data.rows.length;
    $('select-all').indeterminate=selected.size>0&&selected.size<data.rows.length;
  }
  function estimate(){
    let count=0,batches=0;for(const row of settings.combos){const n=Object.values(row.counts).reduce((sum,n)=>sum+Number(n||0),0);count+=n;batches+=Math.ceil(n/6);}
    $('estimate').textContent=tr((($) => $['dialogue-combinations-selected-up-to-lines-requests-per-day-up-to-output-tokens-plus-input']),{combos:settings.combos.length,count,batches,tokens:batches * 2048,dirty:dirty?tr((($) => $['dialogue-there-are-unsaved-changes'])):''});
    $('save').disabled=count>200||loading;$('estimate').classList.toggle('library-warning',count>200);
  }
  function config(){
    $('enabled').checked=settings.enabled;
    view.setConfig({
      catalog:data.catalog,combos:settings.combos,defaults:data.defaults,labels,adultMode:!!state?.settings.adultMode,
      choose(combo,checked){
        if(checked){
          settings.combos=[...settings.combos,{id:combo.id,counts:Object.fromEntries(combo.parts.map(part=>[part,data.defaults[part]]))}];
        }else settings.combos=settings.combos.filter(row=>row.id!==combo.id);
        dirty=true;config();
      },
      setCount(comboId,part,count){
        settings.combos=settings.combos.map(row=>row.id===comboId?{...row,counts:{...row.counts,[part]:count}}:row);
        dirty=true;config();
      },
    });
    estimate();
  }
  function filters(){
    for(const [id,entries] of [['combo',data.catalog.map(combo=>[combo.id,view.comboLabel(combo)])],['part',Object.entries(labels).filter(([part])=>part!=='head')]]){
      const el=$('filter-'+id),value=el.value;
      view.setOptions('filter-'+id,entries);
      el.value=[...el.options].some(option=>option.value===value)?value:'';
    }
  }
  function rows(){
    const listView=$('view').value;
    selected.clear();
    view.setCandidates({
      rows:data.rows,catalog:data.catalog,labels,view:listView,version:++rowVersion,
      select(id,checked){
        if(checked)selected.add(id);
        else selected.delete(id);
        selection();
      },
      async edit(id,text,category){
        const result=await api.libraryEdit({id,view:listView,text,category});
        if(result.error)throw Error(result.error);
        message((($) => $['dialogue-dialogue-changes-saved-special-lines-already-triggered-will-not-trigger-again']));
        await refresh();
      },
    });
    pageLabel();
    $('prev').disabled=page===0;
    $('next').disabled=(page+1)*30>=data.total;
    selection();
  }
  function pageLabel(){if(data)$('page').textContent=tr((($) => $['dialogue-entries-page']),{total:data.total,page:page+1,pages:Math.max(1,Math.ceil(data.total/30))});}
  async function refresh(resetConfig=false){
    const epoch=++serial;loading=true;selection();
    try{const result=await api.libraryList({view:$('view').value,comboId:$('filter-combo').value,part:$('filter-part').value,category:$('filter-category').value,page});if(epoch!==serial)return;if(result.error)throw new Error(result.error);data=result;labels=result.labels;seenRevision=result.revision;if(!settings||resetConfig||!dirty&&JSON.stringify(settings)!==JSON.stringify(data.settings)){settings=structuredClone(data.settings);dirty=false;config();}localOptions();filters();rows();}
    catch(e){if(e.message)messageError(e.message);else message((($) => $['dialogue-the-dialogue-library-is-temporarily-unavailable']));}
    finally{if(epoch===serial){loading=false;selection();if(settings)estimate();}}
  }
  async function perform(fn,success){loading=true;selection();try{const result=await fn();if(result.error)throw new Error(result.error);message(success);await refresh();}catch(e){if(e.message)messageError(e.message);else message((($) => $['dialogue-operation-failed-try-again']));}finally{loading=false;selection();}}
  $('enabled').onchange=()=>{if(settings){settings.enabled=$('enabled').checked;dirty=true;estimate();}};
  $('save').onclick=()=>perform(async()=>{const r=await api.librarySettings(settings);if(!r.error){dirty=false;config();}return r;},(($) => $['dialogue-settings-saved-if-a-plan-already-exists-for-today-new-combinations-and-counts-take-effect-tomorrow']));
  $('generate').onclick=()=>{if(dirty){message((($) => $['dialogue-save-the-generation-scope-and-daily-counts-before-generating-candidates']));return;}perform(()=>api.libraryGenerate(),(($) => $['dialogue-today-s-plan-checked-completed-batches-will-not-be-generated-again']));};
  $('refresh').onclick=()=>refresh();$('manager').ontoggle=()=>{if($('manager').open)refresh();};
  for(const id of ['view','filter-combo','filter-part','filter-category'])$(id).onchange=()=>{page=0;refresh();};
  $('prev').onclick=()=>{page=Math.max(0,page-1);refresh();};$('next').onclick=()=>{page++;refresh();};
  $('select-all').onchange=()=>{
    selected.clear();
    if($('select-all').checked)for(const row of data?.rows||[])selected.add(row.id);
    selection();
  };
  for(const button of document.querySelectorAll('[data-library-action]'))button.onclick=()=>perform(()=>api.libraryReview({ids:[...selected],action:button.dataset.libraryAction}),(($) => $['dialogue-dialogue-library-updated-trigger-records-for-special-lines-are-retained']));
  function summaryText(summary){if(summary.error){messageError(summary.error);return;}message((($) => $['dialogue-batches-today-s-candidates-retained']),{day:summary.day||tr((($) => $['dialogue-not-started-today'])),status:tr(summary.pending?(($) => $['dialogue-generating-candidates']):summary.paused?(($) => $['dialogue-paused']):summary.planned?(($) => $['dialogue-today-s-plan-created']):(($) => $['dialogue-awaiting-generation'])),completed:summary.completed,jobs:summary.jobs,drafts:summary.drafts,retained:summary.retained});}
  window.DesketLibraryPanel={activate(){refresh();},update(next){const adultChanged=state&&state.settings.adultMode!==next.settings.adultMode;state=next;const summary=next.touchLibrary;if(summary){summaryText(summary);$('generate').disabled=!!summary.pending;}if(adultChanged&&settings){config();localReady=false;localOptions();}if(!$('manager').closest('.page').hidden&&summary?.revision!==seenRevision&&!loading&&!document.querySelector('.library-edit'))refresh();}};
  window.desketI18n?.on('languageChanged',()=>{if(localStatusKey)localStatus(localStatusKey);if(progressKey){if(state?.touchLibrary&&progressKey==='{{day}} / {{status}} / 批次 {{completed}}/{{jobs}} / 当天候选 {{drafts}} / 已保留 {{retained}}')summaryText(state.touchLibrary);else message(progressKey,progressValues);}if(data){localOptions();filters();pageLabel();selection();}if(settings)estimate();});
})();
