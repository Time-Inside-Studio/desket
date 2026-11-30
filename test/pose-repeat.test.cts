// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PoseRepeat,lines,WINDOW,COOLDOWN}=require('../dist/runtime/pose-repeat.cjs');
const E=require('../dist/runtime/expression.js'),P=require('../dist/runtime/presentation.js');
const Canon=require('../dist/runtime/canon.cjs'),S=require('../dist/runtime/state.cjs');

function flip(detector,index,time=index*1000,enabled=true){
  return detector.record(index%2?'sitting':'standing',index%2?'standing':'sitting',time,enabled);
}
test('four actual switches qualify; failed random rolls retry on the next switch',()=>{
  const rolls=[.9,.1,0,0],detector=new PoseRepeat(()=>rolls.shift());
  for(let i=0;i<3;i++)assert.equal(flip(detector,i),null);
  assert.equal(flip(detector,3),null);
  assert.equal(flip(detector,4).emotion,'displeased');
});
test('unchanged posture, facing changes and expired switches do not qualify',()=>{
  const detector=new PoseRepeat(()=>0);
  for(let i=0;i<8;i++)assert.equal(detector.record('standing',i%2?'standing':'back-standing',i*100),null);
  for(let i=0;i<3;i++)assert.equal(flip(detector,i),null);
  assert.equal(flip(detector,3,WINDOW+1),null);
  assert.equal(flip(detector,4,WINDOW+2000),null);
});
test('cooldown and disabled interactions prevent spam and clear the pending streak',()=>{
  const detector=new PoseRepeat(()=>0);
  for(let i=0;i<4;i++)flip(detector,i);
  for(let i=4;i<20;i++)assert.equal(flip(detector,i),null);
  assert.ok(flip(detector,20,3000+COOLDOWN));
  for(let i=21;i<24;i++)flip(detector,i,40000+i*1000);
  assert.equal(flip(detector,24,65000,false),null);
  for(let i=25;i<28;i++)assert.equal(flip(detector,i,65000+i*100),null);
  assert.ok(flip(detector,28,67800));
});
test('back views wait for a front view, and automatic intervening posture changes break the streak',()=>{
  const detector=new PoseRepeat(()=>0);
  for(let i=0;i<4;i++)assert.equal(detector.record(i%2?'back-sitting':'back-standing',i%2?'back-standing':'back-sitting',i*1000),null);
  assert.ok(detector.record('back-standing','sitting',4000));
  detector.reset();
  for(let i=0;i<3;i++)flip(detector,i);
  assert.equal(detector.record('standing','sitting',3000),null);
});

