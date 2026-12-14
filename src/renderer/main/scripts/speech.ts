// @ts-nocheck — Legacy browser script or shared CommonJS module.
(async()=>{
  const api=window.desket,$=s=>document.querySelector(s),line=$('#line');
  let state=await api.get(),message=null,clock=null,active=false,hover=false,last=0,linger=0,completed=false,closing=false,signature='',generation=0,starts=0,follow=true,ended=false,gateFailed=false;
  const voice=new DesketVoice.Player();voice.configure(state.settings);await voice.load();window.__voice=voice;
  window.addEventListener('beforeunload',()=>voice.dispose());
  await document.fonts.ready;
  let gating=false,gated=new Set(),gateVersion=0,sentProgress=null;
  let desktopEvent=null,desktopApplied=false;
  function desktopEffect(){
    const now=Date.now();
    if(desktopEvent&&(now>=desktopEvent.start+desktopEvent.duration||message?.id!==desktopEvent.id))desktopEvent=null;
    if(!desktopEvent&&!desktopApplied)return;
    const value=desktopEvent&&active&&!document.hidden&&message?.id===desktopEvent.id?window.DesketDesktopInteraction?.shake(desktopEvent,now):null;
    $('#card').style.transform=value?`translate(${value.x}px,${value.y}px)`:'';
    window.__desktopInteraction={event:desktopEvent,shake:value,time:now};
    desktopApplied=!!value;
  }
  api.onDesktopInteraction?.(event=>{desktopEvent=event;desktopEffect();if(active&&!document.hidden&&!hover)voice.hug(event);});
  const locked=()=>message?.source==='pose-repeat-easter-egg'&&!ended;
  function phase(value,holdVisible=false){if(message&&clock){
    // Keep animation time moving during holds without sending duplicate IPC every frame.
    if(value==='play'&&sentProgress?.id===message.id&&sentProgress.offset===clock.offset&&sentProgress.speaking===clock.speaking&&clock.elapsed-sentProgress.elapsed<80)return;
    if(value==='play'&&clock.seq===0)starts++;
    const packet=clock.packet(value);if(holdVisible){packet.offset=sentProgress?.id===message.id?sentProgress.offset:0;packet.elapsed=sentProgress?.id===message.id?sentProgress.elapsed:0;packet.speaking=false;}sentProgress=packet;api.speechPage(packet);voice.progress(packet);
  }}
  function render(){const text=clock?.displayText||'';if($('#text').textContent!==text){$('#text').textContent=text;if(follow)line.scrollTop=line.scrollHeight;}}
  function present(value){
    const events=message?.appearanceEvents||message?.appearanceEvent?.events||(message?.appearanceEvent?[message.appearanceEvent]:[]);
    const due=events.filter(e=>(e.offset<clock.offset||e.offset===clock.offset&&(!clock.hasNext||!clock.textComplete||clock.current.baseOffset===e.offset))&&!gated.has(e.id));
    if(api.speechGate&&due.length){
      if(gating)return;voice.stop();phase('pause',true);const owner=clock,id=message.id,version=++gateVersion;gating=true;
      Promise.resolve().then(()=>api.speechGate({id,offset:owner.offset})).catch(()=>false).then(ok=>{
        if(clock!==owner||message?.id!==id||closing||version!==gateVersion)return;
        if(!ok){closing=true;gateFailed=true;clock.ended=true;phase('close');$('#text').textContent=window.desketI18n?.t(($) => $['core-speech-preparation-failed'])||'这次没能完成，先保持原样。';return;}
        for(const event of due)gated.add(event.id);if(active&&!document.hidden&&!hover){render();phase(value);}
      }).finally(()=>{if(version===gateVersion){gating=false;last=0;}});return;
    }
    render();phase(value);
    if(['important-event','proactive'].includes(message?.source)&&!message.reminderAcknowledged&&active&&!document.hidden&&clock.offset>0){message.reminderAcknowledged=true;api.reminderShown?.(message.id);}
  }
  function receive(next){if(next.system||next.kind==='system'||!next.text||next.id===message?.id)return;gateVersion++;gating=false;gateFailed=false;gated.clear();message=next;voice.start(next);clock=new DesketPlayback.ReplyClock(next);starts++;generation++;closing=false;completed=false;ended=false;hover=false;linger=0;last=0;follow=true;line.scrollTop=0;render();phase('prepare');window.__speechReady=true;}
  function complete(){if(!clock||gating||locked())return;clock.finish();completed=true;present('complete');}
  api.onSpeechReadThrough?.(complete);
  function clear(){gateVersion++;gating=false;gateFailed=false;gated.clear();if(clock){clock.ended=true;phase('close');}voice.stop();message=null;clock=null;closing=true;completed=false;ended=false;hover=false;last=0;linger=0;follow=true;line.scrollTop=0;api.speechHover(false);render();}
  function close(){if(!message||locked())return;if(!closing){gateVersion++;gating=false;closing=true;if(clock){clock.ended=true;phase('close');}}api.speechClose(message.id);}
  function nextSentence(){if(!clock.next())return false;clock.advance(30);completed=false;ended=false;linger=0;last=0;follow=true;line.scrollTop=0;present('play');return true;}
  function next(){if(!message||gating||locked())return;if(closing){close();return;}if(!clock.textComplete)complete();else if(!nextSentence())close();}
  line.onclick=e=>{if(e.clientX&&line.scrollHeight>line.clientHeight&&e.clientX>=line.getBoundingClientRect().left+line.clientWidth)return;next();};line.onscroll=()=>{follow=line.scrollHeight-line.scrollTop-line.clientHeight<8;};
  line.addEventListener('wheel',e=>e.stopPropagation(),{passive:true});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}else if((e.key==='Enter'||e.key===' ')&&e.target===$('#line')){e.preventDefault();next();}});
  document.body.onpointerenter=()=>{if(!hover&&!locked()){hover=true;api.speechHover(true);activity();}};document.body.onpointerleave=()=>{if(hover){hover=false;api.speechHover(false);activity();}};
  new ResizeObserver(()=>{const height=Math.min(240,Math.ceil($('#card').getBoundingClientRect().height+6));const key=innerWidth+':'+height;if(signature!==key){signature=key;api.speechSize({height});}}).observe($('#card'));
  api.onUpdate(nextState=>{state=nextState;voice.configure(state.settings);if(message&&(!state.lastSpeech||message.interactionOwner&&message.interactionOwner!==state.interactionOwner||message.appearanceFailure&&state.desktopAppearance&&message.appearanceFailure.sessionId===state.desktopAppearance.id&&state.desktopAppearance.revision>message.appearanceFailure.revision&&!state.appearanceDiagnostic))clear();});
  api.onPresentation?.(update=>{if(message?.id===update.id)message.presentation=update.segments;});
  api.onSpeech(receive);
  window.desketI18n?.on('languageChanged',()=>{if(gateFailed)$('#text').textContent=window.desketI18n.t(($) => $['core-speech-preparation-failed']);});
  function activity(){const next=active&&!document.hidden&&!hover;if(!next)voice.stop();if(clock){clock.paused=!next;if(!gating&&!closing){if(next)present('resume');else phase('pause');}}last=0;}
  api.onActivity(a=>{if(active===a.active)return;active=a.active;activity();});
  document.addEventListener('visibilitychange',activity);
  function tick(now){
    desktopEffect();
    if(active&&!document.hidden&&!hover&&clock&&!closing&&!gating){
      const dt=last?Math.min(100,now-last):0;last=now;
      const before=clock.visible,wasSpeaking=clock.speaking;clock.advance(dt);
      if(clock.ended){if(clock.hasNext)nextSentence();else{if(!ended){ended=true;phase('end');}if(!state.composerOpen&&message.source!=='chat'){linger+=dt;if(linger>=6500)close();}}}
      else if(clock.textComplete){if(!completed){completed=true;present('complete');}else present('play');}
      else if(clock.visible!==before||clock.speaking!==wasSpeaking||clock.holding)present('play');
    }
    requestAnimationFrame(tick);
  }
  if(state.lastSpeech)receive(state.lastSpeech);window.__speechState=()=>({id:message?.id,pages:clock?.pages||[],page:clock?.page||0,complete:!!clock?.textComplete,text:clock?.displayText||'',generation,starts,hover,active,ended,progress:clock?{offset:clock.offset,elapsed:clock.elapsed,seq:clock.seq,holding:clock.holding,stageStarted:clock.stageStarted,remainingHold:clock.remainingHold,speaking:clock.speaking}:null});api.speechReady();requestAnimationFrame(tick);
})();
