// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable eslint/no-unused-vars */
(async()=>{
  const api=window.desket,$=s=>document.querySelector(s),canvas=$('#figure'),bubble=$('#bubble'),stage=$('#stage');
  const tr = (value, values = {}) => typeof value === 'function' ? window.sceneTranslate?.(value, values) ?? '' : String(value ?? '');
  const [manifest,,backdrops]=await Promise.all([window.desket.characterResource('appearance').then(manifest=>{
    window.DesketComposition.configureManifest(manifest);
    window.DesketInteraction.configure(manifest.characterRules?.interactions);
    return {...manifest,scenes:{}};
  }),document.fonts.ready,api.sceneBackdrop().catch(()=>[])]);
  const portrait=new window.DesketPortrait(canvas,manifest);window.__scenePortrait=portrait;
  const lineText=$('#line'),lineViewport=$('#scene-line-viewport'),reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const petCursor=new window.DesketPetCursor(canvas,e=>portrait.containsPoint(e.clientX,e.clientY));
  portrait.onDraw=()=>petCursor.refresh();
  const sequence=new window.DesketSceneBubble.Sequence(),queue=[];
  const sceneNames={work:(($) => $['scene-worksite-materials-yard']),break:(($) => $['scene-worksite-break-room']),home:(($) => $['scene-home']),festival:(($) => $['scene-festival']),bath:(($) => $['scene-bath'])};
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
  let serial=0,speechKey='',latest=await api.get(),error='',errorKey='',statusKey='',appearanceErrorKey='',appearanceNotice='',pending=false,active=true,hover=false,lastFrame=0,current=null,clock=null,speechVersion=0,actionSerial=0;
  const badge=$('#scene-badge'),presentation=latest.characterPack.presentation;
  const bunji=latest.characterPack.characterId==='example-work.bunji';
  window.setScenePresentation($('#scene-canvas'),bubble,$('#composer'),undefined,bunji);
  badge.onload=()=>{badge.hidden=false;};
  badge.src=api.characterAsset(presentation.badge||presentation.avatar);
  function identity(){const i=window.desketI18n,pack=latest.characterPack,name=pack.presentation?.localized?.[i?.language]?.name||pack.name;document.title=name+' / '+(i?.t(($) => $['core-panel-identity-scene'])||'情景互动');canvas.setAttribute('aria-label',i?.t(($) => $['core-panel-identity-scene-interaction'],{name})||'点击'+name+'的不同部位互动');bubble.setAttribute('aria-label',i?.t(($) => $['core-panel-identity-reply'],{name})||name+'的回应');}
  window.desketI18n?.on('languageChanged',()=>{identity();caption(latest);composer();if(statusKey)$('#status').textContent=tr(statusKey);if(appearanceErrorKey)$('#appearance-error').textContent=tr(appearanceErrorKey);});identity();
  if(bunji){sceneNames.home=(($) => $['scene-s-home']);sceneNames.bath=(($) => $['scene-s-home-bathroom']);sceneNames.festival=(($) => $['scene-festival-drum-float']);}
  function caption(state){const scene=state.sceneContext?.scene;if(!scene)return;const pack=state.characterPack,name=pack.presentation?.localized?.[window.desketI18n?.language]?.name||pack.name;$('#scene-title').textContent=shownBackdrop?.name||tr(sceneNames[scene]||(($) => $['scene-scene-interaction']),{name});$('#scene-speaker').textContent=name;$('#mode-label').textContent=tr(state.settings.adultMode?(($) => $['scene-adult-assets-enabled']):(($) => $['scene-normal-mode']));}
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
      else if(node.getAttribute('src')!==source){node.crossOrigin='anonymous';node.src=source;}
    }
    image('#scene-background',art?.background);
    image('#scene-tables',art?.tables);
    image('#scene-tea',art?.tea);
    image('#scene-food',art?.food);
    window.setScenePresentation($('#scene-canvas'),bubble,$('#composer'),backdrop?.presentation,bunji);
    void window.setSceneDialogueArt(bubble,art?.dialogue);
    setSources([art?.music||fallbackMusic,art?.ambient]);
  }
  const sceneCanvas=$('#scene-canvas'),resetPosition=$('#scene-position-reset');
  const actorId=latest.characterPack.characterId;
  let positionKey='',position=null,scale=1,actionOrigin=null,sceneContextTimer=null,portraitBounds=[28,2,44,98],layers;
  function movePortrait({position:next,scale:nextScale}){
    position=next;
    scale=nextScale;
    window.moveSceneElement(canvas,{position,scale});
    resetPosition.hidden=position.every(value=>value===0)&&scale===1;
    portrait.draw(performance.now());
  }
  function syncSceneContext(immediate=false){
    clearTimeout(sceneContextTimer);
    const publish=()=>{
      sceneContextTimer=null;
      const current=layers?.current?.(actorId);
      if(!positionKey||!current)return;
      const request=api.sceneContext?.({sceneKey:positionKey,mark:current.mark||'',position:current.transform.position,scale:current.transform.scale});
      return request?.catch?.(()=>{});
    };
    if(immediate)return publish();
    sceneContextTimer=setTimeout(publish,120);
  }
  function installLayers(key,layout){
    const scenery=[
      ['background','#scene-background',($)=>$['scene-layer-background']],
      ['foreground','#scene-tables',($)=>$['scene-layer-foreground']],
      ['tea','#scene-tea',($)=>$['scene-layer-props']],
      ['food','#scene-food',($)=>$['scene-layer-food']],
    ].filter(([,selector])=>!$(selector).hidden).map(([id,selector,label])=>({
      id:'scenery:'+id,label:tr(label),nodes:[$(selector)],apply:value=>window.moveSceneElement($(selector),value),
    }));
    const actor={id:actorId,label:latest.characterPack.name,nodes:[canvas],thumbnail:badge.getAttribute('src'),apply:movePortrait};
    const background=scenery.filter(layer=>layer.id==='scenery:background');
    const foreground=scenery.filter(layer=>layer.id!=='scenery:background').reverse();
    layers=window.installSceneLayers([...foreground,actor,...background],
      layout||{locks:{position:false,scale:false},layers:{}},value=>{syncSceneContext();return api.sceneLayout(key,value);});
  }
  const cancelDrag=window.bindSceneDrag({figure:canvas,coordinates:sceneCanvas,position:()=>position,
    move:next=>{actionOrigin=null;movePortrait({position:next||[0,0],scale});syncSceneContext();},
    save:next=>layers?.transform(actorId,{position:next,scale}),
    canStart:event=>{
      if(!layers||layers.locked(actorId,'position')||selectingBackdrop||appearancePlayer.busy||!portrait.containsPoint(event.clientX,event.clientY))return false;
      stopAction();return true;
    },
    bounds:()=>{const [x,y,width,height]=portraitBounds;return [(12-x-width/2)/100,(88-x-width/2)/100,-y/100,(100-y-height*.35)/100];},
  });
  resetPosition.onclick=()=>{stopAction();cancelDrag();actionOrigin=null;layers?.reset(actorId);syncSceneContext(true);};
  const protectedReply=line=>line?.bodyInteraction===true||['chat','local-fallback','appearance-manual'].includes(line?.source);
  const bodyBlocked=()=>!!(pending||latest.busy||latest.bodyInteractionBlocked||protectedReply(current)||queue.some(protectedReply));
  function finishReply(line){if(protectedReply(line)&&line.id)api.replyPlaybackEnd?.(line.id);}
  const appearancePlayer=new DesketAppearancePlayback.Client({surface:'scene',getState:()=>latest,isActive:manual=>active&&!document.hidden&&(!hover||manual),
    // Keep the last complete portrait until commit. Never load intermediate layers in a scene.
    load:event=>DesketAppearancePlayback.prepare({...event,transition:null},latest,manifest,file=>portrait.image(file)),
    commit:api.appearanceCommit,status:api.appearanceStatus,discard:api.appearanceDiscard,
    onError:()=>{appearanceErrorKey=(($) => $['scene-the-outfit-could-not-be-loaded-the-current-appearance-was-kept']);document.querySelector('#appearance-error').textContent=tr(appearanceErrorKey);}});
  api.onAppearanceCancel?.(()=>appearancePlayer.cancel('task-ended'));
  window.__appearancePlayer=appearancePlayer;
  appearancePlayer.update(latest);
  const wardrobeButton=$('#appearance-trigger');
  wardrobeButton.disabled=false;
  wardrobeButton.onclick=async()=>{
    if(wardrobeButton.disabled)return;
    wardrobeButton.disabled=true;
    try{
      if(!await api.openSceneWardrobe())throw Error();
      if(wardrobeFailed)setStatus(null);
      wardrobeFailed=false;
    }catch{wardrobeFailed=true;setStatus($=>$['scene-wardrobe-failed']);}
    finally{wardrobeButton.disabled=false;}
  };
  let wardrobeFailed=false,tryOnVersion=0;
  function endTryOn(){
    tryOnVersion++;
    if(!portrait.wardrobeRig)return;
    portrait.wardrobeRig.dispose();
    portrait.wardrobeRig=null;
    portrait.draw(performance.now());
  }
  const unsubscribePreview=api.onSceneWardrobePreview?.(async selection=>{
    endTryOn();
    if(!selection||!active||document.hidden||appearancePlayer.busy||!latest.sceneState)return;
    const version=tryOnVersion,settings={...latest.sceneState.settings,...selection};
    try{
      const ready=await DesketAppearancePlayback.prepare({changed:true,settings},latest,manifest,file=>portrait.image(file));
      if(version!==tryOnVersion||!active||document.hidden||appearancePlayer.busy){ready.rig.dispose();return;}
      portrait.cancelCrossfade();
      portrait.wardrobeRig=ready.rig;
      portrait.draw(performance.now());
    }catch{
      if(version===tryOnVersion)setStatus($=>$['scene-the-outfit-could-not-be-loaded-the-current-appearance-was-kept']);
    }
  });
  window.addEventListener('beforeunload',()=>{unsubscribePreview?.();endTryOn();});
  api.onAppearanceTask?.(async task=>{let ok=false;try{if(task.mode==='preload')ok=await appearancePlayer.preload(task.events);else if(task.mode==='advance')ok=await appearancePlayer.advance(task.line,task.offset);}catch{}api.appearanceTaskResult({token:task.token,ok});});
  async function readThrough(){
    stopAction();
    if(appearancePlayer.busy)await appearancePlayer.busy;
    const lines=[current,...queue].filter(Boolean);
    for(const line of lines)if(DesketAppearancePlayback.events(line).some(e=>appearancePlayer.relevant(e)))await appearancePlayer.advance(line,Number.MAX_SAFE_INTEGER,true);
    for(const line of lines)finishReply(line);
    queue.length=0;clock=null;hover=false;voice.stop();portrait.player.stop();sequence.replace('');current=null;bubble.hidden=true;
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
    lineText.textContent='';lineViewport.scrollTop=0;$('#scene-line-announcement').textContent=sequence.text;
    if(['important-event','proactive'].includes(current.source)){const reminderId=current.id;requestAnimationFrame(()=>{if(current?.id===reminderId&&!document.hidden&&!bubble.hidden)api.reminderShown?.(reminderId);});}
    const source=current.spokenText||current.text;
    const offset=sequence.offset;
    const line={...current,expressionPolicy:manifest.characterRules?.appearance?.expressionPolicy,text:sequence.text,spokenText:sequence.text,fullText:source,offset:Math.max(0,offset),playbackVersion:++speechVersion,dialoguePlayback:true};
    clock=new DesketPlayback.Clock(line,clock);voice.start(line);portrait.player.prepare(line);portrait.player.progress(clock.packet('prepare'));
  }
  let performanceDone=Promise.resolve(),cancelPause;
  function pause(ms){
    return new Promise(resolve=>{
      const timer=setTimeout(()=>{cancelPause=null;resolve();},ms);
      cancelPause=()=>{clearTimeout(timer);cancelPause=null;resolve();};
    });
  }
  function stopAction(){
    actionSerial++;cancelPause?.();
    const base=layers?.current(actorId).transform;
    if(base)movePortrait(base);
  }
  function animatePortrait(target,duration,token){
    const from={position:[...position],scale};
    const started=performance.now();
    return new Promise(resolve=>{
      const frame=now=>{
        if(token!==actionSerial){resolve(false);return;}
        if(!layers.canPlay(actorId)||!active||document.hidden){stopAction();resolve(false);return;}
        const progress=Math.min(1,Math.max(0,(now-started)/duration));
        const eased=progress*progress*(3-2*progress);
        movePortrait({position:from.position.map((value,i)=>value+(target.position[i]-value)*eased),
          scale:from.scale+(target.scale-from.scale)*eased});
        if(progress<1)requestAnimationFrame(frame);else resolve(true);
      };
      requestAnimationFrame(frame);
    });
  }
  // The canvas scales around its bottom centre. Keep the face in frame as it grows.
  function closeUp(action,base){
    const factor={kiss:2.4,approach:1.7,leanIn:1.25,peek:1.45}[action];
    const nextScale=Math.min(3,base.scale*factor);
    const stage=sceneCanvas.getBoundingClientRect(),rect=canvas.getBoundingClientRect();
    const box=portrait.box||rect,head=portrait.anchors?.head;
    const faceX=head?.x??box.x+box.width*.5;
    const faceY=head?head.y+box.height*.12:box.y+box.height*.2;
    const pivot=rect.x+rect.width/2,ratio=nextScale/base.scale;
    const x=(stage.left+stage.width*(action==='peek' ? .72 : .5)-pivot-(faceX-pivot)*ratio)/stage.width;
    const y=(stage.top+stage.height*(action==='kiss' ? .43 : .32)-rect.bottom-(faceY-rect.bottom)*ratio)/stage.height;
    const clamp=value=>Math.max(-1,Math.min(1,value));
    return {position:[clamp(base.position[0]+x),clamp(base.position[1]+y)],scale:nextScale};
  }
  async function playSceneAction(action,token){
    if(!['approach','retreat','leanIn','peek','kiss'].includes(action)||!layers?.canPlay(actorId)||
      !position||reduceMotion.matches||!active||document.hidden)return;
    const base=layers.current(actorId).transform;
    if(action==='retreat'&&!actionOrigin)return;
    const target=action==='retreat'?actionOrigin:closeUp(action,base);
    if(!await animatePortrait(target,action==='kiss'?310:260,token))return;
    if(action==='kiss'){
      await pause(180);
      if(token===actionSerial)await animatePortrait(base,240,token);
      return;
    }
    actionOrigin=action==='retreat'?null:actionOrigin||base;
    layers.transform(actorId,target,'play');
    syncSceneContext(true);
  }
  async function perform(line,steps,token){
    for(const step of steps){
      if(current!==line||token!==actionSerial)return;
      const delay=(step.pauseMs||0)+(step.typingMs||0);
      if(delay)await pause(delay);
      if(current!==line||token!==actionSerial||line.sceneKey!==positionKey)return;
      if(step.sceneChange){
        await window.chooseSceneBackdrop({sceneId:step.sceneChange,replyId:line.id});
        return;
      }
      if(step.sceneMark){
        cancelDrag();
        const mark=layers?.markTarget(actorId,step.sceneMark);
        if(mark&&layers.canPlay(actorId)&&!reduceMotion.matches){
          if(!await animatePortrait(mark,320,token))return;
        }
        actionOrigin=null;
        layers?.go(actorId,step.sceneMark,false);
        syncSceneContext(true);
      }
      await playSceneAction(step.sceneAction,token);
    }
  }
  async function start(line){
    current=line;
    const token=++actionSerial;
    const beat=line.delivery;
    line.actionToken=token;
    if(beat?.before)await perform(line,beat.before,token);
    if(current!==line)return;
    const cue={sceneChange:line.sceneChange,sceneMark:line.sceneMark?.name,sceneAction:line.sceneAction};
    if(cue.sceneChange)await perform(line,[cue],token);
    if(current!==line)return;
    performanceDone=cue.sceneChange?Promise.resolve():perform(line,[cue],token);
    sequence.replace(line.spokenText||line.text,DesketAppearancePlayback.events(line).map(e=>e.offset));
    showSentence();lastFrame=0;
  }
  async function completeLine(line){
    const token=line.actionToken;
    await performanceDone;
    if(current!==line)return;
    if(line.delivery?.after)await perform(line,line.delivery.after,token);
    if(current!==line)return;
    finishReply(line);current=null;
    if(queue.length)void start(queue.shift());
  }
  function advanceSentence(ms=null){
    if(!(ms===null?sequence.next():sequence.advance(ms)))return false;
    lastFrame=0;
    if(sequence.done){clock=null;voice.stop();portrait.player.stop();bubble.hidden=true;void completeLine(current);}
    else showSentence();
    return true;
  }
  window.__sceneSpeechState=()=>({current:current?.text,face:current?.face,queued:queue.map(line=>line.text),playback:clock?{elapsed:clock.elapsed,offset:clock.offset,holding:clock.holding,remainingHold:clock.remainingHold,stageStarted:clock.stageStarted,speaking:clock.speaking}:null});
  function receive(line){if(!line?.text||line.system||line.kind==='system')return;if(line.source==='important-event'&&(current||!active||document.hidden)){api.reminderDeferred?.(line.id);return;}appearancePlayer.receive(line);if(current)queue.push(line);else void start(line);}
  api.onPresentation?.(update=>{if(current?.id===update.id)current.presentation=update.segments;for(const line of queue)if(line.id===update.id)line.presentation=update.segments;});
  bubble.onpointerenter=()=>{hover=true;voice.stop();};bubble.onpointerleave=()=>hover=false;
  reduceMotion.addEventListener?.('change',()=>{if(reduceMotion.matches)portrait.cancelCrossfade();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){portrait.cancelCrossfade();endTryOn();stopAction();voice.stop();}syncMusic();});
  api.onActivity(({active:next})=>{active=next;portrait.active=next;if(!next){portrait.cancelCrossfade();endTryOn();stopAction();appearancePlayer.cancel('hidden');petCursor.reset();voice.stop();}syncMusic();lastFrame=0;});
  function tick(now){
    const dt=lastFrame?Math.min(100,now-lastFrame):0;lastFrame=now;
    if(!clock&&current&&!sequence.done&&!appearancePlayer.busy)showSentence();
    if(clock){
      clock.paused=!active||document.hidden||hover||!!appearancePlayer.busy;
      if(!clock.paused)clock.advance(dt);
      if(!bubble.hidden){
        const text=reduceMotion.matches?sequence.text:clock.displayText||clock.glyphs[0]?.segment||'';
        if(lineText.textContent!==text){lineText.textContent=text;lineViewport.scrollTop=lineViewport.scrollHeight;}
      }
      const packet=clock.packet(clock.paused?'pause':clock.ended&&!sequence.done?'complete':'play');portrait.player.progress(packet);
      voice.progress(packet);
    }
    if(active&&!document.hidden&&!hover&&!appearancePlayer.busy&&clock?.ended)advanceSentence();
    requestAnimationFrame(tick);
  }
  new ResizeObserver(()=>portrait.draw(performance.now())).observe(canvas);
  function composer(){
    $('#send').disabled=selectingBackdrop;$('#cancel').hidden=!latest.busy;
    window.renderSceneBackdrops({entries:backdrops,value:chosenBackdrop?.id||'',busy:!!(latest.busy||pending||selectingBackdrop)});
    $('#settings').hidden=!!(latest.ai.baseUrl&&latest.ai.model);
    const i=window.desketI18n,localStatus=latest.interactionEnabled===false?(i?.t(($) => $['core-toolbar-interaction-disabled'])||'本地互动插件已停用，请在插件中启用。'):tr((($) => $['scene-you-can-still-interact-with-the-character']));
    canvas.setAttribute('aria-disabled',String(latest.interactionEnabled===false));canvas.title=latest.interactionEnabled===false?localStatus:'';
    $('#chat-status').textContent=error||(errorKey?tr(errorKey):'')||appearanceNotice||(latest.busy?(latest.chatPending?.draft?(i?.t(($) => $['core-chat-draft'],{text:latest.chatPending.draft})||'生成中草稿：'+latest.chatPending.draft):'')||(window.desketChatPhase?.(latest.chatPending?.phase)||latest.chatPending?.phase||i?.t(($) => $['core-chat-waiting'])||'正在回应')+'…':!latest.ai.baseUrl||!latest.ai.model?tr((($) => $['scene-configure-a-service-to-start-chatting']))+' '+localStatus:latest.interactionEnabled===false?localStatus:'');
    $('#form').classList.toggle('error',!!error||!!errorKey);$('#form').setAttribute('aria-busy',String(!!latest.busy||pending));
  }
  function sameAppearanceAccess(previous,next){
    return previous?.settings.adultMode===next.settings.adultMode&&
      previous?.appearanceEdits?.revision===next.appearanceEdits?.revision&&
      JSON.stringify(previous?.appearanceEdits?.assetPrivacy)===JSON.stringify(next.appearanceEdits?.assetPrivacy);
  }
  async function render(state){
    petCursor.setScale(state.settings.cursorScale);
    voice.configure(state.settings);
    syncMusic(state.settings);
    const stale=line=>line?.appearanceFailure&&state.sceneState&&line.appearanceFailure.sessionId===state.sceneState.id&&state.sceneState.revision>line.appearanceFailure.revision&&!state.appearanceDiagnostic;
    for(let i=queue.length-1;i>=0;i--)if(stale(queue[i]))queue.splice(i,1);
    if(stale(current)){stopAction();voice.stop();clock=null;portrait.player.stop();sequence.replace('');current=null;bubble.hidden=true;}
    composer();appearancePlayer.update(state);
    const ready=appearancePlayer.take(state);
    if(ready)portrait.installAppearance(ready.rig,active&&!document.hidden&&!reduceMotion.matches&&sameAppearanceAccess(portrait.state,state));
    state=DesketAppearancePlayback.view(state,'scene');const c=state.sceneContext;if(!c)return;const id=++serial;window.__sceneReady=false;
    const selected=chosenBackdrop;
    caption(state);
    const key=c.id||[c.part,c.text,c.emotion,c.scene].join(':');if(key!==speechKey){receive(c);speechKey=key;}
    try{
      const [,backdrop]=await Promise.all([portrait.update(state),selected||followLocation(c.scene)]);if(id!==serial)return;
      if(!portrait.ready)throw new Error('立绘缺失');
      const nextPositionKey=backdrop?.id||'location:'+c.scene;
      if(nextPositionKey!==positionKey){
        cancelDrag();
        window.setSceneLoading(true);
        const [saved]=await Promise.all([
          api.sceneLayout(nextPositionKey).catch(()=>null),
          backdrop?.scenery?.background?Object.assign(new Image(),{crossOrigin:'anonymous',src:backdrop.scenery.background}).decode().catch(()=>{}):null,
        ]);
        if(id!==serial)return;
        actionSerial++;cancelPause?.();actionOrigin=null;
        positionKey=nextPositionKey;
        portraitBounds=backdrop?.presentation?.portrait||[28,2,44,98];
        showScenery(backdrop);
        installLayers(nextPositionKey,saved);
        syncSceneContext(true);
      }else showScenery(backdrop);
      window.setSceneLoading(false);
      caption(state);
      if(portrait.warning){statusKey='';$('#status').textContent=portrait.warning;}else setStatus(backdrop?.scenery?.background?'':(($) => $['scene-the-background-image-is-unavailable-a-plain-background-is-shown']));
      window.__sceneKey=[portrait.pose,c.outfit,c.helmet,c.scene].join(':');window.__sceneReady=true;
    }catch{if(id===serial){window.setSceneLoading(false);setStatus((($) => $['scene-system-scene-assets-could-not-be-loaded-you-can-still-chat-using-the-input-field']));}}
  }
  window.chooseSceneBackdrop=async value=>{
    if(selectingBackdrop)return;
    stopAction();cancelDrag();
    selectingBackdrop=true;window.setSceneLoading(true);composer();
    try{chosenBackdrop=await api.sceneBackdrop(value||null);await render(latest);}
    catch{setStatus((($) => $['scene-the-background-could-not-be-changed-the-current-background-was-kept']));}
    finally{selectingBackdrop=false;window.setSceneLoading(false);composer();}
  };
  let submission=0;
  $('#form').onsubmit=async e=>{
    e.preventDefault();const draft=DesketChatInput.capture($('#form'));if((!draft.dialogue.trim()&&!draft.action.trim())||selectingBackdrop)return;
    try{DesketChatInput.normalize(draft.payload);}catch(e){error=e.message;errorKey='';composer();return;}
    if(!latest.ai.baseUrl||!latest.ai.model){error='';errorKey=(($) => $['scene-configure-a-service-and-model-in-settings-first']);composer();return;}
    error='';errorKey='';appearanceNotice='';appearanceErrorKey='';pending=true;composer();
    const request=++submission;
    DesketChatInput.clear($('#form'),draft);window.syncChatActionDraft?.($('#action').value);
    function restore(){
      if(request!==submission||$('#message').value||$('#action').value)return;
      $('#message').value=draft.dialogue;$('#action').value=draft.action;window.syncChatActionDraft?.(draft.action);
    }
    try{
      await readThrough();await syncSceneContext(true);const result=await api.chat(draft.payload);
      if(request!==submission)return;
      if(result.error){error=result.error;if(!result.accepted)restore();}
      else{appearanceNotice=result.notice||'';document.querySelector('#appearance-error').textContent=appearanceNotice;}
    }catch{if(request===submission){restore();errorKey=(($) => $['scene-connection-interrupted-try-again-later-your-input-was-kept']);}}
    finally{if(request===submission){pending=false;latest=await api.get();composer();}}
  };
  DesketChatInput.wire($('#form'));
  $('#settings').onclick=()=>api.openPanel('settings');$('#cancel').onclick=()=>api.cancelChat();
  $('#close').onclick=()=>api.closeScene();
  $('#scene-next').disabled=false;
  stage.onclick=e=>{
    if(!$('#scene-layers-panel').hidden)return;
    if(e.target.closest('.scene-canvas-tools,.scene-side-composer,.scene-layer-dock'))return;
    if(e.button!==0||appearancePlayer.busy)return;
    if(bubble.contains(e.target)&&e.target!==$('#scene-next'))return;
    const body=e.target===canvas&&(e.detail===0||portrait.containsPoint(e.clientX,e.clientY));
    if(body){if(window.selectSceneLayer(actorId)||bodyBlocked())return;const part=portrait.partAt(e.clientX,e.clientY);if(part)api.part(part);return;}
    advanceSentence();
  };
  canvas.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!window.selectSceneLayer(actorId)&&!bodyBlocked())api.part('crown');}};
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||e.defaultPrevented||document.querySelector(':popover-open')||!$('#scene-layers-panel').hidden)return;
    if(e.target.closest?.('[data-slot=select-content], [data-slot=select-trigger][data-state=open]'))return;
    api.closeScene();
  });
  function revokeInteraction(next){
    const reset=next.sceneState?.id!==latest.sceneState?.id||next.sceneState?.epoch!==latest.sceneState?.epoch||
      !sameAppearanceAccess(latest,next);
    if(reset)portrait.cancelCrossfade();
    if(reset||next.sceneState?.revision!==latest.sceneState?.revision)endTryOn();
    const stale=line=>line?.interactionOwner&&line.interactionOwner!==next.interactionOwner;
    for(let i=queue.length-1;i>=0;i--)if(stale(queue[i]))queue.splice(i,1);
    if(stale(current)){stopAction();clock=null;voice.stop();portrait.player.stop();sequence.replace('');current=null;bubble.hidden=true;}
  }
  api.onUpdate(next=>{revokeInteraction(next);if(latest.appearanceDiagnostic?.status==='held'&&!next.appearanceDiagnostic){appearanceNotice='';appearanceErrorKey='';$('#appearance-error').textContent='';}if(next.chatClearRevision!==latest.chatClearRevision||next.sceneState?.epoch!==latest.sceneState?.epoch){for(let i=queue.length-1;i>=0;i--)if(protectedReply(queue[i])){finishReply(queue[i]);queue.splice(i,1);}if(protectedReply(current)){stopAction();finishReply(current);clock=null;portrait.player.stop();sequence.replace('');current=null;bubble.hidden=true;}}latest=next;render(next);});
  api.onMotion(next=>{if(next.pose&&next.pose!==latest.renderPose){latest={...latest,renderPose:next.pose};render(latest);}});
  api.onSpeech(line=>{if(line.channel!=='qq'&&['chat','local-fallback','important-event','proactive','appearance-manual'].includes(line.source))receive(line);});
  api.onAppearanceFlush?.(async token=>{try{await readThrough();}finally{api.appearanceFlushed(token);}});
  api.onComposerFocus(()=>window.dispatchEvent(new Event('scene:focus-composer')));
  window.__sceneAppearanceState=()=>({session:latest.sceneState,busy:!!appearancePlayer.busy});
  window.__sceneBubbleState=()=>({text:sequence.text,index:sequence.index,sentences:[...sequence.sentences],done:sequence.done,queued:queue.length});
  window.addEventListener('beforeunload',()=>{actionSerial++;cancelPause?.();clearTimeout(sceneContextTimer);appearancePlayer.cancel('closed');setSources([]);for(const line of [current,...queue])finishReply(line);voice.dispose();petCursor.dispose();portrait.dispose();});
  requestAnimationFrame(tick);
  try{await render(latest);}finally{window.setSceneLoading(false);}
})().catch(()=>{window.setSceneLoading(false);document.querySelector('#status').textContent=window.sceneTranslate?.(($) => $['scene-system-the-scene-could-not-be-loaded-close-it-and-try-again'])||'系统提示：情景页面未能加载，请关闭后重试。';});
