// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* Layer anchors are normalized during extraction; keep all expression layers together. */
(async()=>{
  const api=window.desket,canvas=document.querySelector('#pet'),ctx=canvas.getContext('2d');
  const maskCanvas=document.createElement('canvas');maskCanvas.width=100;maskCanvas.height=150;
  const maskContext=maskCanvas.getContext('2d',{willReadFrequently:true});let alphaMask=null,anchorKey='',drawnAnchors={},drawnSelection=null,anchorSentAt=0;
  const notice=document.querySelector('#system-status');
  const manifest=await window.desket.characterResource('appearance').then(manifest=>{
    window.DesketComposition.configureManifest(manifest);
    window.DesketInteraction?.configure(manifest.characterRules?.interactions);
    return manifest;
  });
  const images=new Map();let state,parts={},motion={walking:false,direction:1,speed:0,pose:null,dragging:false},animation=null,until=0,noticeTimer,down=false,lastFrame=0,lastHit=0,loadId=0;
  const text=(selector,fallback,values)=>window.desketI18n?.t(selector,values)||fallback;
  function controls(){if(!state)return;document.querySelector('#rest').textContent=state.sleeping?text((($) => $['core-toolbar-wake']),'叫醒'):text((($) => $['core-toolbar-rest']),'休息');for(const id of ['feed','rest']){const button=document.querySelector('#'+id),disabled=state.interactionEnabled===false;button.disabled=disabled;button.title=disabled?text((($) => $['core-toolbar-interaction-disabled']),'本地互动插件已停用，请在插件中启用。'):id==='feed'?text((($) => $['core-toolbar-feed']),'喂食'):text((($) => $['core-toolbar-rest-title']),'休息或叫醒');}}
  function identity(){if(!state?.characterPack)return;const i=window.desketI18n,pack=state.characterPack,name=pack.presentation?.localized?.[i?.language]?.name||pack.name;canvas.setAttribute('aria-label',i?.t(($) => $['core-panel-identity-pet'],{name})||name+'，点击互动，拖动移动，滚轮缩放');controls();}
  window.desketI18n?.on('languageChanged',identity);
  let drawnBox=null,drawnMirrored=false,active=true,hoverTimer,toolbarShown=false,transition=null,dropAt=-Infinity,turnAt=-Infinity,oldDirection=1,pointerId=null,motionDirty=false;
  let clickBlockedAtDown=false,shakeId=null,paintedEmergeToken=null,silentToken=null,silentLast=null,silentElapsed=0,silentSent=false;
  const desktopFX=window.DesketDesktopInteraction;
  let desktopEvent=null,desktopFrameKey='',desktopTransform={x:0,y:0,scale:1},desktopPivot={x:0,y:0};
  function cancelDesktop(){if(!desktopEvent&&desktopFrameKey==='cancelled')return;desktopEvent=null;desktopTransform={x:0,y:0,scale:1};desktopFrameKey='cancelled';api.desktopCancel?.({id:facePlayer.lineId,version:facePlayer.external?.version||1});}
  api.onDesktopInteraction?.(event=>{desktopEvent=event;motionDirty=true;draw(performance.now());});
  const petCursor=new window.DesketPetCursor(canvas,opaque);
  window.addEventListener('beforeunload',()=>petCursor.dispose());
  let edgeFrom={x:0,y:0},edgeTo={x:0,y:0},edgeAt=-Infinity,edgeDuration={x:180,y:180},shapeBox={left:0,right:100,top:0,bottom:150};
  function edgeSample(now){const sample=axis=>{const t=Math.min(1,Math.max(0,(now-edgeAt)/edgeDuration[axis])),ease=1-Math.pow(1-t,3);return edgeFrom[axis]+(edgeTo[axis]-edgeFrom[axis])*ease;};return {...edgeTo,x:sample('x'),y:sample('y')};}
  function updateEdge(target){
    const next={...target,horizontal:target.horizontal||edgeTo.horizontal||null,vertical:target.vertical||edgeTo.vertical||null};
    if(next.x===edgeTo.x&&next.y===edgeTo.y&&next.horizontal===edgeTo.horizontal&&next.vertical===edgeTo.vertical)return;
    const now=performance.now();edgeFrom=edgeSample(now);
    edgeDuration={x:!next.x&&edgeTo.horizontal?220:180,y:!next.y&&edgeTo.vertical==='top'?220:180};
    edgeTo=next;edgeAt=now;
  }
  const clicks=new window.DesketGesture.Clicks(part=>{if(!state?.bodyInteractionBlocked)api.touch(part);},part=>{if(!state?.bodyInteractionBlocked)api.part(part);});
  const facePlayer=new window.DesketExpression.Player({policy:manifest.characterRules?.appearance?.expressionPolicy});
  const rig=new window.DesketComposition.Rig(manifest,file=>image(file.startsWith('desket-asset:')?file:window.desket.characterAsset(file)),message=>showSpeech({text:text((($) => $['core-toolbar-system-hint']),'系统提示：'+message,{text:message}),system:true}));
  const visualTransitionKey=(value,bundle)=>JSON.stringify([
    value?.settings?.mode,bundle?.pose,bundle?.settings?.outfit,
    bundle?.settings?.headwear,bundle?.settings?.waist,!!bundle?.settings?.shoes,
    !!value?.sleeping,bundle?.settings?.expression,bundle?.settings?.expressionEyes,
    bundle?.settings?.expressionMouth,!!bundle?.settings?.expressionBlush,
  ]);
  let appearanceLine=null,appearancePreview=null;
  const appearancePlayer=new DesketAppearancePlayback.Client({surface:'desktop',getState:()=>state,isActive:()=>active&&!document.hidden,
    load:event=>DesketAppearancePlayback.prepare(event,state,manifest,file=>image(file.startsWith('desket-asset:')?file:window.desket.characterAsset(file))),
    commit:api.appearanceCommit,status:api.appearanceStatus,discard:api.appearanceDiscard,preview:step=>{appearancePreview=step;transition=null;draw(performance.now());return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));},onError:()=>{api.notice(text((($) => $['core-toolbar-outfit-failed']),'换装未完成，已保留当前外观。'));}});
  appearancePlayer.onRunning=DesketAppearancePlayback.controls(appearancePlayer,document);
  api.onAppearanceCancel?.(()=>appearancePlayer.cancel('task-ended'));
  window.__appearancePlayer=appearancePlayer;
  api.onAppearanceTask?.(async task=>{
    let ok=false;try{if(task.mode==='preload')ok=await appearancePlayer.preload(task.events);else if(task.mode==='advance'){await appearancePlayer.advance(task.line,task.offset);ok=DesketAppearancePlayback.events(task.line).filter(e=>e.offset<=task.offset).every(e=>appearancePlayer.done.has(e.id));}}catch{}
    api.appearanceTaskResult({token:task.token,ok});
  });
  function image(src){if(!images.has(src)){const pending=new Promise((resolve,reject)=>{const img=new Image();if(src.startsWith('desket-asset:'))img.crossOrigin='anonymous';img.onload=()=>resolve(img);img.onerror=()=>reject(new Error(text((($) => $['core-toolbar-image-failed']),'图片加载失败')));img.src=src;});images.set(src,pending);pending.catch(()=>{if(images.get(src)===pending)images.delete(src);});while(images.size>64)images.delete(images.keys().next().value);}return images.get(src);}
  const authoredPlayer=window.DesketAuthoredAction?new window.DesketAuthoredAction.Player(manifest.authoredActions,file=>image(api.characterAsset(file))):null;
  async function load(){
    window.__petReady=false;
    const id=++loadId;
    const pose=state.sleeping?'sitting':motion.pose||state.settings.pose;
    const result={};
    try{
      const pending=rig.update(state,pose);
      if(!rig.bundle){parts={};transition=null;drawnBox=null;ctx.clearRect(0,0,canvas.width,canvas.height);alphaMask=null;}
      await pending;if(id!==loadId)return;
      if(!rig.bundle)throw rig.error||new Error(text((($) => $['core-toolbar-body-missing']),'没有可用身体素材'));
      result.bundle=rig.bundle;result.info=rig.bundle.info;result.pose=rig.bundle.pose;result.transitionKey=visualTransitionKey(state,rig.bundle);
      if(state.settings.mode==='custom'&&state.customPack){
        const tag=motion.dragging&&!motion.edgePose?'drag':state.sleeping?'sleep':motion.walking?'walk':window.DesketComposition.seated(pose)?'sit':'idle';
        const actual=state.customPack.states[tag]?tag:'idle';
        const frames=state.customPack.states[actual];result.customFps=state.customPack.stateFps?.[actual]||state.customPack.fps||8;
        try{result.custom=await Promise.all(frames.map(image));result.pose=window.DesketComposition.front(pose);}catch{if(motion.dragging&&motion.edgePose){hit(true);throw new Error(text((($) => $['core-toolbar-motion-unavailable']),'目标动作帧无法读取，保持原姿态'));}result.custom=null;const message=text((($) => $['core-toolbar-motion-fallback']),'动作帧无法读取，已回退到原作立绘。');showSpeech({text:text((($) => $['core-toolbar-system-hint']),'系统提示：'+message,{text:message}),system:true});}
      }
      if(id!==loadId)return;
      if(parts.info&&parts.transitionKey!==result.transitionKey)transition={parts,start:performance.now()};parts=result;draw(performance.now());hit(!!motion.dragging&&motion.poseRevision>0);window.__petReady=true;api.renderReady?.();
    }catch{window.__petReady=false;const message=text((($) => $['core-toolbar-asset-failed']),'素材加载失败，请检查素材或切回原作立绘。');showSpeech({text:text((($) => $['core-toolbar-system-hint']),'系统提示：'+message,{text:message}),system:true});}
  }
  function draw(now,stable=false){
    if(!state||!parts.info)return;
    const shown=appearancePreview?.rig?.bundle,displayParts=shown?{bundle:shown,info:shown.info,pose:shown.pose}:parts;
    canvas.dataset.renderMode=parts.custom?'custom':'layered';canvas.dataset.pose=parts.pose;canvas.dataset.outfit=displayParts.bundle.settings.outfit;canvas.dataset.transition=appearancePreview?.cover?'covered':shown?'clothing':'stable';
    const rect=canvas.getBoundingClientRect(),stage=document.querySelector('#character').getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);
    if(motion.peek)motion.peek=window.PetEdgePeek.fitView(motion.peek,rect.width);
    if(!stable)window.__edgePeek=motion.peek||null;
    // Native moves at fractional display scaling can round the window by one DIP.
    // Keep the source drawing at the frame used by the peek pivot and hit geometry.
    const frame=motion.peek?.frame;
    const width=Math.round((stage.width+(frame?frame.width-rect.width:0))*dpr),height=Math.round((stage.height+(frame?frame.height-rect.height:0))*dpr),surfaceWidth=Math.round(rect.width*dpr),surfaceHeight=Math.round(rect.height*dpr);
    if(canvas.width!==surfaceWidth||canvas.height!==surfaceHeight){canvas.width=surfaceWidth;canvas.height=surfaceHeight;lastHit=0;}
    ctx.clearRect(0,0,surfaceWidth,surfaceHeight);if(!stable&&motion.peek?.hidden)return;if(appearancePreview?.cover){ctx.fillStyle='#253346';ctx.fillRect(0,0,surfaceWidth,surfaceHeight);return;}ctx.save();
    if(!stable&&motion.peek){const t=motion.peek;ctx.beginPath();ctx.rect((t.clip.x-rect.x)*dpr,(t.clip.y-rect.y)*dpr,t.clip.width*dpr,t.clip.height*dpr);ctx.clip();ctx.translate((t.tx-rect.x)*dpr,(t.ty-rect.y)*dpr);ctx.rotate(t.angle);if(t.flipX)ctx.scale(-1,1);ctx.translate(-(t.px-rect.x)*dpr,-(t.py-rect.y)*dpr);window.__edgePeek=t;}
    else if(!stable&&desktopFX){
      const box={x:rect.x+shapeBox.left/100*rect.width,y:rect.y+shapeBox.top/150*rect.height,width:(shapeBox.right-shapeBox.left)/100*rect.width,height:(shapeBox.bottom-shapeBox.top)/150*rect.height};
      const v=motion.viewport||{left:0,right:innerWidth,top:0,bottom:innerHeight};
      desktopPivot={x:box.x+box.width/2,y:box.y+box.height};
      desktopTransform=desktopEvent?desktopFX.fit(desktopFX.sample(desktopEvent,Date.now()),box,{left:Math.max(rect.x,v.left),right:Math.min(rect.x+rect.width,v.right),top:Math.max(rect.y,v.top),bottom:Math.min(rect.y+rect.height,v.bottom)}):{x:0,y:0,scale:1};
      const px=(desktopPivot.x-rect.x)*dpr,py=(desktopPivot.y-rect.y)*dpr;
      ctx.translate(px+desktopTransform.x*dpr,py+desktopTransform.y*dpr);ctx.scale(desktopTransform.scale,desktopTransform.scale);ctx.translate(-px,-py);
      window.__desktopInteraction={event:desktopEvent,transform:{...desktopTransform},pivot:{...desktopPivot},box,viewport:v,canvas:{x:rect.x,y:rect.y,width:rect.width,height:rect.height},stage:{x:stage.x,y:stage.y,width:stage.width,height:stage.height},time:Date.now()};
    }
    ctx.translate((stage.x-rect.x)*dpr,(stage.y-rect.y)*dpr);
    const moving=motion.walking&&!down&&!state.sleeping;
    const weight=Math.min(1,(motion.speed||0)/28);
    const bob=stable||motion.peek||motion.edgePose?0:motion.dragging?-4*dpr:moving?Math.sin(now/160)*1.3*dpr*weight:now-dropAt<320?Math.sin((now-dropAt)/320*Math.PI)*2*dpr:motion.worldAction==='bounce'?Math.abs(Math.sin(Date.now()/180))*-5*dpr:animation==='bounce'&&now<until?Math.abs(Math.sin(now/150))*-5*dpr:0;
    const breathe=stable||motion.peek?1:window.DesketExpression.breathingScale(now,state.sleeping);
    if(!stable){const edge=edgeSample(now),ax=((edge.horizontal==='right'?shapeBox.right:shapeBox.left)/100*rect.width-stage.x+rect.x)*dpr,ay=((edge.vertical==='bottom'?shapeBox.bottom:shapeBox.top)/150*rect.height-stage.y+rect.y)*dpr;ctx.translate(ax,ay);ctx.scale(1-edge.x,1-edge.y);ctx.translate(-ax,-ay);window.__edgeFeedback=edge;}
    ctx.translate(width/2,height+bob);const turnProgress=Math.min(1,(now-turnAt)/180);drawnMirrored=(turnProgress<.5?oldDirection:motion.direction)<0;if(drawnMirrored)ctx.scale(-1,1);ctx.scale(1,breathe);if(turnProgress<1)ctx.globalAlpha=.85+.15*Math.abs(turnProgress*2-1);
    const paint=(layers,opacity)=>{
      let face=window.DesketExpression.selected(facePlayer.sample(now,state.sleeping,state.careEnabled===false?100:state.energy),state.settings);const reaction=state.worldSilent,p=window.DesketExpression.profiles[reaction?.emotion];if(!stable&&reaction&&p&&!transition&&!appearancePreview&&!layers.bundle.edit)face={...face,emotion:reaction.emotion,eyes:'eyes-'+p.eyes,mouth:'mouth-'+p.mouth,blush:!!p.blush,blushVariant:p.blushVariant,dialogueActive:true};
      const settings=layers.bundle.settings,substate=state.settings.outfitSubstates?.[settings.outfit]?.[layers.pose]||'original';
      const authored=authoredPlayer?.frame({enabled:state.settings.mode==='original'&&!layers.custom&&!layers.bundle.edit&&substate==='original'&&!appearancePreview&&!transition&&!reaction&&!face.dialogueActive&&!settings.expressionEyes&&!settings.expressionMouth&&!settings.expressionBlush&&(!settings.headwear||settings.headwear==='none')&&(!settings.waist||settings.waist==='none')&&(state.visualEffects?.activityUntil||0)<=Date.now()&&(state.visualEffects?.faceUntil||0)<=Date.now(),pose:layers.pose,outfit:settings.outfit,expression:face.emotion,dragging:motion.dragging,edgePose:motion.edgePose,sleeping:state.sleeping,walking:motion.walking,seated:window.DesketComposition.seated(layers.pose)},now);
      const source=layers.custom?layers.custom[Math.floor(now/1000*(layers.customFps||8))%layers.custom.length]:authored?.image||layers.info;
      if(!source)return;ctx.save();ctx.globalAlpha*=opacity;
      const ratio=Math.min(width/source.width,height/source.height),w=source.width*ratio,h=source.height*ratio;
      drawnBox={x:stage.x+(width-w)/2/dpr,y:stage.y+(height+bob-h*breathe)/dpr,width:w/dpr,height:h*breathe/dpr};
      if(!stable&&desktopFX){const t=desktopTransform;drawnBox={x:desktopPivot.x+(drawnBox.x-desktopPivot.x)*t.scale+t.x,y:desktopPivot.y+(drawnBox.y-desktopPivot.y)*t.scale+t.y,width:drawnBox.width*t.scale,height:drawnBox.height*t.scale};}
      if(!stable){drawnSelection={pose:layers.pose,outfit:layers.bundle.settings.outfit,substate:layers.bundle.settings.outfitSubstates?.[layers.bundle.settings.outfit]?.[layers.pose]||'original'};const a=window.DesketAnchors.resolve(manifest,drawnSelection),m=ctx.getTransform();drawnAnchors=Object.fromEntries(Object.entries(a).map(([k,p])=>{const v=new DOMPoint(-w/2+p.x*w,-h+p.y*h).matrixTransform(m);return [k,{x:Math.round((rect.x+v.x/dpr)*2)/2,y:Math.round((rect.y+v.y/dpr)*2)/2}];}));window.__authorAnchors=drawnAnchors;}
      window.__faceState=face;canvas.dataset.emotion=face.emotion;canvas.dataset.candidateEmotion=face.candidateEmotion;canvas.dataset.paceReason=face.paceReason;canvas.dataset.authoredAction=authored?.action||'';canvas.dataset.authoredFrame=authored?String(authored.index):'';
      if(layers.custom||authored)ctx.drawImage(source,-w/2,-h,w,h);
      else{rig.draw(ctx,-w/2,-h,w,h,face,null,layers.bundle,state.visualEffects);
       if(!stable&&reaction){if(silentToken!==reaction.token){silentToken=reaction.token;silentLast=null;silentElapsed=0;silentSent=false;}const ids=p?window.DesketComposition.faceIds(layers.bundle,face):[],painted=!!p&&!transition&&!appearancePreview&&!layers.bundle.edit&&active&&!document.hidden&&!down&&!motion.dragging&&window.__petReady&&ids.length>0&&ids.every(id=>layers.bundle.images[id]&&layers.bundle.face.includes(id));if(painted){if(silentLast!==null)silentElapsed+=Math.min(100,Math.max(0,now-silentLast));silentLast=now;if(!silentSent&&silentElapsed>=reaction.holdMs){silentSent=true;api.silentReactionReceipt(reaction.token);}}else silentLast=null;}}
      ctx.restore();
    };
    if(transition&&!stable){const t=Math.min(1,(now-transition.start)/240);paint(transition.parts,1-t);paint(parts,t);if(t>=1)transition=null;}else paint(displayParts,1);
    ctx.restore();
    const face=window.DesketExpression.selected(facePlayer.sample(now,state.sleeping,state.careEnabled===false?100:state.energy),state.settings);
    if(!stable&&active&&!document.hidden&&!down&&!motion.dragging&&window.__petReady&&face.dialogueActive&&desktopFrameKey!=='cancelled'){
      const key=facePlayer.lineId+':'+facePlayer.external?.version+':'+face.emotion;
      if(key!==desktopFrameKey){desktopFrameKey=key;api.desktopFrame?.({id:facePlayer.lineId,version:facePlayer.external?.version||1,emotion:face.emotion});}
    }
    layoutUI();
  }
  function layoutUI(){
    const v=motion.viewport||{left:0,right:innerWidth,top:0,bottom:innerHeight},safeWidth=Math.max(100,v.right-v.left-12),center=(v.left+v.right)/2;
    const style=(element,key,value)=>{if(element.style[key]!==value)element.style[key]=value;};
    style(notice,'left',Math.round(center)+'px');style(notice,'width',Math.round(Math.min(320,safeWidth))+'px');
    const bar=document.querySelector('#toolbar');style(bar,'left',Math.round(center)+'px');style(bar,'maxWidth',Math.round(safeWidth)+'px');style(bar,'bottom',Math.round(Math.max(8,innerHeight-v.bottom+6))+'px');
    const key=JSON.stringify([parts.pose,rig.key,!!parts.custom,innerWidth,innerHeight,v,drawnAnchors,drawnSelection,!!transition,!!appearancePreview]);
    if(drawnBox&&key!==anchorKey&&(performance.now()-anchorSentAt>80||!anchorKey)){anchorSentAt=performance.now();anchorKey=key;const top=drawnBox.y+(parts.custom?0:parts.info.contentTop||0)*drawnBox.height;api.anchors({selection:drawnSelection,settled:!transition&&!appearancePreview,points:drawnAnchors,head:{x:drawnBox.x+drawnBox.width*.32,y:top,width:drawnBox.width*.36,height:(drawnBox.y+drawnBox.height-top)*.22},toolbar:rectOf(bar),frame:{width:innerWidth,height:innerHeight}});}
  }
  function rectOf(el){const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}
  function hit(force=false){
    if(!parts.bundle||!canvas.width||!canvas.height||!force&&(down||motion.dragging))return;
    draw(performance.now(),true);
    maskContext.clearRect(0,0,100,150);maskContext.drawImage(canvas,0,0,100,150);const rgba=maskContext.getImageData(0,0,100,150).data;
    const mask=new Uint8Array(15000);for(let i=0;i<mask.length;i++)mask[i]=rgba[i*4+3];
    alphaMask=mask;
    petCursor.refresh();
    let left=100,right=0,top=150,bottom=0;for(let y=0;y<150;y++)for(let x=0;x<100;x++)if(mask[y*100+x]>20){left=Math.min(left,x);right=Math.max(right,x+1);top=Math.min(top,y);bottom=Math.max(bottom,y+1);}if(right>left)shapeBox={left,right,top,bottom};
    const regions=[];const controls=document.querySelector('#clothing-transition-controls');if(controls&&!controls.hidden)regions.push(rectOf(controls));if(!notice.hidden)regions.push(rectOf(notice));
    api.hit({width:100,height:150,canvas:rectOf(canvas),frame:{width:innerWidth,height:innerHeight},mask,regions,pose:parts.pose,outfit:parts.bundle.settings.outfit,poseRevision:motion.poseRevision});lastHit=performance.now();draw(performance.now());
  }
  function loop(now){const animatedDrag=motion.dragging&&state?.settings.mode==='original'&&!parts.bundle?.edit&&authoredPlayer?.rows.some(r=>r.pose===parts.pose&&r.outfit===parts.bundle?.settings.outfit);if((motionDirty||!motion.dragging||animatedDrag||transition||edgeTo.x||edgeTo.y||now-edgeAt<Math.max(edgeDuration.x,edgeDuration.y))&&now-lastFrame>(state?.settings.focusMode?32:14)){motionDirty=false;draw(now);lastFrame=now;if(!down&&now-lastHit>250)hit();}if(active)requestAnimationFrame(loop);else setTimeout(()=>requestAnimationFrame(loop),500);}
  function showNotice(result){notice.textContent=result.text;notice.hidden=!!state?.settings.focusMode;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{notice.hidden=true;hit();},8500);hit();}
  function showSpeech(result){
    if(result.system){api.notice(result.text);showNotice(result);return;}
    if(result.source==='pose-repeat-easter-egg'&&result.id!==shakeId){
      shakeId=result.id;
      canvas.animate?.([
        {transform:'translateX(0)'},{transform:'translateX(-5px) rotate(-.6deg)'},
        {transform:'translateX(5px) rotate(.6deg)'},{transform:'translateX(-4px)'},
        {transform:'translateX(3px)'},{transform:'translateX(0)'}
      ],{duration:280,easing:'ease-out'});
    }
    desktopEvent=null;desktopFrameKey='';appearanceLine=result;appearancePlayer.receive(result);facePlayer.prepare(result);animation=result.animation;until=performance.now()+6000;
  }
  api.onPresentation?.(update=>facePlayer.patch(update.id,update.segments,update.revision+1,performance.now()));
  api.onNotice(showNotice);api.onSpeechPage(page=>facePlayer.page(page,performance.now()));
  function toolbar(show,force=false){clearTimeout(hoverTimer);const quiet=state?.settings.focusMode||state?.settings.clickThrough||state?.interactionLocked;const next=!quiet&&(show||state?.settings.toolbarAutoHide===false);if(force||next!==toolbarShown){toolbarShown=next;api.toolbar(next);}document.querySelector('#toolbar').inert=true;}
  // The separate toolbar can hide independently; reentry must reconcile its state.
  api.onHover(show=>{clearTimeout(hoverTimer);if(show)toolbar(true,true);else hoverTimer=setTimeout(()=>toolbar(false),700);});
  api.onActivity(next=>{active=next.active;if(!active){appearancePlayer.cancel('hidden');petCursor.reset();cancelDesktop();}if(next.quiet){notice.hidden=true;toolbar(false);}});
  api.onRepaint?.(()=>{if(!active||document.hidden)return;lastFrame=0;lastHit=0;motionDirty=true;draw(performance.now());hit();});
  api.onAppearanceFlush?.(async token=>{try{if(appearancePlayer.busy)await appearancePlayer.busy;if(appearanceLine)await appearancePlayer.advance(appearanceLine,Number.MAX_SAFE_INTEGER);}finally{api.appearanceFlushed(token);}});
  api.onSpeech(showSpeech);api.onUpdate(next=>{if(state&&['expression','expressionEyes','expressionMouth','expressionBlush'].some(k=>state.settings[k]!==next.settings[k]))facePlayer.stop();if(next.bodyInteractionBlocked)clicks.cancel();if(state&&((next.chatClearRevision!==state.chatClearRevision&&facePlayer.dialogue)||state.lastSpeech&&!next.lastSpeech))facePlayer.stop();const toolbarPolicyChanged=!state||['focusMode','clickThrough','toolbarAutoHide'].some(k=>next.settings[k]!==state.settings[k]);const changed=!state||next.sleeping!==state.sleeping||['pose','outfit','headwear','waist','shoes','adultMode','helmet','mode','behaviorMode','expression','expressionEyes','expressionMouth','expressionBlush'].some(k=>next.settings[k]!==state.settings[k])||JSON.stringify(next.settings.outfitSubstates)!==JSON.stringify(state.settings.outfitSubstates)||next.customPack?.id!==state.customPack?.id||next.appearanceEdits?.revision!==state.appearanceEdits?.revision;if(state&&(changed||next.settings.focusMode||next.settings.clickThrough||!next.lastSpeech&&state.lastSpeech))cancelDesktop();state=next;petCursor.setScale(state.settings.cursorScale);const ready=appearancePlayer.take(next);appearancePlayer.update(next);if(ready){rig.serial++;rig.bundle=ready.rig.bundle;rig.key=ready.rig.key;rig.pending=Promise.resolve();ready.rig.dispose();motion.pose=next.settings.pose;}document.body.classList.toggle('locked',state.settings.lockPosition);identity();if(state.settings.focusMode)notice.hidden=true;if(toolbarPolicyChanged)toolbar(toolbarShown);if(changed){transition=null;load();}});
  // Drag IPC can arrive faster than the display refresh; paint its latest state on RAF.
  api.onMotion(next=>{if(!state)return;document.querySelector('#head-seat-hint').hidden=!next.seatPreview?.ready;if(next.dragging||next.pose!==motion.pose)cancelDesktop();const changed=motion.pose!==next.pose||state.settings.mode==='custom'&&(motion.walking!==next.walking||motion.dragging!==next.dragging);updateEdge(next.edge||{x:0,y:0});if(next.direction!==motion.direction){oldDirection=motion.direction;turnAt=performance.now();}if(!motion.dragging&&next.dragging)clicks.cancel();const ended=motion.dragging&&!next.dragging;if(ended){dropAt=performance.now();down=false;if(pointerId!==null&&canvas.hasPointerCapture(pointerId))canvas.releasePointerCapture(pointerId);pointerId=null;}if(next.dragging!==motion.dragging)petCursor.setDragging(!!next.dragging);motion=next;motionDirty=true;document.body.classList.toggle('edge-emerge-hidden',!!motion.peek?.hidden);if(motion.peek?.hideToken&&paintedEmergeToken!==motion.peek.hideToken){const token=motion.peek.hideToken;paintedEmergeToken=token;petCursor.reset();draw(performance.now());requestAnimationFrame(()=>requestAnimationFrame(()=>{if(motion.peek?.hidden&&motion.peek.hideToken===token)api.renderReady?.({edgeEmerge:token});}));}document.body.classList.toggle('dragging',!!motion.dragging);if(changed)load();else if(ended)hit();});
  document.querySelector('#feed').onclick=()=>api.action('feed');document.querySelector('#rest').onclick=()=>api.action('rest');
  document.querySelector('#chat').onclick=()=>api.openMini();document.querySelector('#hide').onclick=()=>api.hide();document.querySelector('#menu').onclick=()=>api.menu();
  function opaque(e){
    if(motion.peek?.hidden)return false;
    const r=canvas.getBoundingClientRect(),t=motion.peek;
    const sample=(x,y)=>{if(t){if(x<t.clip.x||y<t.clip.y||x>=t.clip.x+t.clip.width||y>=t.clip.y+t.clip.height||x<0||y<0||x>=innerWidth||y>=innerHeight)return false;({x,y}=window.PetEdgePeek.inverse(t,x,y));}else if(desktopFX)({x,y}=desktopFX.inverse(x,y,desktopTransform,desktopPivot));const mx=Math.floor((x-r.x)/r.width*100),my=Math.floor((y-r.y)/r.height*150);return !!alphaMask&&mx>=0&&my>=0&&mx<100&&my<150&&alphaMask[my*100+mx]>20;};
    return sample(e.clientX,e.clientY)||!!t&&[4,8].some(radius=>Array.from({length:12},(_,i)=>i*Math.PI/6).some(a=>sample(e.clientX+radius*Math.cos(a),e.clientY+radius*Math.sin(a))));
  }
  // The first Tab can be handled by Chromium before the document has focus.
  document.body.classList.add('keyboard-navigation');
  document.addEventListener('keydown',e=>{if(e.key==='Tab')document.body.classList.add('keyboard-navigation');},true);
  document.addEventListener('pointerdown',()=>document.body.classList.remove('keyboard-navigation'),true);
  canvas.onpointerdown=e=>{if(state?.interactionLocked||e.button!==0||!opaque(e))return;clickBlockedAtDown=!!state?.bodyInteractionBlocked||!!motion.peek;cancelDesktop();down=true;pointerId=e.pointerId;canvas.setPointerCapture(e.pointerId);api.dragStart({pose:parts.pose,client:{x:e.clientX,y:e.clientY}});};
  async function stop(e){if(!down)return;const wasMirrored=drawnMirrored;down=false;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);const result=await api.dragEnd({cancel:e.type==='pointercancel'});if(result.pending){clicks.cancel();return;}if(!clickBlockedAtDown&&!state?.bodyInteractionBlocked&&e.type==='pointerup'&&!result.moved&&result.distance<window.DesketGesture.DRAG_THRESHOLD&&drawnBox&&opaque(e)){const part=window.DesketInteraction.partAt(e.clientX,e.clientY,drawnBox,parts.custom?0:parts.info.contentTop||0,wasMirrored,parts.pose);if(part)clicks.click(part);}else clicks.cancel();if(result.moved){dropAt=performance.now();motion.dragging=false;document.body.classList.remove('dragging');if(state.settings.mode==='custom')load();}hit();}
  canvas.onpointerup=stop;canvas.onpointercancel=stop;canvas.onlostpointercapture=e=>{if(down&&!canvas.hasPointerCapture(e.pointerId))stop({...e,pointerId:e.pointerId,type:'pointercancel'});};
  canvas.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!state?.bodyInteractionBlocked)api.touch('crown');}};
  let wheelAt=0;canvas.addEventListener('wheel',e=>{e.preventDefault();if(state.settings.lockSize||state.settings.focusMode)return;if(performance.now()-wheelAt<65)return;wheelAt=performance.now();api.settings({height:state.settings.height+(e.deltaY<0?15:-15)});},{passive:false});
  canvas.onfocus=()=>toolbar(true);document.querySelector('#toolbar').onpointerenter=()=>toolbar(true);
  document.addEventListener('contextmenu',e=>{e.preventDefault();api.menu();});window.addEventListener('resize',()=>{cancelDesktop();draw(performance.now());hit();});
  state=await api.get();petCursor.setScale(state.settings.cursorScale);appearancePlayer.update(state);identity();await load();toolbar(false);requestAnimationFrame(loop);
  if(state.systemNotice)showNotice({text:state.systemNotice});
})().catch(()=>{document.querySelector('#system-status').hidden=false;document.querySelector('#system-status').textContent=window.desketI18n?.t(($) => $['core-toolbar-start-failed'])||'启动失败，请检查素材文件。';});
