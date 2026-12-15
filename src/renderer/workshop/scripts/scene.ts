// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable eslint/no-unused-vars */
(async()=>{
  const api=window.desket,$=s=>document.querySelector(s),canvas=$('#figure'),bubble=$('#bubble'),stage=$('#stage'),input=$('#message');
  const tr = (value, values = {}) => typeof value === 'function' ? window.sceneTranslate?.(value, values) ?? '' : String(value ?? '');
  const [manifest,,backdrops]=await Promise.all([window.desket.characterResource('appearance').then(manifest=>{
    window.DesketComposition.configureManifest(manifest);
    window.DesketInteraction.configure(manifest.characterRules?.interactions);
    return {...manifest,scenes:{}};
  }),document.fonts.ready,api.sceneBackdrop().catch(()=>[])]);
  const portrait=new window.DesketPortrait(canvas,manifest);window.__scenePortrait=portrait;
  const petCursor=new window.DesketPetCursor(canvas,e=>portrait.containsPoint(e.clientX,e.clientY));
  portrait.onDraw=()=>petCursor.refresh();
  const measure=document.createElement('canvas').getContext('2d');
  const sequence=new window.DesketSceneBubble.Sequence(),queue=[];
  const sceneNames={work:(($) => $['scene-worksite-materials-yard']),break:(($) => $['scene-worksite-break-room']),home:(($) => $['scene-home']),festival:(($) => $['scene-festival']),bath:(($) => $['scene-bath'])};
  const backdropSelect=$('#scene-backdrop'),backdropField=$('#scene-backdrop-field');
  window.renderSceneBackdrops(backdrops.length?backdrops:null);
  const backdropImages=new Map();
  function followLocation(location){
    if(!location)return null;
    if(!backdropImages.has(location)){
      const request=api.sceneBackdrop({location}).catch(()=>{backdropImages.delete(location);return null;});
      backdropImages.set(location,request);
    }
    return backdropImages.get(location);
  }
  let chosenBackdrop=null,shownBackdrop=null,selectingBackdrop=false;
  let serial=0,speechKey='',latest=await api.get(),error='',errorKey='',statusKey='',appearanceErrorKey='',appearanceNotice='',pending=false,composing=false,settling=false,active=true,hover=false,lastFrame=0,current=null,clock=null,speechVersion=0;
  const badge=$('#scene-badge'),presentation=latest.characterPack.presentation;
  badge.onload=()=>{badge.hidden=false;};
  badge.src=api.characterAsset(presentation.badge||presentation.avatar);
  function identity(){const i=window.desketI18n,pack=latest.characterPack,name=pack.presentation?.localized?.[i?.language]?.name||pack.name;document.title=name+' · '+(i?.t(($) => $['core-panel-identity-scene'])||'情景互动');canvas.setAttribute('aria-label',i?.t(($) => $['core-panel-identity-scene-interaction'],{name})||'点击'+name+'的不同部位互动');bubble.setAttribute('aria-label',i?.t(($) => $['core-panel-identity-reply'],{name})||name+'的回应');}
  window.desketI18n?.on('languageChanged',()=>{identity();caption(latest);composer();if(statusKey)$('#status').textContent=tr(statusKey);if(appearanceErrorKey)$('#appearance-error').textContent=tr(appearanceErrorKey);});identity();
  if(latest.characterPack.characterId==='example-work.bunji'){sceneNames.home=(($) => $['scene-s-home']);sceneNames.bath=(($) => $['scene-s-home-bathroom']);sceneNames.festival=(($) => $['scene-festival-drum-float']);}
  function caption(state){const scene=state.sceneContext?.scene;if(!scene)return;const pack=state.characterPack,name=pack.presentation?.localized?.[window.desketI18n?.language]?.name||pack.name;$('#scene-title').textContent=shownBackdrop?.name||tr(sceneNames[scene]||(($) => $['scene-scene-interaction']),{name});$('#scene-speaker span').textContent=name;$('#mode-label').textContent=tr(state.settings.adultMode?(($) => $['scene-adult-assets-enabled']):(($) => $['scene-normal-mode']));}
  function setStatus(key){statusKey=key;$('#status').textContent=key?tr(key):'';}
  const voice=new DesketVoice.Player();voice.configure(latest.settings);await voice.load();window.__voice=voice;
  const fallbackMusic=manifest.sceneMusic?api.characterAsset(manifest.sceneMusic):null;
  const audio=new Map();
  function syncMusic(settings=latest.settings){
    for(const player of audio.values()){
      player.volume=Math.max(0,Math.min(1,settings.voiceVolume/100));
      if(active&&!document.hidden&&settings.sceneSound&&!settings.focusMode){if(player.paused)player.play().catch(()=>{});}else player.pause();
    }
  }
  function setSources(sources){
    const wanted=new Set(sources.filter(Boolean));
    for(const [source,player] of audio)if(!wanted.has(source)){
      player.pause();player.removeAttribute('src');player.load();audio.delete(source);
    }
    for(const source of wanted)if(!audio.has(source)){
      const player=new Audio(source);player.loop=true;audio.set(source,player);
    }
    syncMusic();
  }
  function showScenery(backdrop){
    shownBackdrop=backdrop;
    const art=backdrop?.scenery;
    function image(id, source){
      const node=$(id);
      node.hidden=!source;
      if(!source)node.removeAttribute('src');
      else if(node.getAttribute('src')!==source)node.src=source;
    }
    image('#scene-background',art?.background);
    image('#scene-tables',art?.tables);
    image('#scene-tea',art?.tea);
    image('#scene-food',art?.food);
    image('#scene-dialogue-frame',art?.dialogue?.frame);
    image('#scene-dialogue-nameplate',art?.dialogue?.nameplate);
    $('#scene-speaker').hidden=!art?.dialogue;
    bubble.toggleAttribute('data-scene-frame',!!art?.dialogue);
    setSources([art?.music||fallbackMusic,art?.ambient]);
  }
  const protectedReply=line=>line?.bodyInteraction===true||['chat','local-fallback','appearance-manual'].includes(line?.source);
  const bodyBlocked=()=>!!(pending||latest.busy||latest.bodyInteractionBlocked||protectedReply(current)||queue.some(protectedReply));
  function finishReply(line){if(protectedReply(line)&&line.id)api.replyPlaybackEnd?.(line.id);}
  const appearancePlayer=new DesketAppearancePlayback.Client({surface:'scene',getState:()=>latest,isActive:manual=>active&&!document.hidden&&(!hover||manual),
    load:event=>DesketAppearancePlayback.prepare(event,latest,manifest,file=>portrait.image(file)),commit:api.appearanceCommit,status:api.appearanceStatus,discard:api.appearanceDiscard,
    preview:step=>{portrait.previewBundle=step?.rig?.bundle||null;portrait.cover=!!step?.cover;portrait.draw(performance.now());return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));},
    onError:()=>{appearanceErrorKey=(($) => $['scene-the-outfit-could-not-be-loaded-the-current-appearance-was-kept']);document.querySelector('#appearance-error').textContent=tr(appearanceErrorKey);}});
  appearancePlayer.onRunning=DesketAppearancePlayback.controls(appearancePlayer,document);
  api.onAppearanceCancel?.(()=>appearancePlayer.cancel('task-ended'));
  window.__appearancePlayer=appearancePlayer;
  appearancePlayer.update(latest);
  api.onAppearanceTask?.(async task=>{let ok=false;try{if(task.mode==='preload')ok=await appearancePlayer.preload(task.events);else if(task.mode==='advance')ok=await appearancePlayer.advance(task.line,task.offset);}catch{}api.appearanceTaskResult({token:task.token,ok});});
  async function readThrough(){
    if(appearancePlayer.busy)await appearancePlayer.busy;
    const lines=[current,...queue].filter(Boolean);
    for(const line of lines)if(DesketAppearancePlayback.events(line).some(e=>appearancePlayer.relevant(e)))await appearancePlayer.advance(line,Number.MAX_SAFE_INTEGER,true);
    for(const line of lines)finishReply(line);
    queue.length=0;clock=null;hover=false;voice.stop();portrait.player.stop();sequence.replace('');current=null;bubble.hidden=true;
  }
  function position(randomize=true){
    const r=stage.getBoundingClientRect(),b=portrait.box;
    const textStyle=getComputedStyle($('#line')),style=getComputedStyle(bubble);
    measure.font=textStyle.font;measure.letterSpacing=textStyle.letterSpacing;
    const desiredWidth=Math.max(90,Math.ceil(measure.measureText(sequence.text).width)+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+2);
    let place=window.DesketSceneBubble.placement(r.width,r.height,b?{x:b.x-r.x,width:b.width}:null,randomize?Math.random:()=>bubble.dataset.side==='right'?.75:.25,desiredWidth);
    bubble.dataset.side=place.side;bubble.style.width=place.width+'px';
    $('#scene-line-scroll').style.maxHeight=Math.max(24,r.height*.65-32)+'px';
    const head=portrait.anchors?.speech?{x:portrait.anchors.speech.x-r.x,y:portrait.anchors.speech.y-r.y}:window.DesketSceneBubble.headAnchor(b?{x:b.x-r.x,y:b.y-r.y,width:b.width,height:b.height}:{x:r.width*.28,y:8,width:r.width*.44,height:r.height-8},portrait.pose,portrait.info?.contentTop||0);
    place.y=Math.max(bubble.hasAttribute('data-scene-frame')?34:12,Math.min(r.height-bubble.offsetHeight-12,head.y-bubble.offsetHeight/2));
    // Approach the visible silhouette at this height, not the PNG's empty margins.
    if(b&&portrait.ready){
      const cr=canvas.getBoundingClientRect(),scale=canvas.height/cr.height;
      const top=Math.max(0,Math.floor((r.top+place.y-4-cr.top)*scale)),bottom=Math.min(canvas.height,Math.ceil((r.top+place.y+bubble.offsetHeight+4-cr.top)*scale));
      if(bottom>top){
        const band=window.DesketSceneBubble.bandBounds(portrait.ctx.getImageData(0,top,canvas.width,bottom-top).data,canvas.width);
        if(band){const sx=cr.width/canvas.width;const close=window.DesketSceneBubble.placement(r.width,r.height,{x:cr.left-r.left+band.x*sx,width:band.width*sx},()=>place.side==='right'?.75:.25,place.width);place.x=close.x;}
      }
    }
    bubble.style.left=place.x+'px';bubble.style.top=place.y+'px';
    const frame=window.DesketSceneBubble.frame(bubble.offsetWidth,bubble.offsetHeight,place.side,{x:head.x-place.x,y:head.y-place.y});
    $('#bubble-art').setAttribute('viewBox',`0 0 ${bubble.offsetWidth} ${bubble.offsetHeight}`);
    $('#bubble-shadow').setAttribute('d',frame.outline);$('#bubble-outline').setAttribute('d',frame.outline);$('#bubble-inset').setAttribute('d',frame.inset);$('#bubble-stripes').setAttribute('d',frame.stripes);
    bubble.dataset.headX=head.x;bubble.dataset.headY=head.y;
    bubble.dataset.tailBaseX=place.x+frame.base.x;bubble.dataset.tailBaseY=place.y+frame.base.y;
    bubble.dataset.tailTipX=place.x+frame.tip.x;bubble.dataset.tailTipY=place.y+frame.tip.y;
  }
  function showSentence(){
    const owner=current,index=sequence.index;
    if(!owner||!active||document.hidden)return;
    const due=DesketAppearancePlayback.events(owner).some(e=>e.offset<=sequence.offset&&!appearancePlayer.done.has(e.id));
    if(due){
      bubble.hidden=true;voice.stop();if(clock)portrait.player.progress(clock.packet('pause'));if(appearancePlayer.busy)return;
      const pending=appearancePlayer.advance(owner,sequence.offset);
      if(pending!==null)Promise.resolve(pending).then(ok=>{
        if(current!==owner||sequence.index!==index)return;
        if(ok===false){start({...owner,text:'这次没能完成，先保持原样。',spokenText:'这次没能完成，先保持原样。',presentation:null,appearanceEvent:null,appearanceEvents:[]});return;}
        showSentence();
      });return;
    }
    bubble.hidden=!sequence.text;if(bubble.hidden)return;
    $('#line').textContent=sequence.text;$('#scene-line-viewport').scrollTop=0;
    if(['important-event','proactive'].includes(current.source)){const reminderId=current.id;requestAnimationFrame(()=>{if(current?.id===reminderId&&!document.hidden&&!bubble.hidden)api.reminderShown?.(reminderId);});}
    position();bubble.style.animation='none';void bubble.offsetWidth;bubble.style.animation='';
    const source=current.spokenText||current.text;
    const offset=sequence.offset;
    const line={...current,expressionPolicy:manifest.characterRules?.appearance?.expressionPolicy,text:sequence.text,spokenText:sequence.text,fullText:source,offset:Math.max(0,offset),playbackVersion:++speechVersion,dialoguePlayback:true};
    clock=new DesketPlayback.Clock(line,clock);voice.start(line);portrait.player.prepare(line);portrait.player.progress(clock.packet('prepare'));
  }
  function start(line){current=line;sequence.replace(line.spokenText||line.text,DesketAppearancePlayback.events(line).map(e=>e.offset));showSentence();lastFrame=0;}
  function advanceSentence(ms=null){
    if(!(ms===null?sequence.next():sequence.advance(ms)))return false;
    lastFrame=0;
    if(sequence.done){finishReply(current);clock=null;voice.stop();portrait.player.stop();bubble.hidden=true;current=null;if(queue.length)start(queue.shift());}
    else showSentence();
    return true;
  }
  window.__sceneSpeechState=()=>({current:current?.text,face:current?.face,queued:queue.map(line=>line.text),playback:clock?{elapsed:clock.elapsed,offset:clock.offset,holding:clock.holding,remainingHold:clock.remainingHold,stageStarted:clock.stageStarted,speaking:clock.speaking}:null});
  function receive(line){if(!line?.text||line.system||line.kind==='system')return;if(line.source==='important-event'&&(!sequence.done||!active||document.hidden)){api.reminderDeferred?.(line.id);return;}appearancePlayer.receive(line);if(!sequence.done)queue.push(line);else start(line);}
  api.onPresentation?.(update=>{if(current?.id===update.id)current.presentation=update.segments;for(const line of queue)if(line.id===update.id)line.presentation=update.segments;});
  bubble.onpointerenter=()=>{hover=true;voice.stop();};bubble.onpointerleave=()=>hover=false;
  document.addEventListener('visibilitychange',()=>{if(document.hidden)voice.stop();syncMusic();});
  api.onActivity(({active:next})=>{active=next;portrait.active=next;if(!next){appearancePlayer.cancel('hidden');petCursor.reset();voice.stop();}syncMusic();lastFrame=0;});
  function tick(now){
    const dt=lastFrame?Math.min(100,now-lastFrame):0;lastFrame=now;
    if(!clock&&current&&!sequence.done&&!appearancePlayer.busy)showSentence();
    if(clock){
      clock.paused=!active||document.hidden||hover||!!appearancePlayer.busy;
      if(!clock.paused)clock.advance(dt);
      const packet=clock.packet(clock.paused?'pause':clock.ended&&!sequence.done?'complete':'play');portrait.player.progress(packet);
      voice.progress(packet);
    }
    if(active&&!document.hidden&&!hover&&!appearancePlayer.busy&&clock?.ended)advanceSentence();
    requestAnimationFrame(tick);
  }
  new ResizeObserver(()=>{portrait.draw(performance.now());if(!bubble.hidden)position(false);}).observe(stage);
  function composer(){
    $('#send').disabled=latest.busy||pending||selectingBackdrop;$('#cancel').hidden=!latest.busy;
    backdropSelect.disabled=latest.busy||pending||selectingBackdrop;
    $('#settings').hidden=!!(latest.ai.baseUrl&&latest.ai.model);
    const i=window.desketI18n,localStatus=latest.interactionEnabled===false?(i?.t(($) => $['core-toolbar-interaction-disabled'])||'本地互动插件已停用，请在插件中启用。'):tr((($) => $['scene-you-can-still-interact-with-the-character']));
    canvas.setAttribute('aria-disabled',String(latest.interactionEnabled===false));canvas.title=latest.interactionEnabled===false?localStatus:'';
    $('#chat-status').textContent=error||(errorKey?tr(errorKey):'')||appearanceNotice||(latest.busy?(latest.chatPending?.draft?(i?.t(($) => $['core-chat-draft'],{text:latest.chatPending.draft})||'生成中草稿：'+latest.chatPending.draft):'')||(window.desketChatPhase?.(latest.chatPending?.phase)||latest.chatPending?.phase||i?.t(($) => $['core-chat-waiting'])||'正在回应')+'…':!latest.ai.baseUrl||!latest.ai.model?tr((($) => $['scene-configure-a-service-to-start-chatting']))+' '+localStatus:latest.interactionEnabled===false?localStatus:'');
    $('#form').classList.toggle('error',!!error||!!errorKey);$('#form').setAttribute('aria-busy',String(!!latest.busy||pending));
  }
  async function render(state){
    petCursor.setScale(state.settings.cursorScale);
    backdropField.hidden=backdropSelect.options.length===0;
    voice.configure(state.settings);
    syncMusic(state.settings);
    const stale=line=>line?.appearanceFailure&&state.sceneState&&line.appearanceFailure.sessionId===state.sceneState.id&&state.sceneState.revision>line.appearanceFailure.revision&&!state.appearanceDiagnostic;
    for(let i=queue.length-1;i>=0;i--)if(stale(queue[i]))queue.splice(i,1);
    if(stale(current)){voice.stop();clock=null;portrait.player.stop();sequence.replace('');current=null;bubble.hidden=true;}
    composer();appearancePlayer.update(state);const ready=appearancePlayer.take(state);if(ready){portrait.rig.serial++;portrait.rig.bundle=ready.rig.bundle;portrait.rig.key=ready.rig.key;portrait.rig.pending=Promise.resolve();ready.rig.dispose();canvas.classList.remove('appearance-arrive');void canvas.offsetWidth;canvas.classList.add('appearance-arrive');}state=DesketAppearancePlayback.view(state,'scene');const c=state.sceneContext;if(!c)return;const id=++serial;window.__sceneReady=false;
    const selected=chosenBackdrop;
    caption(state);
    $('#helmet-label').hidden=c.outfit!=='work';$('#helmet').checked=state.settings.helmet;
    const key=c.id||[c.part,c.text,c.emotion,c.scene].join(':');if(key!==speechKey){receive(c);speechKey=key;}
    try{
      const [,backdrop]=await Promise.all([portrait.update(state),selected||followLocation(c.scene)]);if(id!==serial)return;
      if(!portrait.ready)throw new Error('立绘缺失');
      showScenery(backdrop);
      caption(state);
      if(portrait.warning){statusKey='';$('#status').textContent=portrait.warning;}else setStatus(backdrop?.scenery?.background?'':(($) => $['scene-the-background-image-is-unavailable-a-plain-background-is-shown']));
      if(!bubble.hidden)position(false);window.__sceneKey=[portrait.pose,c.outfit,c.helmet,c.scene].join(':');window.__sceneReady=true;
    }catch{if(id===serial)setStatus((($) => $['scene-system-scene-assets-could-not-be-loaded-you-can-still-chat-using-the-input-field']));}
  }
  backdropSelect.onchange=async()=>{
    selectingBackdrop=true;composer();
    try{chosenBackdrop=await api.sceneBackdrop(backdropSelect.value||null);await render(latest);}
    catch{backdropSelect.value=chosenBackdrop?.id||'';setStatus((($) => $['scene-the-background-could-not-be-changed-the-current-background-was-kept']));}
    finally{selectingBackdrop=false;composer();}
  };
  $('#form').onsubmit=async e=>{
    e.preventDefault();const draft=DesketChatInput.capture($('#form'));if((!draft.dialogue.trim()&&!draft.action.trim())||latest.busy||pending||selectingBackdrop)return;
    try{DesketChatInput.normalize(draft.payload);}catch(e){error=e.message;errorKey='';composer();return;}
    if(!latest.ai.baseUrl||!latest.ai.model){error='';errorKey=(($) => $['scene-configure-a-service-and-model-in-settings-first']);composer();return;}
    error='';errorKey='';appearanceNotice='';appearanceErrorKey='';pending=true;composer();
    try{await readThrough();const result=await api.chat(draft.payload);if(result.error)error=result.error;else{appearanceNotice=result.notice||'';document.querySelector('#appearance-error').textContent=appearanceNotice;DesketChatInput.clear($('#form'),draft);window.syncChatActionDraft?.($('#action').value);}}
    catch{errorKey=(($) => $['scene-connection-interrupted-try-again-later-your-input-was-kept']);}
    finally{pending=false;latest=await api.get();composer();}
  };
  DesketChatInput.wire($('#form'));
  $('#settings').onclick=()=>api.openPanel('settings');$('#cancel').onclick=()=>api.cancelChat();
  $('#helmet').onchange=e=>latest.sceneState?api.appearanceManual({helmet:e.target.checked}):api.settings({helmet:e.target.checked});$('#close').onclick=()=>api.closeScene();
  stage.onclick=e=>{
    if(backdropField.contains(e.target))return;
    if(e.button!==0||appearancePlayer.busy)return;
    const body=e.target===canvas&&(e.detail===0||portrait.containsPoint(e.clientX,e.clientY));
    if(body){if(bodyBlocked())return;const part=portrait.partAt(e.clientX,e.clientY);if(part)api.part(part);return;}
    advanceSentence();
  };
  canvas.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!bodyBlocked())api.part('crown');}};
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||composing)return;
    const appearance=$('#appearance');
    if(appearance.open){appearance.open=false;appearance.querySelector('summary').focus();}
    else api.closeScene();
  });
  function revokeInteraction(next){
    const stale=line=>line?.interactionOwner&&line.interactionOwner!==next.interactionOwner;
    for(let i=queue.length-1;i>=0;i--)if(stale(queue[i]))queue.splice(i,1);
    if(stale(current)){clock=null;voice.stop();portrait.player.stop();sequence.replace('');current=null;bubble.hidden=true;}
  }
  api.onUpdate(next=>{revokeInteraction(next);if(latest.appearanceDiagnostic?.status==='held'&&!next.appearanceDiagnostic){appearanceNotice='';appearanceErrorKey='';$('#appearance-error').textContent='';}if(next.chatClearRevision!==latest.chatClearRevision||next.sceneState?.epoch!==latest.sceneState?.epoch){for(let i=queue.length-1;i>=0;i--)if(protectedReply(queue[i])){finishReply(queue[i]);queue.splice(i,1);}if(protectedReply(current)){finishReply(current);clock=null;portrait.player.stop();sequence.replace('');current=null;bubble.hidden=true;}}latest=next;render(next);});
  api.onMotion(next=>{if(next.pose&&next.pose!==latest.renderPose){latest={...latest,renderPose:next.pose};render(latest);}});
  api.onSpeech(line=>{if(line.channel!=='qq'&&['chat','local-fallback','important-event','proactive','appearance-manual'].includes(line.source))receive(line);});
  api.onAppearanceFlush?.(async token=>{try{await readThrough();}finally{api.appearanceFlushed(token);}});
  api.onComposerFocus(()=>input.focus());
  window.__sceneAppearanceState=()=>({session:latest.sceneState,busy:!!appearancePlayer.busy});
  window.__sceneBubbleState=()=>({text:sequence.text,index:sequence.index,sentences:[...sequence.sentences],done:sequence.done,queued:queue.length,side:bubble.dataset.side});
  window.addEventListener('beforeunload',()=>{appearancePlayer.cancel('closed');setSources([]);for(const line of [current,...queue])finishReply(line);voice.dispose();petCursor.dispose();portrait.dispose();});
  requestAnimationFrame(tick);await render(latest);
})().catch(()=>{document.querySelector('#status').textContent=window.sceneTranslate?.(($) => $['scene-system-the-scene-could-not-be-loaded-close-it-and-try-again'])||'系统提示：情景页面未能加载，请关闭后重试。';});
