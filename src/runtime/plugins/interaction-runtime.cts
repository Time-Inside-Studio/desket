// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {rendererPage}=require('../renderer-page.cjs');
const crypto=require('node:crypto'),path=require('node:path');
const {TouchWaiter}=require('../touch-waiter.cjs');
// The provider owns per-role waits, schedules, bath windows and local playback.
// Model generation and presentation are borrowed; only auto jobs started here
// may be cancelled here. A manual job already running is never adopted.
function createInteractionRuntime({BrowserWindow}){
  const contexts=new Set();let closed=false;
  function create(c,{admitted=()=>true}={}){
    if(closed)throw Error('本地互动服务已停止');
    const touchWaiter=new TouchWaiter(),owner=crypto.randomUUID();
    let stopped=false,disposed=false,started=false,pendingAuto=null,touchPrepareTimer=null,touchMidnightTimer=null,pollTimer=null;
    let bathWindow=null,bathSession=null,autoJob=null;
    const alive=()=>!stopped&&!closed&&!c.quitting&&!c.signal?.aborted&&admitted();
    const evidence=(code,details,status='succeeded')=>c.diagnostics?.event(code,{module:'interaction',category:'business',status,level:status==='rejected'?'warn':'info',scope:c.diagnosticScope,details});
    const unavailableReason=message=>({'请先显示桌宠':'pet-hidden','请先回到桌面':'scene-active','专注模式中':'focus-mode','点击穿透已开启':'click-through','正在拖动':'dragging','正在切换外观':'appearance-changing','正在互动':'interaction-busy','本地互动插件已停用':'plugin-disabled','请先开启角色短语音并调高音量':'voice-disabled','等角色回应完再试':'voice-cooldown'}[message]||(message?.endsWith('正在休息')?'sleeping':'conditions-unavailable'));
    function speak(result,delivery){
      if(!alive())return {status:'deferred'};
      const line={...result,id:result.id||crypto.randomUUID(),interactionOwner:owner};
      if(c.sceneContext===result)c.sceneContext=line;
      return c.speak(line,delivery);
    }
    function cancelWait(){clearTimeout(touchPrepareTimer);touchPrepareTimer=null;touchWaiter.cancel();}
    function cancelAuto(){
      const task=autoJob;autoJob=null;
      if(task&&c.touchGenerator?.current===task.active)c.touchGenerator.cancel();
      return task?.promise;
    }
    function armTouchMidnight(){
      clearTimeout(touchMidnightTimer);touchMidnightTimer=null;
      if(!alive()||c.smoke)return;
      const next=new Date();next.setHours(24,0,0,50);
      touchMidnightTimer=setTimeout(()=>{scheduleTouchLibrary();armTouchMidnight();},Math.max(100,next.getTime()-Date.now()));touchMidnightTimer.unref();
    }
    function scheduleTouchLibrary(){
      if(!alive()||c.dialogueEnabled===false||!c.touchGenerator||c.smoke)return;
      try{c.touchGenerator.rollover();}catch{return;}
      if(c.touchGenerator.current)return;
      clearTimeout(touchPrepareTimer);
      touchPrepareTimer=setTimeout(()=>{
        touchPrepareTimer=null;if(!alive()||c.dialogueEnabled===false||c.suspended||c.touchGenerator.current)return;
        const generator=c.touchGenerator,promise=generator.run(c.touchSetup());
        const task={active:generator.current,promise};autoJob=task;
        Promise.resolve(promise).catch(()=>{if(alive())c.broadcast();}).finally(()=>{if(autoJob===task)autoJob=null;});
      },1500);touchPrepareTimer.unref();
    }
function beginTouch(part,{open=false,generated=null}={}){
  if(!alive()){evidence('interaction.touch.rejected',{part,reason:'plugin-disabled'},'rejected');return {error:'本地互动插件已停用',bodyInteractionBlocked:true};}
  // Download completion does not mean the full reply has finished playing.
  if(c.replyInteraction.blocked(c.chatController)||touchWaiter.pending&&!generated){evidence('interaction.touch.rejected',{part,reason:'reply-pending'},'rejected');return {touchReplyPending:!!c.chatController||!!touchWaiter.pending,bodyInteractionBlocked:true};}
  if(!generated&&c.touchGenerator?.current){
    evidence('interaction.touch.waiting',{part,reason:'generation-pending'},'started');
    const {context}=c.touchSetup(),scene=c.sceneWindow,library=c.touchLibrary;
    part=c.dialogueInteraction.partForPose(part,c.currentPose());
    const excludeIds=library.playable(context).map(row=>row.id);
    touchWaiter.wait(c.touchGenerator.current.promise,{part,open,context,scene,library,excludeIds},{
      valid:r=>alive()&&!c.quitting&&!c.suspended&&!c.replyInteraction.blocked(c.chatController)&&!c.S.sleeping(c.state)&&!c.state.settings.focusMode&&!c.state.settings.clickThrough&&r.library===c.touchLibrary&&r.scene===c.sceneWindow&&r.context.key===c.touchSetup().context.key&&(c.sceneWindow?.isVisible()||c.pet?.isVisible()),
      settled:()=>c.broadcast(),
      failed:()=>c.notify('互动台词未能准备好，请稍后再试。'),
      ready:r=>{
        const current=c.S.partInteract(structuredClone(c.sceneStats()),r.part,Date.now(),c.currentPose());
        if(current.touchOverride||bathSession){beginTouch(r.part,{open:r.open,generated:{skip:true}});return;}
        const line=r.library.pick(r.context,r.part,Math.random,{excludeIds:r.excludeIds});
        if(line)beginTouch(r.part,{open:r.open,generated:line});
        else c.notify(c.touchGenerator.error||'该部位暂无新生成的可用台词，本次不播放本地台词。');
      }
    });
    c.broadcast();return {touchReplyPending:true};
  }
  const now=Date.now();c.lastInteraction=now;const pose=c.currentPose(),stats=c.sceneStats(),local={...c.S.partInteract(stats,part,now,pose),pose};c.state.recentTouch=stats.recentTouch;c.state.dialogueCursor=stats.dialogueCursor;c.state.dialogueRecent=stats.dialogueRecent;
  let result=local;
  if(!local.touchOverride&&!bathSession&&!generated?.skip&&(generated||c.touchLibrary)){
    const {context}=c.touchSetup(),manual=generated?null:c.touchLibrary.pickLocal(context,local.part),line=generated||(manual?null:c.touchLibrary.pick(context,local.part));
    if(manual){result={...local,text:manual.text,source:manual.source,kind:'local',sourceIds:[],provenance:'手动编辑的本地台词'};delete result.id;delete result.canon;}
    else if(line){
      result={...local,text:line.text,source:'touch-api',kind:'generated',sourceIds:line.canon?.sourceIds||[],canon:line.canon,provenance:(line.librarySource==='candidate'?'当日模型候选':'长期本地语库')+' · '+(line.category==='special'?'特别台词（仅一次）':'日常随机台词'),relationship:context.relationship,libraryCategory:line.category,libraryId:line.id};
      delete result.id;delete result.face;delete result.emotion;delete result.expression;
    }
  }
  result={...result,id:crypto.randomUUID(),playbackVersion:1,bodyInteraction:true};
  evidence('interaction.touch.selected',{part:local.part,pose,result:result.kind==='generated'?'generated':result.kind==='local'?'local':'rule'});
  if(open||c.sceneWindow)c.sceneContext=result;
  c.persist();speak(result,c.chatDelivery('desktop',c.sceneWindow));c.broadcast();return result;
}
function startBath(){
  if(!alive())return {error:'本地互动插件已停用'};
  c.cancelDesktopInteraction();c.broadcast();
  if(c.S.sleeping(c.state)){const r={...c.Dialogue.action(c.state,'sleep'),applied:false};speak(r);return r;}
  if(bathWindow&&!bathWindow.isDestroyed()){c.revealPanel(bathWindow);return {ok:true};}
  c.activeAppearance?.()?.invalidate();
  bathSession={id:crypto.randomUUID(),step:0,completed:false,careOwner:c.careOwner,dialogue:c.Daily.bathLine(c.state,0)};
  c.visualEffects.clear();
  const w=new BrowserWindow({title:c.roleTitle?.(($) => $['native-window-character-bath'])||c.characterPack.manifest.name+' · 洗澡',width:820,height:710,minWidth:580,minHeight:530,show:false,autoHideMenuBar:true,backgroundColor:'#f4f4f6',webPreferences:c.prefs()});bathWindow=w;c.secureWindow(w);
  w.on('closed',()=>{if(bathWindow!==w)return;bathWindow=null;bathSession=null;if(alive())c.broadcast();});
  w.loadFile(rendererPage('bath.html')).then(()=>{if(alive()&&bathWindow===w&&!w.isDestroyed())c.revealPanel(w);}).catch(()=>{if(!w.isDestroyed())w.destroy();});c.broadcast();
  speak(bathSession.dialogue);return {ok:true};
}
function advanceBath(id){
  if(!alive()||!bathSession||bathSession.id!==id||bathSession.completed)return {error:'这次洗澡已经结束。'};
  bathSession.step=Math.min(3,bathSession.step+1);let result=c.Daily.bathLine(c.state,bathSession.step);
  if(bathSession.step===3){bathSession.completed=true;const applied=(!('careOwner' in c)||bathSession.careOwner&&bathSession.careOwner===c.careOwner)?c.S.interact(c.state,'bath'):{applied:false,carePaused:true,text:result.text};result={...result,applied:applied.applied};if(!applied.applied)result.text=applied.text;c.refreshHome();c.persist();}
  bathSession.dialogue=c.Canon.annotateLocal(result,{settings:c.state.settings,story:c.state.story,scene:'bath'});c.broadcast();speak(bathSession.dialogue);return {ok:true};
}
function doAction(action){if(!alive()){evidence('interaction.action.rejected',{operation:action,reason:'plugin-disabled'},'rejected');return {error:'本地互动插件已停用'};}if(action==='hug')return hug();if(action==='voice')return shortVoice();if(c.replyInteraction.exclusive()){evidence('interaction.action.rejected',{operation:action,reason:'reply-exclusive'},'rejected');return c.snapshot();}if(action==='bath')return startBath();if(['rest','sitChat','schedule'].includes(action))c.poseHold.clear();if(action==='rest')c.visualEffects.clear();c.lastInteraction=Date.now();const before={...c.state.settings},stats={hungerBefore:c.state.hunger,energyBefore:c.state.energy,cleanlinessBefore:c.state.cleanliness},result=c.S.interact(c.state,action);evidence('interaction.action.selected',{operation:action,applied:result.applied,carePaused:result.carePaused,pose:before.pose,...stats,hungerAfter:c.state.hunger,energyAfter:c.state.energy,cleanlinessAfter:c.state.cleanliness,...(result.carePaused?{reason:'care-disabled'}:result.applied===false?{reason:'not-applied'}:{})});
  if(['rest','schedule'].includes(action))c.activeAppearance?.()?.invalidate();
  if(action==='sitChat'){
    const edits=c.appearanceSnapshot().appearanceEdits;
    c.state.settings=c.dialogueComposition.poseSettings(edits,before,'sitting')||before;
    c.desktopSession?.followPose(c.state.settings.pose,edits);
    c.behavior.phase=c.dialogueComposition.seated(c.state.settings.pose)?'sit':'idle';c.behavior.until=Date.now()+60000;
  }
  c.refreshHome();scheduleTouchLibrary();if(result.outfit){c.state.settings.outfit=result.outfit;
    // Rest and wake replies report the outfit for dialogue context, not a clothing choice.
    if(result.outfit!==before.outfit)c.activeAppearance()?.manual({outfit:result.outfit},c.appearanceSnapshot().appearanceEdits);
  }if(c.sceneContext)c.sceneContext={...c.sceneContext,...result,interactionOwner:owner,scene:c.Dialogue.sceneFor(c.state),outfit:c.state.settings.outfit,helmet:c.state.settings.outfit==='work'&&c.state.settings.helmet};c.persist();c.broadcast();speak(result);return {...result,state:c.snapshot()};}
function hugUnavailable(){return !alive()?'本地互动插件已停用':c.hugUnavailable();}
function hug(){
  if(!alive()){evidence('interaction.action.rejected',{operation:'hug',reason:'plugin-disabled'},'rejected');return {error:'本地互动插件已停用'};}
  const error=hugUnavailable();if(error){evidence('interaction.action.rejected',{operation:'hug',reason:unavailableReason(error)},'rejected');return {error};}
  evidence('interaction.action.selected',{operation:'hug'});
  c.lastInteraction=Date.now();
  speak({text:'过来，抱一会儿。',emotion:'amused',source:'desktop-hug'});
  return {ok:true};
}
let shortVoiceAt=-Infinity;
function shortVoice(){
  if(!alive()){evidence('interaction.action.rejected',{operation:'voice',reason:'plugin-disabled'},'rejected');return {error:'本地互动插件已停用'};}
  if(!c.characterPack.manifest.presentation.voice){evidence('interaction.action.rejected',{operation:'voice',reason:'voice-missing'},'rejected');return {error:'当前角色包没有短语音。'};}
  const error=hugUnavailable()||(!c.state.settings.voiceSound||c.state.settings.voiceVolume===0?'请先开启角色短语音并调高音量':'')||(Date.now()-shortVoiceAt<1200?'等角色回应完再试':'');
  if(error){evidence('interaction.action.rejected',{operation:'voice',reason:unavailableReason(error)},'rejected');return {error};}
  evidence('interaction.action.selected',{operation:'voice'});
  shortVoiceAt=c.lastInteraction=Date.now();
  speak({text:'嗯，怎么了？',emotion:'amused',face:{reaction:'amused',settle:'neutral'},source:'desktop-voice'});
  return {ok:true};
}

    function quiesce(){
      if(disposed)return Promise.resolve();
      stopped=true;cancelWait();clearTimeout(touchMidnightTimer);clearInterval(pollTimer);
      touchMidnightTimer=pollTimer=null;
      pendingAuto||=cancelAuto();c.cancelPlayback(owner);
      if(bathWindow&&!bathWindow.isDestroyed())bathWindow.destroy();
      bathWindow=null;bathSession=null;c.broadcast();
      return Promise.resolve(pendingAuto).catch(()=>{});
    }
    const context=Object.freeze({speakLocal:speak,beginTouch,doAction,hug,shortVoice,startBath,advanceBath,scheduleTouchLibrary,armTouchMidnight,cancelWait,
      get bathWindow(){return bathWindow;},get bathSession(){return bathSession;},touchWaiter,
      view:()=>({owner,stopped,disposed,waiting:!!touchWaiter.pending,timers:[touchPrepareTimer,touchMidnightTimer,pollTimer].filter(Boolean).length,bathing:!!bathSession}),
      start(){if(started||!alive())return;started=true;if(!c.smoke){armTouchMidnight();pollTimer=setInterval(scheduleTouchLibrary,10000);pollTimer.unref();scheduleTouchLibrary();}},
      quiesce,async dispose(){if(disposed)return;await quiesce();disposed=true;contexts.delete(context);}});
    contexts.add(context);
    return context;
  }
  return Object.freeze({create,async close(){closed=true;await Promise.all([...contexts].map(c=>c.dispose()));},view:()=>({closed,contexts:contexts.size})});
}
module.exports={createInteractionRuntime};