function runtime(t){
  const fs=require('node:fs'),vm=require('node:vm');
  const source=fs.readFileSync(require.resolve('../dist/runtime/main.cjs'),'utf8'),spoken=[];
  const dialogueComposition=require('../dist/runtime/composition.js').createComposition({expression:E,rules:require('../dist/runtime/character-pack.cjs').active().read('appearanceRules')});
  t.after(()=>dialogueComposition.dispose());
  let now=0;
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},platformSettings:null,applyingManagedSettings:false,roleCare:{enabled:true},storyRuntime:{active:null},structuredClone,cancelDesktopInteraction(){},S,dialogueComposition,Appearance:require('../dist/runtime/composition.js'),EdgeEvents:require('../dist/runtime/edge-events.cjs'),
    // Manual appearance feedback has its own suite; isolate this detector's
    // speech/cooldown assertions from that independently tested dependency.
    AppearanceDialogue:{reply:()=>null},
    poseRepeat:new PoseRepeat(()=>0),replyInteraction:new (require('../dist/runtime/reply-interaction.cjs').ReplyInteractionGuard)(),state:S.defaults(),Date:{now:()=>now},
    quitting:false,suspended:false,sceneWindow:null,bathSession:null,chatController:null,composerWanted:false,
    touchGenerator:null,speechWanted:false,lastSpeech:null,sceneRestore:null,drag:null,customPack:null,mini:null,
    lastEdgeSpeech:-Infinity,lastEdgeEvent:null,poseHold:{clear(){}},behavior:{reset(){}},mover:{reset(){}},
    DesktopVisibility:require('../dist/runtime/desktop-visibility.cjs'),pet:{isDestroyed:()=>false,isAlwaysOnTop:()=>true,getBounds:()=>({x:0}),setAlwaysOnTop(){}},
    activeAppearance:()=>box.desktopSession||null,ensureDesktopAppearance:()=>box.desktopSession||=(new (require('../dist/runtime/character-state.cjs').CharacterSession)(box.state.settings,'home',box.state.settings.pose,'desktop')),currentPose:()=>box.state.settings.pose,snapshot:()=>box.state,appearanceSnapshot:()=>({appearanceEdits:{}}),
    packRestricted:()=>false,cancelTouchLibrary(){},scheduleTouchLibrary(){},setRenderActivity(){},
    persist(){},broadcast(){},raiseFloats(){},touchSetup:()=>({context:{}}),touchLibrary:null,
    speak:line=>{spoken.push(line);box.lastSpeech={...line,id:'line-'+spoken.length};box.speechWanted=true;box.replyInteraction.begin('desktop',box.lastSpeech);}
  };
  require('./helpers/interaction.cts')(box);
  box.state.settings.autoSleep=false;
  vm.runInNewContext(source.slice(source.indexOf('function poseRepeatReaction('),source.indexOf('function canEdgePose(')),box);
  vm.runInNewContext(source.slice(source.indexOf('function edgeReply('),source.indexOf('function dismissChatForDrag(')),box);
  return {box,spoken,advance:()=>now+=1000};
}
test('production settings and edge replies share a streak and replace the edge line once',t=>{
  const {box,spoken,advance}=runtime(t);
  box.setSettings({pose:'sitting'});advance();
  box.setSettings({pose:'standing'});advance();
  for(const [from,to,event] of [['standing','sitting','edge-sit'],['sitting','standing','edge-lift']]){
    box.state.settings.pose=to;
    box.edgeReply({pose:to,edge:{initialPose:from,changed:true,event}});advance();
  }
  assert.equal(spoken.length,2);assert.equal(spoken[0].source,'edge-local');
  assert.equal(spoken[1].source,'pose-repeat-easter-egg');assert.equal(spoken[1].event,'edge-lift');
  assert.equal(box.state.settings.pose,'standing');assert.equal(box.state.settings.expression,'auto');
  box.setSettings({pose:'sitting'});assert.equal(spoken.length,2);
  assert.equal(box.state.settings.pose,'standing');assert.equal(box.replyInteraction.exclusive(),true);
  const line=box.lastSpeech;
  box.replyInteraction.progress('desktop',{id:line.id,version:1,phase:'end',offset:line.text.length});
  box.setSettings({pose:'sitting'});assert.equal(box.state.settings.pose,'sitting');
});
test('production menu switches trigger the same expression without edge gestures',t=>{
  const {box,spoken,advance}=runtime(t);
  for(let i=0;i<4;i++){box.setSettings({pose:i%2?'standing':'sitting'});advance();}
  assert.equal(spoken.length,1);assert.equal(spoken[0].source,'pose-repeat-easter-egg');
});
test('chat playback, pending generation, sleeping and focus mode suppress production easter eggs',t=>{
  for(const disable of [
    box=>{box.speechWanted=true;box.lastSpeech={source:'chat'};},
    box=>box.chatController={},box=>box.state.sleepOverride={value:true,until:Number.MAX_SAFE_INTEGER},
    box=>box.state.settings.focusMode=true
  ]){
    const {box,spoken,advance}=runtime(t);disable(box);
    for(let i=0;i<8;i++){box.setSettings({pose:i%2?'standing':'sitting'});advance();}
    assert.equal(spoken.length,0);assert.equal(box.poseRepeat.times.length,0);
  }
});
test('each expression and line survives canon checks and plays throughout the dialogue, then restores the chosen expression',()=>{
  const state=S.defaults();state.settings.autoSleep=false;
  for(const [index,emotion] of Object.keys(lines).entries())for(let n=0;n<lines[emotion].length;n++){
    const rolls=[0,(index+.1)/3,(n+.1)/lines[emotion].length],detector=new PoseRepeat(()=>rolls.shift());
    let result;for(let i=0;i<4;i++)result=flip(detector,i);
    assert.equal(result.emotion,emotion);assert.equal(result.text,lines[emotion][n]);
    assert.equal(Canon.annotateLocal(result,{settings:state.settings,story:state.story,scene:'work'}).text,result.text);
    P.validate(result.text,result.presentation);
    const player=new E.Player();player.start({...result,id:'egg',kind:'dialogue'},0);
    for(const time of [250,800,1500]){
      const face=E.selected(player.sample(time),{expression:'shy'});
      assert.equal(face.emotion,emotion);assert.equal(face.dialogueActive,true);
    }
    player.stop();assert.equal(E.selected(player.sample(7000),{expression:'shy'}).emotion,'shy');
  }
});
