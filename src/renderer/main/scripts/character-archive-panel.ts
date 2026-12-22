// @ts-nocheck — Legacy browser script or shared CommonJS module.
(()=>{
  function create({root,api,restore}){
  const $=id=>root.querySelector('#'+id);
  const categories=[['profile',($)=>$['archive-category-profile']],['relations',($)=>$['archive-category-relationships']],['history',($)=>$['archive-category-history']],['topics',($)=>$['archive-category-topics']],['settings',($)=>$['archive-category-settings']],['files',($)=>$['archive-category-files']]];
  let clickHandler;
  let generation=0,view='effective',initialized=false;
  let data,loading=false,category='profile',entries=[],state,notify=()=>{},navigate=()=>{},searchTimer,searchEpoch=0,detailEpoch=0,documentMatches=[],currentDetail=null,languageHandler;
  let warnings='',statusText=null,statusValues={},statusIsContent=false,premiseKey=null;
  const t=(selector,values={})=>window.archiveTranslate(selector,values);
  const translateMessage=(value,values={})=>typeof value==='function'?t(value,values):window.archiveError(value);
  const presentation=()=>window.renderCharacterArchive;
  const archiveTitle=()=>root.querySelector('[data-archive-title], .ba-header h1');
  function displayName(){const original=data.identity.name,effective=view==='effective'&&data.effective?data.effective.name:original;return effective!==original?effective:data.identity.localizedNames?.[window.desketI18n?.language]||original;}
  function showIdentity(){
    const name=displayName();
    archiveTitle().textContent=api.platformManaged?name:t(($) => $['archive-window-title'],{name});
    const kicker=root.querySelector('.ba-kicker');if(kicker)kicker.textContent=data.identity.characterId+' / '+data.identity.version;
  }
  const request=(command,id)=>api.archive(command,id,{revision:data?.revision});
  const query=()=>$('ba-search').value.trim().toLocaleLowerCase();
  function status(text,values={},isContent=false){statusText=text;statusValues=values;statusIsContent=isContent;$('ba-status').textContent=translateMessage(text,values);}
  function premise(text,fixed=false){premiseKey=fixed?text:null;$('ba-premise-text').textContent=fixed?t(text):text;}
  function condition(item){
    const groups=item.requiresGroups||[];
    if(!groups.length)return '';
    return t(($) => $['archive-story-conditions'],{groups:groups.join(window.desketI18n?.language==='en'?', ':'、'),status:!state?t(($)=>$['archive-condition-reading-only']):groups.every(id=>state?.story?.unlockedGroups?.includes(id))?t(($)=>$['archive-condition-confirmed']):t(($)=>$['archive-condition-unconfirmed'])});
  }
  async function sourceAction(id,action){
    try{const result=await api.archiveOpen(id,action,{revision:data?.revision});if(result.error)notify(window.archiveError(result.error),true);else notify(action==='open'?t(($)=>$['archive-source-open-requested']):t(($)=>$['archive-source-reveal-requested']));}
    catch{notify(t(($) => $['archive-source-action-failed']),true);}
  }
  function makeEntries(){
    const p=data.profile,items=[];
    const add=(id,title,text,section,extra={})=>items.push({id,title,text,section,...extra});
    add('identity',t(($) => $['archive-profile-identity']),p.identity?.summary||t(($) => $['archive-profile-no-identity']),'profile',{sourceIds:p.identity?.sourceIds,file:'profile'});
    if(p.referenceTime?.policy)add('reference-time',t(($) => $['archive-profile-history-time']),p.referenceTime.policy,'history',{file:'profile'});
    if(p.review?.scope)add('review-scope',t(($) => $['archive-profile-review-scope']),p.review.scope,'profile',{file:'profile'});
    if(data.playerRelationship)add('player-review',t(($) => $['archive-profile-player-review']),data.playerRelationship.reviewNote,'profile',{file:'player-relationship',sourceIds:data.playerRelationship.sourceIds});
    for(const [key,title] of [['traits',($)=>$['archive-profile-personality']],['speech',($)=>$['archive-profile-speech']],['oocBoundaries',($)=>$['archive-profile-boundaries']],['scenarioRules',($)=>$['archive-profile-scene-rules']]])add(key,t(title),(p[key]||[]).join('\n'),'profile',{file:'profile'});
    const labels={respect:($)=>$['archive-style-seniors'],work:($)=>$['archive-style-work'],care:($)=>$['archive-style-practical-care'],peers:($)=>$['archive-style-companions'],praise:($)=>$['archive-style-praise'],emotion:($)=>$['archive-style-emotion'],greeting:($)=>$['archive-style-greeting'],pause:($)=>$['archive-style-pause'],pronouns:($)=>$['archive-style-pronouns'],oyakata:($)=>$['archive-style-foreman'],'that-guy':($)=>$['archive-style-acquaintances'],resign:($)=>$['archive-style-resignation'],thanks:($)=>$['archive-style-thanks'],question:($)=>$['archive-style-questions'],demonstrate:($)=>$['archive-style-demonstration'],'practical-care':($)=>$['archive-style-care-expression'],yes:($)=>$['archive-style-response'],retort:($)=>$['archive-style-rebuttal'],surprise:($)=>$['archive-style-surprise'],'player-warmth':($)=>$['archive-style-player-warmth']};
    for(const rule of [...p.styleRules,...p.catchphrases])add('rule-'+rule.id,Object.hasOwn(labels,rule.id)?t(labels[rule.id]):rule.id,rule.text,'profile',{...rule,file:'profile'});
    const factSections=new Map();for(const [title,ids] of Object.entries(data.sections))for(const id of ids)factSections.set(id,title);
    for(const fact of data.facts){const originalGroup=factSections.get(fact.id),group=originalGroup||t(($) => $['archive-profile-other-facts']);add(fact.id,fact.text.length>30?fact.text.slice(0,30)+'…':fact.text,fact.text,['基础档案','偏好与习惯','身份态度','行动与表达'].includes(originalGroup)?'profile':'history',{...fact,group,file:'facts'});}
    for(const rule of p.worldview)add('world-'+rule.id,rule.topic,rule.fact,'history',{...rule,file:'profile'});
    for(const relation of data.relationships)add('relation-'+relation.id,relation.name,relation.role+'\n'+relation.attitude,'relations',{...relation,id:'relation-'+relation.id,relationId:relation.id,kind:'relation',file:'profile'});
    for(const file of data.files)add('file-'+file.id,file.title,file.group+'\n'+file.relative,'files',{file:file.id,kind:'file',document:file.readable,available:file.available});
    for(const topic of data.topics){const file=data.files.find(file=>file.relative===topic.document);if(file)add('topic-'+file.id,file.title,(topic.sections||[]).map(s=>s.title).join('\n'),'topics',{file:file.id,kind:'file',document:true,available:file.available});}
    for(const item of items)if(item.file&&!data.files.some(f=>f.id===item.file))delete item.file;
    if(view==='effective'&&data.effective){
      const projected=data.effective,originalFactIds=new Set(data.facts.map(f=>f.id));
      const kept=items.filter(e=>e.section!=='relations'&&e.id!=='identity'&&e.id!=='traits'&&!e.id.startsWith('world-')&&!originalFactIds.has(e.id));
      for(const d of projected.details){
        const suffix=d.id.includes(':fact-')?d.id.split(':fact-').pop():null;
        const id=d.id.endsWith(':identity')&&d.characterId===data.identity.characterId?'identity':suffix||d.id;
        kept.push({id,title:d.title||t(($) => $['archive-profile-character-info']),text:d.text,section:['background','trait','note'].includes(d.kind)?'profile':'history',sourceIds:d.sourceIds,requiresGroups:d.conditions||[],userEdited:d.userEdited});
      }
      if(!kept.some(e=>e.id==='identity'))kept.unshift({id:'identity',title:t(($) => $['archive-profile-identity']),text:t(($) => $['archive-profile-hidden-identity']),section:'profile'});
      for(const r of projected.relationships)kept.push({...r,id:'relation-'+r.id,relationId:r.id,title:r.name,text:[r.role,r.attitude].filter(Boolean).join('\n'),section:'relations',kind:'relation'});
      entries=kept;
    }else entries=items;
  }
  const viewEntry=item=>({
    id:item.id,
    title:item.title,
    text:item.text,
    condition:condition(item),
    category:item.userEdited?t(($) => $['archive-entry-personal-edit']):item.kind==='file'?t(($) => $['archive-entry-local-file']):item.group||(categories.find(([id])=>id===item.section)?.[1]?t(categories.find(([id])=>id===item.section)[1]):''),
    relation:item.kind==='relation'?{id:item.relationId,role:item.role}:undefined,
    select:()=>select(item),
  });
  const related=(item, label=item.text)=>({id:item.id,label,show:()=>select(item)});
  function closeDetail(){++detailEpoch;currentDetail=null;presentation().detail(null);}
  async function select(item,focus=true){
    if(!item)return;
    const previous=currentDetail?.item.id===item.id?currentDetail:null,epoch=++detailEpoch,sourceIds=[...new Set(item.sourceIds||[])];
    const player=view==='original'&&data.identity.characterId==='example-work.bunji'&&item.kind==='relation'&&item.relationId==='player';
    const file=data.files.find(file=>file.id===item.file);
    const topics=data.topics.filter(topic=>(topic.sections||[]).some(section=>section.factIds?.includes(item.id))).map(topic=>data.files.find(file=>file.relative===topic.document)).filter(Boolean);
    const detail={
      item:viewEntry(item),
      origin:item.userEdited?t(($)=>$['archive-origin-personal-edit']):item.kind==='relation'&&item.relationId==='player'?t(($)=>$['archive-origin-player-relationship']):t(($)=>$['archive-origin-original']),
      context:player?{premise:data.premise.instruction,review:data.playerRelationship,facts:data.playerRelationship?data.facts.filter(fact=>fact.researchTopic==='player-relationship').map(fact=>entries.find(entry=>entry.id===fact.id)).filter(Boolean).map(entry=>related(entry)):[]}:undefined,
      related:(item.factIds||[]).map(id=>entries.find(entry=>entry.id===id)).filter(Boolean).map(entry=>related(entry)),
      topics:topics.map(file=>entries.find(entry=>entry.id==='topic-'+file.id)).filter(Boolean).map(entry=>related(entry,t(($) => $['archive-read-topic'],{title:entry.title}))),
      notes:[item.evidenceKind&&t(($) => $['archive-evidence-metadata'],{kind:item.evidenceKind,precision:item.precision,time:item.referenceTime}),item.stage&&t(($) => $['archive-evidence-stage'],{stage:item.stage}),item.applicability&&t(($) => $['archive-evidence-conditions'],{conditions:item.applicability})].filter(Boolean),
      source:item.file?{path:file?.relative||item.file,external:file?.external,act:action=>sourceAction(item.file,action)}:undefined,
      evidence:{ids:sourceIds,read:id=>request('evidence',id)},document:item.document?(previous?.document||{}):undefined,
      close(){
        closeDetail();
        root.querySelector('[data-entry="'+CSS.escape(item.id)+'"]')?.focus();
      },
    };
    currentDetail=detail;presentation().focusDetail(detail);
    if(focus&&epoch===detailEpoch){
      const host=$('ba-detail');
      const viewport=host.querySelector('[data-slot="scroll-area-viewport"]')||host;
      viewport.focus({preventScroll:true});
      const stacked=api.platformManaged?getComputedStyle(host).position==='static':matchMedia('(max-width: 850px)').matches;
      if(stacked)host.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
    }
    if(item.document&&detail.document.text===undefined&&!detail.document.error&&!detail.document.errorSelector){
      try{const result=await request('document',item.file);if(epoch!==detailEpoch)return;detail.document={text:result.text,error:result.error};}
      catch{if(epoch!==detailEpoch)return;detail.document={errorSelector:($)=>$['archive-error-document-read']};}
      currentDetail=detail;presentation().focusDetail({...detail});
    }
  }
  function navigation(){
    presentation().nav({mode:view,category,categories:categories.filter(([id])=>id!=='settings'||!api.platformManaged).map(([id,title])=>[id,t(title)]),select:show,switchMode(mode){
      view=mode;closeDetail();if(data){makeEntries();showIdentity();updateWarnings();}draw();
    },reload:()=>load(true),openGraph:api.openGraph ? ()=>Promise.resolve(api.openGraph()).catch(error=>notify(window.archiveError(error.message),true)) : undefined,warnings});
  }
  function draw(){
    const settings=category==='settings';$('ba-settings').hidden=!settings;$('ba-browser').hidden=settings;navigation();
    if(settings){status(($)=>$['archive-status-preferences'],{},true);return;}
    if(!data)return;
    const q=query();
    const visible=q?entries.filter(item=>(item.id+'\n'+item.title+'\n'+item.text+'\n'+(item.sourceIds||[]).join(' ')).toLocaleLowerCase().includes(q)||item.document&&documentMatches.includes(item.file)):entries.filter(item=>item.section===category);
    const categoryLabel=t(categories.find(([id])=>id===category)[1]);
    const identity=entries.find(item=>item.id==='identity');
    if(q)status(($)=>$['archive-status-search-results'],{count:visible.length},true);else status(($)=>$['archive-status-category-results'],{category:categoryLabel,count:visible.length},true);
    presentation().content({
      rows:visible.map(viewEntry),
      empty:visible.length?undefined:q?t(($)=>$['archive-empty-search']):category==='files'?t(($)=>$['archive-empty-files']):t(($)=>$['archive-empty-category']),
      categoryLabel:q?undefined:categoryLabel,
      relationshipMap:category==='relations'&&!q&&visible.length?{
        name:displayName(),
        center:identity?viewEntry(identity):undefined,
      }:undefined,
    });
  }
  function updateWarnings(){warnings=[...data.warnings,...(view==='effective'?data.effective?.warnings||[]:[])].map(window.archiveError).join(window.desketI18n?.language==='en'?'; ':'；');}
  async function load(force=false){
    if((data||loading)&&!force)return;const epoch=++generation;loading=true;data=null;entries=[];++detailEpoch;++searchEpoch;clearTimeout(searchTimer);documentMatches=[];$('ba-search').value='';closeDetail();presentation().content(null);
    root.setAttribute('aria-busy','true');
    try{const result=await api.archive('catalog');if(epoch!==generation)return;if(result.error)throw Error(result.error);data=result;if(!data.effective)view='original';makeEntries();premise(result.premise.instruction||(($)=>$['archive-no-default-relationship']),!result.premise.instruction);
      showIdentity();
      updateWarnings();
      const previous=restore;
      restore=null;
      if(previous && categories.some(([id])=>id===previous.category && id!=='settings')) {
        category=previous.category;
        if(previous.mode==='original') {view='original';makeEntries();showIdentity();updateWarnings();}
        $('ba-search').value=previous.search;
      }
      draw();
      if(previous?.search)$('ba-search').oninput();
      const selected=previous?.selected && entries.find(item=>item.id===previous.selected);
      if(selected)void select(selected,false);
      window.__characterArchiveReady=true;root.dataset.archiveReady='true';}
    catch(error){if(epoch!==generation)return;status(error.message||(($)=>$['archive-error-archive-read']));presentation().content({rows:[],failed:()=>load(true)});}
    finally{if(epoch===generation){loading=false;root.setAttribute('aria-busy','false');}}
  }

  function show(id){if(id==='settings'&&!api.platformManaged&&data?.identity.characterId!=='example-work.bunji'){navigate('settings');document.getElementById('character-options')?.scrollIntoView({block:'start'});return;}if(api.platformManaged&&id==='settings'){api.openManagement({page:'role',section:'character'});return;}category=categories.some(([key])=>key===id)?id:'profile';closeDetail();draw();}
  return {
    location(){return {category,mode:view,search:$('ba-search').value,selected:currentDetail?.item.id};},
    init({toast,tab}){
      if(initialized)return;initialized=true;notify=toast;navigate=tab;
      archiveTitle().textContent=t(($)=>$['archive-category-profile']);
      if(!api.platformManaged)root.querySelector('.ba-header p').textContent=t(($) => $['archive-archive-description']);
      premise(($)=>$['archive-default-relationship-hint'],true);
      navigation();
      languageHandler=()=>{
        if(!api.platformManaged)root.querySelector('.ba-header p').textContent=t(($) => $['archive-archive-description']);
        if(premiseKey)premise(premiseKey,true);
        if(data){const selected=currentDetail?.item.id,oldStatus=statusText,oldValues=statusValues,oldIsContent=statusIsContent;makeEntries();showIdentity();updateWarnings();draw();if(selected){const item=entries.find(row=>row.id===selected);if(item)void select(item,false);}if(oldStatus&&!oldIsContent)status(oldStatus,oldValues);}
        else{archiveTitle().textContent=t(($)=>$['archive-category-profile']);navigation();if(statusText)status(statusText,statusValues,statusIsContent);}
      };
      window.desketI18n?.on('languageChanged',languageHandler);
      document.addEventListener('click',clickHandler=event=>{const target=event.target.closest('[data-bunji-target]');if(target&&root.contains(target)){if(api.platformManaged&&target.dataset.bunjiTarget==='settings'){api.openManagement({page:'role',section:'character'});return;}navigate('bunji');show(target.dataset.bunjiTarget);$('ba-settings').scrollIntoView({block:'start'});}});
      $('ba-search').oninput=()=>{
        clearTimeout(searchTimer);const epoch=++searchEpoch;documentMatches=[];if(category==='settings')category='profile';draw();
        searchTimer=setTimeout(async()=>{try{const result=await request('search',query());if(epoch!==searchEpoch)return;documentMatches=result.ids||[];draw();if(result.error)status(result.error);}catch{if(epoch===searchEpoch)status(($)=>$['archive-error-fulltext-unavailable']);}},250);
      };
    },
    activate(active){if(active)load(true);else{generation++;loading=false;data=null;entries=[];currentDetail=null;detailEpoch++;searchEpoch++;clearTimeout(searchTimer);}},show,
    dispose(){generation++;detailEpoch++;searchEpoch++;clearTimeout(searchTimer);document.removeEventListener('click',clickHandler);if(languageHandler)window.desketI18n?.off('languageChanged',languageHandler);},
    update(next){state=next;},
  };
  }
  window.CharacterArchivePanel={create};
  if(window.desket)window.DesktopArchivePanel=create({root:document.getElementById('bunji'),api:{...window.desket,openGraph:()=>window.desket.openManagement({page:'graph'})}});
})();
