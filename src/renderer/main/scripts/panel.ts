// @ts-nocheck — Legacy browser script or shared CommonJS module.
(async()=>{
  const api=window.desket,$=s=>document.querySelector(s);let state,toastTimer;
  const tr = (value, values = {}) => typeof value === 'function' ? window.panelTranslate?.(value, values) ?? '' : String(value ?? '');
  const manifest=await window.desket.characterResource('appearance').then(manifest=>{
    window.DesketComposition.configureManifest(manifest);
    window.DesketInteraction.configure(manifest.characterRules?.interactions);
    return manifest;
  });
  const pack=await api.characterPack();
  const roleName=()=>pack.presentation.localized?.[window.desketI18n?.language]?.name||pack.name;
  $('.brand-avatar img').src=api.characterAsset(pack.presentation.avatar);
  function identity(){const i=window.desketI18n,localized=pack.presentation.localized?.[i?.language]||{},name=localized.name||pack.name,latin=localized.latinName||pack.presentation.latinName;$('.brand-avatar img').alt=i?.t(($) => $['core-panel-identity-avatar'],{name})||name+'头像';$('.brand-name b').textContent=name;$('.brand-name small').textContent=latin;document.title=name+' · '+(i?.t(($) => $['core-panel-identity-title'])||'陪伴手记');$('.portrait-label').textContent=latin+' / '+name;$('#portrait').setAttribute('aria-label',i?.t(($) => $['core-panel-identity-portrait'],{name})||name+'立绘');$('#interaction-portrait').setAttribute('aria-label',i?.t(($) => $['core-panel-identity-interaction'],{name})||name+'部位互动预览，回车进入头顶互动');}
  identity();
  const generic=pack.runtime.adapter!=='bunji-v1';
  window.renderGenericCharacterPreferences(generic,pack,!!api.platformManaged);
  document.querySelector('[data-tab="bunji"]').hidden=!pack.features?.archive;
  if(generic){
    document.querySelector('[data-tab="bunji"]').hidden=!pack.features?.archive;
    $('#story-groups').closest('label').hidden=true;$('#story-groups').closest('label').nextElementSibling.hidden=true;
    $('#story-branch').closest('.two-col').hidden=true;
  }
  for(const button of document.querySelectorAll('[data-action="bath"]'))button.hidden=!manifest.bath;
  const C=window.DesketComposition,catalog=await window.desket.characterResource('layerCatalog');
  const sourceLabels=new Map(catalog.assets.map(a=>[a.id,a.variant]));let draft=null,previewFace=null;
  function options(select,names,head=[]){const kind={pose:'poses',outfit:'outfits',headwear:'headwear',waist:'waist'}[select.id],localized=pack.presentation.localized?.[window.desketI18n?.language]?.labels?.[kind]||{};window.renderWindowOptions(select.id,[...head,...Object.entries(names).map(([value,label])=>({value,label:Object.hasOwn(localized,value)?localized[value]:label}))]);}
  options($('#pose'),C.poseNames);options($('#outfit'),C.outfitNames);options($('#headwear'),C.headNames);options($('#waist'),C.waistNames);
  options($('#expression'),{auto:tr((($) => $['panel-automatic-expression-chosen-by-model'])),...window.DesketExpression.names,custom:tr((($) => $['panel-custom-eyes-mouth']))});
  const portraits=[$('#portrait'),$('#interaction-portrait')].map(canvas=>new window.DesketPortrait(canvas,manifest));window.__panelPortraits=portraits;
  api.onActivity(({active})=>portraits.forEach(p=>p.active=active));
  const notices=new Set();let displayKey='';
  function toast(text,error=false){$('#toast').textContent=text;$('#toast').classList.toggle('error',error);$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,error?7000:4500);}
  const nav=$('#panel-nav'),navShell=nav.parentElement,navPrev=$('#panel-nav-prev'),navNext=$('#panel-nav-next');
  const scrollBehavior=()=>matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
  let navigationEpoch=0,navFrame=0;
  function revealNav(button,behavior=scrollBehavior()){
    if(!button)return;
    const viewport=nav.getBoundingClientRect(),item=button.getBoundingClientRect();
    const offset=item.left<viewport.left?item.left-viewport.left:item.right>viewport.right?item.right-viewport.right:0;
    if(offset)nav.scrollBy({left:offset,behavior});
  }
  function updateNav(){
    // Compare with the full shell, so showing the arrows cannot create its own overflow.
    const overflow=nav.scrollWidth>navShell.clientWidth+1;
    navPrev.hidden=navNext.hidden=!overflow;
    navPrev.disabled=nav.scrollLeft<=1;
    navNext.disabled=nav.scrollLeft>=nav.scrollWidth-nav.clientWidth-1;
    document.documentElement.style.setProperty('--panel-header-height',$('body>aside').getBoundingClientRect().height+'px');
  }
  function scheduleNav(){cancelAnimationFrame(navFrame);navFrame=requestAnimationFrame(updateNav);}
  function resizeNav(){updateNav();revealNav(nav.contains(document.activeElement)?document.activeElement:nav.querySelector('.active'),'instant');}
  navPrev.onclick=()=>nav.scrollBy({left:-nav.clientWidth*.85,behavior:scrollBehavior()});
  navNext.onclick=()=>nav.scrollBy({left:nav.clientWidth*.85,behavior:scrollBehavior()});
  nav.addEventListener('scroll',scheduleNav,{passive:true});
  nav.addEventListener('focusin',e=>setTimeout(()=>revealNav(e.target),0));
  nav.addEventListener('wheel',e=>{
    if(e.ctrlKey||e.shiftKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY)||nav.scrollWidth<=nav.clientWidth+1)return;
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?nav.clientWidth:1);
    if(delta<0&&nav.scrollLeft<=1||delta>0&&nav.scrollLeft>=nav.scrollWidth-nav.clientWidth-1)return;
    e.preventDefault();nav.scrollBy({left:delta,behavior:'instant'});
  },{passive:false});
  new ResizeObserver(scheduleNav).observe($('body>aside'));
  new ResizeObserver(scheduleNav).observe(nav);
  window.addEventListener('resize',resizeNav);
  document.fonts.ready.then(()=>{resizeNav();if(location.hash==='#bunji')$('#bunji').scrollIntoView({block:'start'});});
  function tab(id){if(api.platformManaged&&id==='settings'){api.openManagement({page:'settings'});return;}navigationEpoch++;if(!['companion','interaction','library','chat','settings','bunji','logs','about','memory'].includes(id))id='companion';document.querySelectorAll('.page').forEach(el=>el.hidden=el.id!==(id==='about'?'logs':id));document.querySelectorAll('[data-tab]').forEach(el=>{el.classList.toggle('active',el.dataset.tab===id);el.setAttribute('aria-current',el.dataset.tab===id?'page':'false');});requestAnimationFrame(()=>revealNav(nav.querySelector('.active')));if(id==='memory')requestAnimationFrame(()=>$('#memory').scrollIntoView({block:'start'}));if(id==='chat'&&!journalLoaded)loadJournal('reset');if(id==='library')window.DesketLibraryPanel?.activate();window.DesktopArchivePanel?.activate(id==='bunji');window.DesketLogPanel?.activate(id==='logs'||id==='about');if(id==='about'){const about=$('#app-about');about.open=true;requestAnimationFrame(()=>{about.scrollIntoView({block:'start'});about.querySelector('summary').focus({preventScroll:true});});}}
  document.querySelectorAll('[data-tab]').forEach(el=>el.onclick=()=>{if(el.dataset.tab==='companion')api.refreshHome();tab(el.dataset.tab);});api.onTab(tab);
  async function openSetting(selector){
    if(api.platformManaged){if(['#chat-options','#companion-options','#image-options','#memory-model-options'].includes(selector)){await api.openManagement({page:'settings',section:'links'});return;}const section=selector==='#qq-options'?'models':['#worldbook-options','#memory-options','#memory-section','#event-options','#event-section'].includes(selector)?'content':selector==='#character-options'?'character':selector==='#schedule-options'?'behavior':'desktop';await api.openManagement({page:'role',section});return;}

    if(selector==='#character-options'&&!generic){tab('bunji');window.DesktopArchivePanel.show('settings');return;}
    tab(['#memory-options','#memory-model-options','#memory-section','#event-options','#event-section'].includes(selector)?'memory':'settings');const version=navigationEpoch,deadline=performance.now()+3000;
    let target=document.querySelector(selector);
    while(!target&&performance.now()<deadline){
      await new Promise(resolve=>setTimeout(resolve,50));
      if(version!==navigationEpoch)return;
      target=document.querySelector(selector);
    }
    if(!target){toast(tr((($) => $['panel-the-settings-section-could-not-be-loaded-close-and-reopen-the-panel-to-try-again'])),true);return;}
    for(let parent=target.closest('details');parent;parent=parent.parentElement?.closest('details'))parent.open=true;
    if(target.tagName==='DETAILS')target.open=true;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));if(version!==navigationEpoch)return;
    document.querySelectorAll('.settings-jump a').forEach(link=>{if(link.getAttribute('href')===selector)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');});
    updateNav();target.setAttribute('tabindex','-1');target.focus({preventScroll:true});
    target.scrollIntoView({behavior:scrollBehavior(),block:'start',inline:'nearest'});
  }
  document.querySelectorAll('.settings-jump a,.settings-quick a,[data-settings-target]').forEach(link=>link.onclick=e=>{
    e.preventDefault();document.querySelectorAll('.settings-jump a').forEach(item=>item.removeAttribute('aria-current'));if(link.closest('.settings-jump'))link.setAttribute('aria-current','location');void openSetting(link.dataset.settingsTarget||link.getAttribute('href'));
  });
  async function portrait(){
    const selected=draft||state.settings;
    portraits[1].previewFace=previewFace;
    await Promise.all([portraits[0].update(state),portraits[1].update({...state,renderPose:draft?null:state.renderPose,sleeping:draft?false:state.sleeping,settings:selected})]);
    if(portraits.some(p=>p.error))toast(tr((($) => $['panel-system-the-character-preview-could-not-be-loaded-check-its-assets'])),true);
    for(const p of portraits)if(p.warning&&!notices.has(p.warning)){notices.add(p.warning);toast(p.warning,true);}
  }
  function editor(){
    const s=draft||state.settings,shownPose=draft?s.pose:state.sleeping?'sitting':state.renderPose||s.pose,selection=C.resolve(manifest,s,shownPose),info=selection.info;
    for(const k of ['pose','outfit','headwear','waist'])$('#'+k).value=s[k];
    options($('#outfit'),Object.fromEntries(C.clothingOptions(s)));$('#outfit').value=s.outfit;
    const substates=C.appearanceOptions(state.appearanceEdits,s.outfit,selection.pose),substateId=C.activeSubstate(state.appearanceEdits,s,s.outfit,selection.pose);
    options($('#outfit-substate'),Object.fromEntries(substates.map(item=>[item.id,item.name])),substateId==='default'?[{value:'',label:tr((($) => $['panel-name-the-workshop-preview-outfit-first'])),disabled:true,hidden:true}]:[]);
    $('#outfit-substate').value=substateId==='default'?'':substateId;
    for(const o of $('#outfit-substate').options)o.disabled=!o.value||substates.find(item=>item.id===o.value).restricted&&!s.adultMode;
    $('#helmet').checked=s.headwear==='helmet';$('#helmet').disabled=s.outfit!=='work';
    $('#shoes').checked=s.shoes;$('#shoes').disabled=!info.bodies[s.outfit]?.shoes;
    for(const o of $('#pose').options){o.disabled=!manifest.composition.poses[o.value].bodies[s.outfit];o.title=o.disabled?tr((($) => $['panel-this-outfit-has-no-assets-for-this-pose'])):'';}
    for(const o of $('#outfit').options){o.disabled=C.restricted({outfit:o.value})&&!state.settings.adultMode;o.title=o.disabled?tr((($) => $['panel-enable-the-existing-private-assets-option-first'])):'';}
    for(const [id,kind] of [['headwear','headwear'],['waist','waist']])for(const o of $('#'+id).options){o.disabled=o.value!=='none'&&(!info[kind][o.value]||(id==='waist'&&s.outfit!=='work')||(o.value==='helmet'&&s.outfit!=='work'));o.title=o.disabled?tr((($) => $['panel-not-supported-by-the-current-outfit-or-pose-the-saved-selection-is-retained'])):'';}
    $('#face-preview-controls').hidden=info.back;
    $('#expression-controls').hidden=info.back;
    options($('#expression'),{auto:tr((($) => $['panel-automatic-expression-chosen-by-model'])),...window.DesketExpressionLabels.presets(state.expressionLabels),custom:tr((($) => $['panel-custom-eyes-mouth']))});
    $('#expression').value=s.expression||'auto';
    options($('#expressionEyes'),{'':tr((($) => $['panel-default-eyes'])),...Object.fromEntries(Object.keys(info.expressionEyes||{}).map(k=>[k,window.DesketExpressionLabels.label(state.expressionLabels,'eyes',k)]))});$('#expressionEyes').value=s.expressionEyes||'';
    options($('#expressionMouth'),{'':tr((($) => $['panel-default-speaking-mouth'])),...Object.fromEntries(Object.keys(info.expressionMouths||{}).map(k=>[k,window.DesketExpressionLabels.label(state.expressionLabels,'mouths',k)]))});$('#expressionMouth').value=s.expressionMouth||'';
    $('#expressionBlush').checked=s.expressionBlush===true;
    for(const [id,kind,key] of [['preview-eyes','eyes','eyes'],['preview-mouth','mouths','mouth']]){
      const select=$('#'+id),signature=Object.keys(info[kind]).join(':')+JSON.stringify(state.expressionLabels)+(window.desketI18n?.language||'zh-CN');
      if(select.dataset.signature!==signature){options(select,{'':tr((($) => $['panel-automatic'])),...Object.fromEntries(Object.keys(info[kind]).map(id=>[id,window.DesketExpressionLabels.label(state.expressionLabels,key==='eyes'?'eyes':'mouths',sourceLabels.get(id),sourceLabels.get(id)||id)]))});select.dataset.signature=signature;}
      select.value=previewFace?.[key]||'';
    }
    $('#preview-blush').checked=previewFace?.blush===true;
    $('#composition-status').textContent=[tr(draft?(($) => $['panel-previewing-not-yet-applied']):(($) => $['panel-currently-applied-appearance'])),info.back?tr((($) => $['panel-the-rear-view-does-not-use-facial-layers'])):'',(s.waist!=='none'&&(s.outfit!=='work'||!info.waist[s.waist]))?tr((($) => $['panel-the-waist-accessory-is-temporarily-hidden-and-returns-when-compatible'])):'',(s.headwear!=='none'&&(!info.headwear[s.headwear]||s.headwear==='helmet'&&s.outfit!=='work'))?tr((($) => $['panel-the-headwear-is-temporarily-hidden-and-returns-when-compatible'])):'',s.shoes&&!info.bodies[s.outfit]?.shoes?tr((($) => $['panel-no-shoe-variant-is-available-the-selection-is-retained'])):''].filter(Boolean).join(' ');
    const localized=pack.presentation.localized?.[window.desketI18n?.language]?.labels||{};
    $('#appearance-status').textContent=[tr(draft?(($) => $['panel-combination-preview']):(($) => $['panel-applied'])),localized.outfits?.[s.outfit]||C.outfitNames[s.outfit],localized.poses?.[shownPose]||C.poseNames[shownPose],substateId==='default'?tr((($) => $['panel-workshop-preview-unnamed'])):substates.find(item=>item.id===substateId)?.name,!draft&&state.sleeping?tr((($) => $['panel-resting'])):null].filter(Boolean).join(' / ');
    const previewScene=s.outfit==='work'?(s.headwear==='helmet'?'work':'break'):s.outfit==='matsuri'?'festival':['zenra','exposed'].includes(s.outfit)?'bath':'home';
    $('.interaction-preview').style.backgroundImage=manifest.scenes?.[previewScene]?.file?`url("${window.desket.characterAsset(manifest.scenes[previewScene].file)}")`:'none';
  }
  window.desketI18n?.on('languageChanged',()=>{identity();options($('#pose'),C.poseNames);options($('#headwear'),C.headNames);options($('#waist'),C.waistNames);if(state){editor();statusLabels();}if(journalLoaded)renderJournal();if(probeKey)probeStatus(probeKey,probeError,probeValues);if(!$('#model-picker-row').hidden)renderProbeModels();if($('#persona-save-status').textContent)$('#persona-save-status').textContent=tr((($) => $['panel-saved-locally']));});
  function edit(k,value){
    draft={...state.settings,...draft,[k]:value};
    if(k==='helmet'){draft.headwear=value?'helmet':'none';draft.helmet=value;}
    if(k==='headwear')draft.helmet=value==='helmet';
    const resolved=C.resolve(manifest,draft);draft.pose=resolved.pose;
    if(k==='pose'){previewFace=null;}
    editor();portrait();
  }
  for(const k of ['pose','outfit','headwear','waist','shoes','helmet'])$('#'+k).addEventListener('change',e=>edit(k,e.target.type==='checkbox'?e.target.checked:e.target.value));
  $('#expression').onchange=e=>{previewFace=null;draft={...state.settings,...draft,mode:'original'};edit('expression',e.target.value);};
  for(const k of ['expressionEyes','expressionMouth','expressionBlush'])$('#'+k).onchange=e=>{previewFace=null;draft={...state.settings,...draft,expression:'custom',mode:'original'};edit(k,e.target.type==='checkbox'?e.target.checked:e.target.value);};
  $('#outfit-substate').onchange=e=>{const s=draft||state.settings,pose=C.resolve(manifest,s,draft?s.pose:state.sleeping?'sitting':state.renderPose||s.pose).pose;draft={...state.settings,...draft,pose,mode:'original',outfitSubstates:{...s.outfitSubstates,[s.outfit]:{...s.outfitSubstates?.[s.outfit],[pose]:e.target.value}}};editor();portrait();};
  for(const [id,key] of [['preview-eyes','eyes'],['preview-mouth','mouth'],['preview-blush','blush']])$('#'+id).addEventListener('change',e=>{previewFace={...previewFace,[key]:e.target.type==='checkbox'?e.target.checked:e.target.value};portrait();});
  $('#preview-auto').onclick=()=>{previewFace=null;editor();portrait();};
  $('#cancel-appearance').onclick=()=>{draft=null;previewFace=null;editor();portrait();};
  $('#apply-appearance').onclick=async()=>{
    const selected=draft||state.settings,patch=C.appearancePatch(state.settings,selected);
    $('#apply-appearance').disabled=true;
    try{const next=await api.settings(patch);draft=null;previewFace=null;render(next);toast(tr(next.settings.expression==='auto'?(($) => $['panel-appearance-applied-expressions-are-chosen-automatically-by-the-model']):(($) => $['panel-appearance-applied-the-manual-expression-is-retained-choose-automatic-to-restore-model-selection'])));}catch{toast(tr((($) => $['panel-appearance-was-not-saved-the-preview-was-kept-try-again'])),true);}finally{$('#apply-appearance').disabled=false;}
  };
  window.__appearanceEditor=()=>({draft:draft&&{...draft},previewFace:previewFace&&{...previewFace}});
  api.onMotion(next=>{if(state&&next.pose&&next.pose!==state.renderPose)render({...state,renderPose:next.pose});});
  let journalLoaded=false,journalKind='all',journalRows=[],journalCursor=null,journalEpoch=0,journalLoading=false;
  function renderJournal(){
    window.renderPanelJournal({rows:journalRows,name:roleName(),async copy(text){const result=await api.copyText(text);if(result.ok)toast(tr((($) => $['panel-full-content-copied'])));}});
    $('#load-older').hidden=!journalCursor;$('#load-older').disabled=journalLoading;$('#journal-count').textContent=journalRows.length?tr((($) => $['panel-showing-entries']),{count:journalRows.length}):'';
  }
  async function loadJournal(mode='reset'){
    if(mode==='older'&&(!journalCursor||journalLoading))return;
    const epoch=++journalEpoch;const log=$('#messages'),previousHeight=log.scrollHeight,previousTop=log.scrollTop;
    journalLoading=true;$('#load-older').disabled=true;
    try{const result=await api.journal({kind:journalKind,date:$('#journal-date').value,cursor:mode==='older'?journalCursor:null,limit:50});if(epoch!==journalEpoch)return;if(result.error){toast(result.error,true);return;}
      const incoming=result.items.slice().reverse();if(mode==='reset'){journalRows=incoming;journalCursor=result.cursor;}else{const records=new Map(journalRows.map(r=>[r.id,r]));for(const r of incoming)records.set(r.id,r);journalRows=[...records.values()].sort((a,b)=>(a.time??-Infinity)-(b.time??-Infinity));if(mode==='older')journalCursor=result.cursor;}
      journalLoaded=true;journalLoading=false;renderJournal();if(mode==='older')log.scrollTop=previousTop+log.scrollHeight-previousHeight;else log.scrollTop=log.scrollHeight;$('#new-records').hidden=true;window.__journalReady=true;
    }catch{toast(tr((($) => $['panel-the-journal-is-temporarily-unavailable-try-again-later'])),true);}finally{if(epoch===journalEpoch){journalLoading=false;$('#load-older').disabled=false;}}
  }
  function journalChanged(update){if(!journalLoaded)return;if(update?.reset){loadJournal('reset');return;}const log=$('#messages');if(log.scrollHeight-log.scrollTop-log.clientHeight<64)loadJournal('refresh');else $('#new-records').hidden=false;}
  document.querySelectorAll('[data-kind]').forEach(button=>button.onclick=()=>{journalKind=button.dataset.kind;document.querySelectorAll('[data-kind]').forEach(b=>b.classList.toggle('active',b===button));loadJournal('reset');});
  $('#journal-date').onchange=()=>loadJournal('reset');$('#load-older').onclick=()=>loadJournal('older');$('#new-records').onclick=()=>loadJournal('refresh');$('#desktop-chat').onclick=()=>api.openMini();
  $('#all-events').onclick=()=>{tab('chat');document.querySelector('[data-kind="event"]').click();};api.onJournal(journalChanged);
  function statusLabels(){
    if(!state)return;const name=roleName(),interactionDisabled=state.interactionEnabled===false,disabledText=window.desketI18n?.t(($) => $['core-toolbar-interaction-disabled'])||'本地互动插件已停用，请在插件中启用。';
    for(const button of document.querySelectorAll('[data-action]')){button.disabled=interactionDisabled;button.title=interactionDisabled?disabledText:'';}
    const hugReason=state.hugUnavailable||'';
    $('#hug-action').disabled=!!hugReason;$('#hug-action').title=hugReason||tr((($) => $['panel-bring-closer-for-a-hug']),{name});$('#hug-status').textContent=hugReason;
    const voiceReason=(!pack.presentation.voice?tr((($) => $['panel-this-character-package-has-no-short-voice-sounds'])):'')||hugReason||(!state.settings.voiceSound||state.settings.voiceVolume===0?tr((($) => $['panel-enable-character-voice-sounds-and-turn-up-the-volume-first'])):'');
    $('#voice-action').disabled=!!voiceReason;$('#voice-action').title=voiceReason||tr((($) => $['panel-play-s-short-voice-sounds']),{name});$('#voice-status').textContent=voiceReason;
    for(const k of ['hunger','energy','cleanliness']){$('#'+k).value=state[k];$('#'+k+'-value').textContent=Math.round(state[k])+(state.careEnabled===false?tr((($) => $['panel-paused'])):'');}
    $('#rest-action').textContent=tr(state.sleeping?(($) => $['panel-wake-up']):(($) => $['panel-rest-a-while']));$('#side-status').textContent=tr(state.sleeping?(($) => $['panel-resting']):(($) => $['panel-local-companionship-active']));
    const dk=JSON.stringify([state.displays,window.desketI18n?.language]);if(dk!==displayKey){displayKey=dk;const select=$('#displayId'),selected=select.value,displays=[{id:'auto',label:tr((($) => $['panel-follow-current-location']))},...(state.displays||[])];window.renderWindowOptions('displayId',displays.map(d=>({value:d.id,label:d.label+(d.primary?tr((($) => $['panel-primary-display'])):'')})));if([...select.options].some(option=>option.value===selected))select.value=selected;}
    $('#desktop-status').textContent=[state.settings.focusMode?tr((($) => $['panel-focus-mode-is-on-companion-activity-is-paused-and-clicks-pass-through'])):'',state.settings.clickThrough?tr((($) => $['panel-full-click-through-is-on-turn-it-off-from-the-tray'])):'',...(state.shortcutErrors||[]),state.recoveryNotice||''].filter(Boolean).join(' ');
    $('#panel-mode').textContent=tr(state.settings.adultMode?(($) => $['panel-adult-assets-enabled']):(($) => $['panel-normal-mode']));
    const library=state.touchLibrary;
    $('#touch-library-status').textContent=library?(library.error||tr((($) => $['panel-today-s-candidates-retained-available-daily-lines-including-shared-edge-interactions-untriggered-special-lines-today-s-candidates-and-retained-local-lines-rotate-together-interaction-does-not-wait-for-generation']),{status:tr(library.pending?(($) => $['panel-generating-today-s-candidates']):(($) => $['panel-local-dialogue-library'])),drafts:library.drafts,retained:library.retained,normal:library.normal,special:library.special})):tr((($) => $['panel-no-model-candidates-or-retained-lines-are-available-interactions-use-built-in-local-responses']));
    $('#touch-library-status').setAttribute('aria-busy',String(!!library?.pending));
    const feedback=$('#interaction-feedback');if(interactionDisabled){feedback.dataset.systemDisabled='true';feedback.textContent=disabledText;}else if(feedback.dataset.systemDisabled==='true'){delete feedback.dataset.systemDisabled;feedback.textContent='';}
    $('#pack-status').textContent=state.customPack?tr((($) => $['panel-imported']),{name:state.customPack.name}):tr((($) => $['panel-no-custom-package-imported-the-original-artwork-is-active']));
    $('#key-status').textContent=tr(state.hasKey?(state.keyPersisted?(($) => $['panel-the-key-is-encrypted-for-the-current-windows-user-leave-the-field-empty-to-keep-it']):(($) => $['panel-the-key-is-stored-for-this-run-only-and-must-be-entered-again-after-exit'])):(($) => $['panel-no-key-is-saved-a-local-service-may-not-require-one']));
    $('#vision-status').textContent=tr((($) => $['panel-current-saved-configuration']),{status:state.aiVisionStatus?(window.panelVisionStatus?.(state.aiVisionStatus)||state.aiVisionStatus):tr((($) => $['panel-image-understanding-has-not-been-verified-a-successful-text-connection-test-does-not-establish-image-support']))});
  }
  function render(next){
    state=next;
    statusLabels();
    $('#voiceSound').checked=state.settings.voiceSound;
    if(document.activeElement!==$('#voiceVolume'))$('#voiceVolume').value=state.settings.voiceVolume;
    $('#voice-volume-label').textContent=$('#voiceVolume').value+'%';

    window.DesktopArchivePanel?.update(next);
    window.DesketLibraryPanel?.update(next);
    $('#greeting').textContent=state.homeCard?.text||state.greeting;
    $('#hero-note').textContent=state.homeCard?.note||'';
    if(draft){draft={...state.settings,...Object.fromEntries(['pose','outfit','headwear','waist','shoes','outfitSubstates','mode','expression','expressionEyes','expressionMouth','expressionBlush'].map(k=>[k,draft[k]])),adultMode:state.settings.adultMode};if(!state.settings.adultMode&&C.restricted(draft)){draft=null;previewFace=null;}}
    for(const k of ['height','cursorScale','mode','sleepStart','sleepEnd','behaviorMode','careMode','displayId','activityArea'])if(document.activeElement!==$('#'+k))$('#'+k).value=state.settings[k];
    for(const k of ['sceneAutoBody','adultMode','adultAuto','walking','alwaysOnTop','autoSleep','lockPosition','lockSize','focusMode','clickThrough','toolbarAutoHide','startPanel','proactive'])$('#'+k).checked=state.settings[k];
    $('#careMode').disabled=api.platformManaged||state.careEnabled===false;
    $('#height').disabled=state.settings.lockSize;
    $('#edgePeekMode').value=state.settings.edgePeekMode||'horizontal';
    window.renderRecentEvents((state.events||[]).slice(-3).reverse());
    $('#adultAuto').disabled=true;
    const scene=state.settings.outfit==='work'?(state.settings.helmet?'work':'break'):state.settings.outfit==='matsuri'?'festival':['zenra','exposed'].includes(state.settings.outfit)?'bath':'home';
    $('.interaction-preview').style.backgroundImage=manifest.scenes?.[scene]?.file?`url("${window.desket.characterAsset(manifest.scenes[scene].file)}")`:'none';
    editor();
    const pose=state.renderPose||state.settings.pose;
    const interaction=window.DesketInteraction;
    window.renderInteractionParts({labels:interaction.labels,available:interaction.availableParts(pose),hidden:part=>interaction.hiddenPart(part,pose.startsWith('back-')),enabled:state.interactionEnabled!==false,interact});
    $('#height-label').textContent=state.settings.height+' px';
    $('#cursor-scale-label').textContent=state.settings.cursorScale+'%';
    $('#mode option[value=custom]').disabled=!state.customPack;
    $('#chat-status').textContent=state.journalError||'';$('#chat-status').hidden=!state.journalError;
    portrait();
    for(const notice of [state.saveError,state.recoveryNotice,state.journalError])if(notice&&!notices.has(notice)){notices.add(notice);toast(notice,true);}
  }

  for(const k of ['edgePeekMode','mode','sleepStart','sleepEnd','height','cursorScale','sceneAutoBody','adultMode','adultAuto','walking','alwaysOnTop','autoSleep','lockPosition','lockSize','focusMode','clickThrough','toolbarAutoHide','startPanel','proactive','behaviorMode','careMode','displayId','activityArea','voiceSound','voiceVolume'])$('#'+k).addEventListener('change',async e=>{
    const value=e.target.type==='checkbox'?e.target.checked:['height','cursorScale','sleepStart','sleepEnd','voiceVolume'].includes(k)?Number(e.target.value):e.target.value;
    try{render(await api.settings({[k]:value}));}catch{toast(tr((($) => $['panel-settings-were-not-saved-try-again'])),true);}
  });
  $('#cursorScale').addEventListener('input',e=>$('#cursor-scale-label').textContent=e.target.value+'%');
  $('#height').addEventListener('input',e=>$('#height-label').textContent=e.target.value+' px');
  $('#voiceVolume').addEventListener('input',e=>$('#voice-volume-label').textContent=e.target.value+'%');
  $('#normal-appearance').onclick=async()=>render(await api.normalAppearance());
  async function interact(part){
    try{const result=await api.part(part);$('#interaction-feedback').textContent=result.error||result.text||'';}
    catch{toast(tr((($) => $['panel-interaction-failed-try-again'])),true);}
  }
  $('#interaction-portrait').onclick=e=>{if(state.interactionEnabled===false){toast(window.desketI18n?.t(($) => $['core-toolbar-interaction-disabled'])||'本地互动插件已停用，请在插件中启用。',true);return;}if(draft){toast(tr((($) => $['panel-apply-the-appearance-before-interacting-with-the-preview'])));return;}const part=portraits[1].partAt(e.clientX,e.clientY);if(part)api.part(part);};
  $('#interaction-portrait').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();api.part('crown');}};
  api.onSpeech(result=>{portraits.forEach(p=>p.speak(result));if(!result.system)$('#interaction-feedback').textContent=result.error||result.text||'';});
  document.querySelectorAll('[data-action]').forEach(el=>el.onclick=async()=>{try{const result=await api.action(el.dataset.action);if(result?.error)toast(result.error,true);}catch{toast(tr((($) => $['panel-interaction-failed-try-again'])),true);}});
  $('#clear-history').onclick=async()=>{await api.clearHistory();render(await api.get());toast(tr((($) => $['panel-conversation-context-reset-the-local-journal-is-retained'])));};
  $('#delete-chat-history').onclick=async e=>{
    const button=e.currentTarget;button.disabled=true;
    try{const result=await api.deleteChatHistory();if(result.error)throw Error(result.error);if(result.cancelled)return;await loadJournal('reset');render(await api.get());toast(tr((($) => $['panel-chat-history-and-recent-context-cleared-interactions-memories-and-important-events-are-retained'])));}
    catch(error){await loadJournal('reset');toast(error.message||tr((($) => $['panel-clearing-failed-try-again'])),true);}
    finally{button.disabled=false;}
  };
  let probeEpoch=0,probeBusy=false,visionProof='',probeKey='',probeValues={},probeError=false,probeModels=[];
  function probeStatus(text,error=false,values={}){probeKey=text;probeValues=values;probeError=error;$('#api-probe-status').textContent=tr(text,values);$('#api-probe-status').classList.toggle('api-probe-error',error);}
  function probeStatusRaw(text){probeKey='';probeError=true;$('#api-probe-status').textContent=text;$('#api-probe-status').classList.add('api-probe-error');}
  function renderProbeModels(){const select=$('#model-picker'),previous=select.value;window.renderWindowOptions('model-picker',[{value:'',label:tr((($) => $['panel-choose-a-model-to-fill-in-its-name']))},...probeModels.map(id=>({value:id,label:id}))]);if([...select.options].some(option=>option.value===previous))select.value=previous;}
  probeStatus((($) => $['panel-use-the-entered-address-and-key-an-empty-key-uses-the-saved-key-for-the-same-service-retrieval-and-tests-do-not-save-settings-automatically']));
  function resetProbe(clearModels=false,clearVision=false){
    probeEpoch++;api.cancelAIProbe();
    if(clearVision){visionProof='';$('#vision').value='unknown';}
    if(clearModels){probeModels=[];window.renderWindowOptions('model-picker',[]);$('#model-picker-row').hidden=true;}
    probeStatus((($) => $['panel-service-settings-changed-retrieve-or-test-again']));
  }
  for(const id of ['baseUrl','apiKey','model'])$('#'+id).addEventListener('input',()=>resetProbe(id!=='model',true));
  $('#model-picker').onchange=e=>{if(e.target.value){$('#model').value=e.target.value;resetProbe(false,true);}};
  $('#vision').onchange=()=>{visionProof='';resetProbe();};
  async function probe(kind){
    if(kind==='vision'&&!await api.confirm(tr((($) => $['panel-the-image-understanding-test-sends-a-locally-generated-color-block-image-to-the-entered-service-with-a-2-048-token-output-limit-including-any-reasoning-tokens-counted-by-the-service-charges-may-apply-it-does-not-read-qq-images-or-save-a-chat-and-will-not-retry-automatically-continue']))))return;
    if(probeBusy)return;probeBusy=true;const epoch=++probeEpoch;
    $('#fetch-models').disabled=$('#test-api').disabled=$('#test-vision').disabled=true;$('#ai-form').setAttribute('aria-busy','true');
    if(kind==='models'){probeModels=[];$('#model-picker-row').hidden=true;window.renderWindowOptions('model-picker',[]);}
    const config=Object.fromEntries(['baseUrl','apiKey','model'].map(id=>[id,$('#'+id).value.trim()]));
    probeStatus(kind==='models'?(($) => $['panel-retrieving-available-models']):kind==='vision'?(($) => $['panel-testing-an-image-understanding-example']):(($) => $['panel-testing-whether-the-model-can-respond']));
    try{
      const result=await (kind==='models'?api.listModels(config):kind==='vision'?api.testVision(config):api.testAI(config));if(epoch!==probeEpoch)return;
      if(result.error){probeStatusRaw(result.error);return;}
      if(result.baseUrl&&result.baseUrl!==$('#baseUrl').value){$('#baseUrl').value=result.baseUrl;if(result.visionTargetUnchanged!==true){visionProof='';$('#vision').value='unknown';}}
      if(kind==='models'){
        probeModels=result.models;renderProbeModels();
        $('#model-picker-row').hidden=false;
        if(result.models.includes($('#model').value.trim()))$('#model-picker').value=$('#model').value.trim();
        probeStatus((($) => $['panel-found-models-select-one-and-test-it-appearing-in-the-list-does-not-mean-the-current-key-can-access-every-model']),false,{count:result.models.length});
      }else if(kind==='vision'){visionProof=result.visionProof||'';$('#vision').value='supported';probeStatus((($) => $['panel-the-image-understanding-example-passed-in-seconds-this-does-not-guarantee-that-every-expression-will-be-understood-save-chat-settings-to-apply-it']),false,{seconds:(result.latencyMs/1000).toFixed(2)});}
      else probeStatus((($) => $['panel-test-succeeded-returned-text-in-seconds-this-does-not-verify-image-understanding-save-chat-settings-to-apply-it']),false,{model:result.model,seconds:(result.latencyMs/1000).toFixed(2)});
    }catch{if(epoch===probeEpoch)probeStatus((($) => $['panel-the-service-check-could-not-be-completed-try-again']),true);}
    finally{probeBusy=false;$('#fetch-models').disabled=$('#test-api').disabled=$('#test-vision').disabled=false;$('#ai-form').setAttribute('aria-busy','false');}
  }
  $('#fetch-models').onclick=()=>probe('models');$('#test-api').onclick=()=>probe('test');
  $('#test-vision').onclick=()=>probe('vision');
  window.DesktopArchivePanel.init({toast,tab});
  $('#persona-form').onsubmit=async e=>{
    e.preventDefault();const button=e.submitter||$('#persona-form button[type="submit"]');button.disabled=true;
    try{const result=await api.saveAI({persona:$('#persona').value,notes:$('#notes').value});if(result.error){toast(result.error,true);return;}render(await api.get());$('#persona-save-status').textContent=tr((($) => $['panel-saved-locally']));toast(tr((($) => $['panel-speech-style-and-companionship-notes-saved-service-settings-were-unchanged'])));}catch{toast(tr((($) => $['panel-save-failed-the-draft-was-kept-try-again'])),true);}finally{button.disabled=false;}
  };
  const chatPromptEditor=window.attachPromptEditor('dialogue');
  $('#ai-form').onsubmit=async e=>{
    e.preventDefault();const config={};for(const k of ['baseUrl','model','apiKey'])config[k]=$('#'+k).value;
    config.prompt=chatPromptEditor.input.value;
    config.vision=$('#vision').value;config.visionProof=visionProof;config.maxOutputTokens=Number($('#maxOutputTokens').value);
    const result=await api.saveAI(config);if(result.error){toast(result.error,true);return;}resetProbe();visionProof='';$('#apiKey').value='';const saved=await api.get();$('#vision').value=saved.ai.vision||'unknown';render(saved);toast(tr(result.sessionOnly?(($) => $['panel-settings-saved-the-key-is-kept-only-until-this-session-ends']):(($) => $['panel-chat-settings-saved-you-can-start-chatting'])));
  };
  $('#character-form').onsubmit=async e=>{
    e.preventDefault();const button=e.submitter||$('#character-form button[type="submit"]');button.disabled=true;
    const groups=$('#story-groups').value,drunk=$('#story-drunk').checked;
    try{const result=await api.character({address:$('#address').value,relationship:$('#relationship').value,catchphrase:$('#catchphrase').value,notes:$('#character-notes').value,story:{unlockedGroups:groups.split(/[\s,，;；]+/).filter(Boolean),relationshipBranch:'vow',drunk}});if(result.error){toast(result.error,true);return;}if($('#story-groups').value===groups)$('#story-groups').value=(result.story?.unlockedGroups||[]).join('\n');if($('#story-drunk').checked===drunk)$('#story-drunk').checked=!!result.story?.drunk;render(result);toast(tr((($) => $['panel-companionship-preferences-and-confirmed-story-state-saved'])));}
    catch{toast(tr((($) => $['panel-companionship-preferences-were-not-saved-the-draft-was-kept-try-again'])),true);}finally{button.disabled=false;}
  };
  $('#clear-key').onclick=async()=>{const result=await api.saveAI({clearKey:true});if(result.error){toast(result.error,true);return;}resetProbe(true,true);$('#apiKey').value='';render(await api.get());toast(tr((($) => $['panel-key-removed'])));};
  $('#import-pack').onclick=async()=>{const result=await api.importPack();if(result.error)toast(result.error,true);else if(result.ok){render(await api.get());toast(tr((($) => $['panel-imported']),{name:result.name}));}};
  if(api.platformManaged){
    for(const id of ['settings','ba-settings']){const legacy=document.getElementById(id);legacy.hidden=true;legacy.inert=true;}
    for(const button of document.querySelectorAll('#companion [data-action="feed"], #companion [data-action="rest"]'))button.hidden=true;
    for(const target of document.querySelectorAll('[data-bunji-target="settings"]'))target.onclick=e=>{e.preventDefault();e.stopPropagation();api.openManagement({page:'role',section:'character'});};
  }
  const initial=await api.get();chatPromptEditor.set(initial.ai.prompt);$('#vision').value=initial.ai.vision||'unknown';for(const k of ['baseUrl','model','persona','notes','maxOutputTokens'])$('#'+k).value=initial.ai[k];for(const k of ['address','relationship','catchphrase'])$('#'+k).value=initial.character[k];$('#character-notes').value=initial.character.notes;$('#story-groups').value=(initial.story?.unlockedGroups||[]).join('\n');$('#story-drunk').checked=!!initial.story?.drunk;render(initial);document.querySelector('.version').textContent='PERSONAL EDITION · '+initial.version+(initial.build?' · '+initial.build:'');portraits.forEach(p=>p.speak({text:initial.greeting}));api.onUpdate(render);tab(location.hash.slice(1)||'companion');window.__panelReady=true;
})().catch(()=>{document.querySelector('#toast').hidden=false;document.querySelector('#toast').textContent=window.panelTranslate?.('面板未能初始化，请退出后重新打开。')||'面板未能初始化，请退出后重新打开。';});
