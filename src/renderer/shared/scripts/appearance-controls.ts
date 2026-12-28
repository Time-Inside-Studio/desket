// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable eslint/no-unused-vars */
(async()=>{
  const api=window.desket,$=id=>document.getElementById(id),host=$('appearance');if(!host)return;
  const tr = (value, values = {}) => typeof value === 'function' ? window.sceneTranslate?.(value, values) ?? '' : String(value ?? '');
  const manifest=await window.desket.characterResource('appearance').then(manifest=>window.DesketComposition.configureManifest(manifest)),C=DesketComposition;
  const pack=await api.characterPack();
  let state=await api.get(),saving=false,saveVersion=0,capKey='',capSerial=0;
  async function capabilities(s){
    const key=JSON.stringify([s.pose,s.outfit,s.adultMode,s.outfitSubstates,s.shoes]);if(key===capKey)return;capKey=key;const serial=++capSerial;
    try{const view=await api.characterResource('appearanceCapabilities');if(serial!==capSerial||!view)return;
      for(const option of $('scene-outfit').options){const pair=view.pairs.find(p=>p.outfit===option.value);option.disabled=pair?.status!=='executable';if(option.disabled)option.textContent+=tr((($) => $['scene-unavailable-for-this-pose']));}
      const pair=view.pairs.find(p=>p.outfit===s.outfit);
      for(const option of $('scene-substate').options){const row=pair?.substates.find(r=>r.id===option.value);option.disabled=row?.status!=='executable';}
    }catch{}
  }
  const panel=host instanceof HTMLDetailsElement;
  const scene=()=>!!state.sceneState;
  const session=()=>scene()?state.sceneState:state.desktopAppearance;
  function label(kind,id,fallback){const labels=pack.presentation?.localized?.[window.desketI18n?.language]?.labels?.[kind]||{};return Object.hasOwn(labels,id)?labels[id]:fallback;}
  function options(id,items,value){const kind={'scene-outfit':'outfits','scene-pose':'poses'}[id];window.renderWindowOptions(id,items.map(([key,text,disabled])=>({value:key,label:label(kind,key,text),disabled})));$(id).value=value;}
  function paintPanelOptions(s){
    options('scene-outfit',C.clothingOptions(s).filter(([outfit])=>s.adultMode||!C.restricted({outfit})),s.outfit);
    options('scene-pose',Object.entries(C.poseNames).filter(([pose])=>manifest.composition.poses[pose]?.bodies[s.outfit]),s.pose);
    const wear=C.wearOptions(state.appearanceEdits,s);
    options('scene-wear',wear.map(v=>[v.id,v.name]),C.wearing(state.appearanceEdits,s));
    for(const o of $('scene-wear').options)o.disabled=wear.find(v=>v.id===o.value).restricted&&!s.adultMode;
    $('scene-wear').parentElement.hidden=!C.separatesWear(s.outfit);
    const selected=C.activeSubstate(state.appearanceEdits,s),items=C.bodyOptions(state.appearanceEdits,s).filter(v=>s.adultMode||!v.restricted);
    if(selected==='default')items.push({id:'default',name:tr((($) => $['scene-workshop-preview']))});
    options('scene-substate',items.map(v=>[v.id,v.name]),selected);
    capKey='';void capabilities(s);
  }
  function paint(){
    const s=session()?.settings||state.settings;
    if(panel)paintPanelOptions(s);
    $('scene-location').parentElement.hidden=!scene();
    options('scene-location',Object.entries({work: (($) => $['scene-construction-site']),break: (($) => $['scene-site-rest-area']),home: (($) => $['scene-home']),festival: (($) => $['scene-festival']),bath: (($) => $['scene-bath'])}).map(([key,text])=>[key,tr(text)]),session()?.location);
    $('scene-auto').checked=state.settings.sceneAutoBody!==false;
    const names={body:(($) => $['scene-body-label']),outfit:(($) => $['scene-outfit']),pose:(($) => $['scene-pose']),location:(($) => $['scene-location'])},locked=Object.entries(session()?.locks||{}).filter(([,v])=>v).map(([k])=>tr(names[k]||k));
    const body=session()?.body,bodyText=body?tr((($) => $['scene-body']),{arousal:tr(body.arousal==='aroused'?(($) => $['scene-aroused']):(($) => $['scene-normal'])),surface:tr(({dry:(($) => $['scene-surface-dry']),sweaty:(($) => $['scene-sweaty']),wet:(($) => $['scene-wet']),leak:(($) => $['scene-damp'])}[body.surface]||body.surface))}):null;
    window.renderAppearanceOverview([label('outfits',s.outfit,C.outfitNames[s.outfit]),label('poses',s.pose,C.poseNames[s.pose]),tr(C.wearing(state.appearanceEdits,s)==='shirtless'?(($) => $['scene-shirt-off']):(($) => $['scene-fully-dressed'])),session()?.substate?.name||tr((($) => $['scene-substate-normal'])),bodyText,locked.length?tr((($) => $['scene-locked']),{items:locked.join('、')}):tr((($) => $['scene-unlocked'])),state.appearanceNotice||''].filter(Boolean).join(' / '));
    host.dataset.locked=String(locked.length>0);
    $('appearance-lock-status').textContent=locked.length?tr((($) => $['scene-locks-active']),{count:locked.length}):tr((($) => $['scene-unlocked']));
    for(const key of Object.keys(names))$('lock-'+key).checked=!!session()?.locks?.[key];
    $('lock-location').parentElement.hidden=!scene();
    $('appearance-hint').textContent=locked.length?tr((($) => $['scene-locked-clear-the-corresponding-checks-to-allow-changes-during-chat']),{items:locked.join('、')}):tr((($) => $['scene-changing-appearance-does-not-lock-it-automatically-select-the-controls-below-to-lock-it']));
    $('resume-auto').disabled=!locked.length;
  }
  function busy(value){saving=value;host.setAttribute('aria-busy',String(value));if(!value)paint();}
  async function save(patch){
    const version=++saveVersion;busy(true);$('appearance-error').textContent='';
    try{const result=await api.appearanceManual(patch);if(version!==saveVersion)return;if(result.error)throw Error(result.error);const next=await api.get();if(version!==saveVersion)return;state=next;paint();}
    catch(error){if(version===saveVersion)$('appearance-error').textContent=error.message||tr((($) => $['scene-could-not-change-appearance-please-try-again']));}
    finally{if(version===saveVersion)busy(false);}
  }
  $('scene-location').onchange=e=>save({location:e.target.value});
  if(panel){
    for(const key of ['outfit','pose'])$('scene-'+key).onchange=e=>save({[key]:e.target.value});
    $('scene-wear').onchange=e=>save({wear:e.target.value});
    $('scene-substate').onchange=e=>{const s=session()?.settings||state.settings;save({outfitSubstates:{[s.outfit]:{[s.pose]:e.target.value}}});};
  }
  $('scene-auto').onchange=e=>save({sceneAutoBody:e.target.checked});
  for(const key of ['outfit','pose','body','location'])$('lock-'+key).onchange=e=>save(e.target.checked?{lock:key}:{unlock:key});
  $('pause-body').onclick=()=>save({resetBody:true});$('resume-auto').onclick=()=>save({unlock:'all'});
  api.onUpdate(next=>{state=next;paint();});window.desketI18n?.on('languageChanged',paint);paint();window.__appearanceControlsReady=true;
  if(panel)document.addEventListener('pointerdown',e=>{if(!host.contains(e.target))host.open=false;});
})().catch(()=>{const status=document.getElementById('appearance-error');if(status)status.textContent=window.sceneTranslate?.(($) => $['scene-appearance-controls-could-not-load-reopen-the-page-to-try-again'])||'外观控制暂未能加载，请重新打开页面。';});
