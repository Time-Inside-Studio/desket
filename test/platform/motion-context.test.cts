// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createComposition}=require('../../dist/runtime/composition.js'),{EdgeInteraction,PoseHold}=require('../../dist/runtime/edge-interaction.cjs');
const {Motion,Behavior,Orientation}=require('../../dist/runtime/motion.cjs'),G=require('../../dist/runtime/geometry.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../../src/runtime/desktop.cts'),'utf8');
function fixture(t,id='a'){
  const pose=id+'-pose',outfit=id+'-coat',C=createComposition({rules:{defaults:{pose,outfit},poseNames:{[pose]:pose,standing:'stand',sitting:'sit'},outfitNames:{[outfit]:outfit},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]}});t.after(()=>C.dispose());
  let now=10000,bounds={x:100,y:100,width:300,height:400};const events=[],handlers=new Map(),cursor={x:900,y:700};
  const box={authorPoints:()=>({}),edgePeek:null,nativePeekBounds:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},platformSettings:null,applyingManagedSettings:false,roleCare:{enabled:true},runtimeServices:{quiet:()=>false},trackToolbar(){},Date:{now:()=>now},dialogueComposition:C,Appearance:new Proxy({},{get(_t,key){throw Error('legacy Appearance.'+String(key));}}),
    state:{settings:{pose,outfit,behaviorMode:'fixed',careMode:'light'},energy:80},S:{sleeping:()=>box.sleeping},sleeping:false,
    pet:{isDestroyed:()=>false,isVisible:()=>true,getBounds:()=>({...bounds}),setIgnoreMouseEvents:(...args)=>events.push(['ignore',...args]),webContents:{send:(...args)=>events.push(['send',...args])}},
    desktopInteraction:{active:null,tick:()=>false},desktopUnavailable:()=>false,cancelDesktopInteraction:()=>events.push('cancelInteraction'),broadcast(){},
    lastTick:9900,quitting:false,suspended:false,resizeAnimation:null,drag:null,screen:{getCursorScreenPoint:()=>({...cursor})},
    G,hit:null,place:b=>b,movePet:(x,y)=>{bounds={...bounds,x,y};},areaFor:()=>({x:0,y:0,width:1000,height:800}),desktopHitTransform:()=>null,
    mini:null,speechWindow:null,toolbarWindow:null,toolbarUI:{tick(){},editing:false},panel:null,sceneWindow:null,longChat:null,bathWindow:null,
    manualDragTest:false,ignored:false,lastHover:false,replyInteraction:{exclusive:()=>false},speechHovered:false,composerWanted:false,speechWanted:false,chatController:null,
    poseHold:new PoseHold(),behavior:new Behavior(()=>.9),mover:new Motion(100),orientation:new Orientation(()=>.9),art:{poses:{}},roamAnchor:100,
    motionView:m=>m,publishMotion:m=>events.push(m),updateDrag:(...args)=>events.push(['update',...args]),endDrag:cancel=>events.push(['end',cancel]),
    fromPet:e=>e.sender==='pet',EdgeInteraction,windowMover:{begin:()=>events.push('begin')},listen:(key,fn)=>handlers.set(key,fn),
    setAnchoredBounds:b=>{bounds={...b};events.push('resize');},remember:()=>events.push('remember'),persist:()=>events.push('persist'),
    currentPose:()=>box.sleepPose||pose,compatiblePose:p=>{events.push(['compatible',p]);return box.lockedPose||p;},
    setTimeout:()=>0,clearTimeout(){},mainLoop(){},loopTimer:null};
  box.roleInteraction={bathWindow:null};
  vm.runInNewContext(source.slice(source.indexOf('function tick(){'),source.indexOf('function mainLoop(')),box);
  vm.runInNewContext(source.slice(source.indexOf("  listen('drag:start'"),source.indexOf("  handle('drag:end'")),box);
  return {box,C,pose,outfit,events,start:(input={},sender='pet')=>handlers.get('drag:start')({sender},input),advance:ms=>now+=ms,last:()=>events.filter(e=>e&&typeof e==='object'&&!Array.isArray(e)).at(-1)};
}
test('A/B drag entry accepts only selected own pose names and uses explicit compatibility without active',t=>{
  const a=fixture(t,'a'),b=fixture(t,'b'),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;let reads=0;Packs.active=()=>{reads++;throw Error('active');};
  try{for(const [f,other]of [[a,b],[b,a]]){
    f.start({pose:f.pose});assert.equal(f.box.drag.pose,f.pose);assert.ok(f.events.some(e=>e[0]==='compatible'));f.box.drag=null;
    for(const pose of [other.pose,'toString','__proto__',null]){f.start({pose});assert.equal(f.box.drag.pose,f.pose);f.box.drag=null;}
    f.box.lockedPose=f.pose;f.start({pose:'sitting'});assert.equal(f.box.drag.pose,f.pose);f.box.drag=null;
    f.box.sleeping=true;f.box.sleepPose='sitting';f.start({pose:other.pose});assert.equal(f.box.drag.pose,'sitting');
    f.box.drag=null;f.box.sleeping=false;f.box.state.settings.pose='sitting';f.box.tick();assert.equal(f.last().phase,'sit');
  }assert.equal(reads,0);}finally{Packs.active=active;}
});
test('drag entry preserves pointer-down coordinates, valid boundaries and cursor fallback',t=>{
  const f=fixture(t);for(const client of [{x:0,y:0},{x:300,y:400},{x:15,y:28}]){
    f.start({client});assert.deepEqual({...f.box.drag.cursor},{x:100+client.x,y:100+client.y});assert.equal(f.box.drag.revision,0);assert.ok(f.box.drag.edge instanceof EdgeInteraction);f.box.drag=null;
  }
  for(const client of [undefined,{x:-1,y:0},{x:301,y:0},{x:1,y:401},{x:NaN,y:1},{x:1,y:Infinity},{x:'1',y:1}]){f.start({client});assert.deepEqual({...f.box.drag.cursor},{x:900,y:700});f.box.drag=null;}
});
test('drag entry retains sender, exclusive interaction, focus, click-through and existing capture guards',t=>{
  const f=fixture(t);f.start({},'foreign');assert.equal(f.box.drag,null);
  for(const key of ['focusMode','clickThrough']){f.box.state.settings[key]=true;f.start();assert.equal(f.box.drag,null);f.box.state.settings[key]=false;}
  f.box.replyInteraction.exclusive=()=>true;f.start();assert.equal(f.box.drag,null);f.box.replyInteraction.exclusive=()=>false;
  const existing={pose:'existing'};f.box.drag=existing;f.start();assert.equal(f.box.drag,existing);assert.equal(f.events.length,0);
});
test('tick preserves turn/walk precedence and uses selected composition only for idle/sit phase',t=>{
  const f=fixture(t);let calls=0;const seated=f.C.seated;f.C.seated=p=>{calls++;return seated(p);};
  for(const [pose,phase]of [[f.pose,'idle'],['sitting','sit']]){f.box.state.settings.pose=pose;f.box.tick();assert.equal(f.last().phase,phase);}
  const before=calls;for(const [turning,walking,phase]of [[true,true,'turn'],[false,true,'walk']]){f.box.mover.step=()=>({x:100,turning,walking,direction:-1,speed:12});f.box.tick();assert.equal(f.last().phase,phase);assert.equal(f.last().direction,-1);}
  assert.equal(calls,before);
});
test('free pose hold, sleep and pause conditions retain motion and orientation priorities',t=>{
  const f=fixture(t);f.box.state.settings.behaviorMode='free';f.box.poseHold.set('sitting',10000);f.box.tick();assert.equal(f.last().pose,'sitting');assert.equal(f.last().phase,'sit');
  f.advance(60001);f.box.tick();assert.equal(f.box.poseHold.get(70001),null);assert.equal(f.last().pose,'standing');
  f.box.sleeping=true;f.box.tick();assert.equal(f.last().pose,'sitting');assert.equal(f.last().walking,false);f.box.sleeping=false;
  for(const key of ['focusMode','clickThrough','lockPosition']){f.box.state.settings[key]=true;f.box.behavior.phase='walk';f.box.behavior.until=Infinity;f.box.tick();assert.equal(f.last().walking,false);f.box.state.settings[key]=false;}
});
test('tick preserves silhouette deadline, queued completion, user timeout and native cursor handling',t=>{
  const f=fixture(t);f.box.drag={awaitingShape:true,shapeDeadline:9999,time:10000};f.box.tick();assert.deepEqual(f.events.at(-1),['end',true]);
  f.events.length=0;f.box.drag={finishAfterShape:true,time:0};f.box.tick();assert.equal(f.events.length,0);
  f.box.drag={time:-40000};f.box.tick();assert.deepEqual(f.events.at(-1),['end',undefined]);
  f.events.length=0;f.box.drag={native:true,time:0};f.box.tick();assert.equal(f.events.length,0);
  f.box.drag={time:10000};f.box.tick();assert.deepEqual({...f.events.at(-1)[1]},{x:900,y:700});
});
test('hidden, suspended, quitting and resizing ticks do not enter motion phase selection',t=>{
  const f=fixture(t);f.box.pet.isVisible=()=>false;f.box.tick();assert.equal(f.events.length,0);f.box.pet.isVisible=()=>true;
  for(const key of ['suspended','quitting']){f.box[key]=true;f.box.tick();assert.equal(f.events.length,0);f.box[key]=false;}
  f.box.resizeAnimation={start:9800,from:{x:100,y:100,width:300,height:400},to:{x:110,y:100,width:300,height:400}};f.box.tick();assert.equal(f.box.resizeAnimation,null);assert.ok(f.events.includes('persist'));assert.equal(f.last(),undefined);
});
