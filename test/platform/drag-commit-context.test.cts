// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {createComposition}=require('../../dist/runtime/composition.js'),{createStateContext}=require('../../dist/runtime/state.cjs');
const {createSubstateCatalog}=require('../../dist/runtime/substate-catalog-factory.cjs'),{createCharacterState}=require('../../dist/runtime/character-state-factory.cjs');
const {EdgeInteraction}=require('../../dist/runtime/edge-interaction.cjs'),G=require('../../dist/runtime/geometry.cjs');
const source=fs.readFileSync(require.resolve('../../dist/runtime/main.cjs'),'utf8');
function fixture(t,id='a'){
  const outfit=id+'-coat',pose=id+'-front',rules={defaults:{outfit,pose},poseNames:{[pose]:pose,standing:'stand',sitting:'sit'},outfitNames:{[outfit]:outfit},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]};
  const appearance={composition:{assets:{body:{}},poses:Object.fromEntries([pose,'standing','sitting'].map(p=>[p,{bodies:{[outfit]:{default:'body'}},headwear:{},waist:{}}]))}};
  const C=createComposition({rules}),S=createStateContext({characterId:'test.'+id,adapter:'layered-v1',appearance,appearanceRules:rules,persona:{defaultPersona:id},services:{canon:{companionStory:()=>({}),annotateLocal:x=>x},dialogue:{action(){},context(){},part(){}},daily:{reaction(){},cooldowns:{}}}});
  t.after(()=>{S.dispose();C.dispose();});
  const pack={read:()=>appearance,catalog:()=>({assets:[]}),file:()=>__filename},edits={entries:{},substates:{}},substates=createSubstateCatalog({pack,composition:C});
  const api=createCharacterState({pack,state:S,composition:C,substates,presets:edits}),state=S.defaults(),events=[],handlers=new Map();state.settings.autoSleep=false;
  const session=new api.CharacterSession(state.settings,'home',pose,'desktop');
  let bounds={x:100,y:100,width:300,height:400},cursor={x:250,y:300};
  const box={authorPoints:()=>({}),edgePeek:null,headSeatVisual:null,headSeatWaiter:null,maybePeek:()=>false,worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},structuredClone,Date:{now:()=>10000},drag:null,dragPoseRevision:0,state,dialogueComposition:C,desktopSession:session,
    Appearance:new Proxy({},{get(_target,key){throw Error('legacy Appearance.'+String(key));}}),
    pet:{isDestroyed:()=>false,getBounds:()=>({...bounds}),setIgnoreMouseEvents(){}},hit:null,G,EdgeInteraction,S:{sleeping:()=>false},
    screen:{getCursorScreenPoint:()=>({...cursor})},windowMover:{systemDragging:false,begin(){},end(){events.push('end');},cancelSystemDrag(){events.push('cancel');}},
    poseHold:{set:(p,time)=>events.push(['hold',p,time])},behavior:{},appearanceSnapshot:()=>({appearanceEdits:edits}),
    currentPose:()=>state.settings.pose,motionView:x=>x,publishMotion:m=>events.push(m),direction:1,mover:{reset(){}},
    areaFor:()=>({x:0,y:0,width:1000,height:800}),movePet:(x,y)=>{bounds={...bounds,x,y};},place:b=>b,
    persist:()=>events.push('persist'),remember:()=>events.push('remember'),broadcast:()=>events.push('broadcast'),edgeReply:()=>events.push('reply'),
    quitting:false,suspended:false,manualDragTest:false,replyInteraction:{exclusive:()=>false},resizeAnimation:null,
    fromPet:e=>e.sender==='pet',listen:(key,fn)=>handlers.set(key,fn),handle:(key,fn)=>handlers.set(key,fn),
    cancelDesktopInteraction(){},setTimeout:()=>0,clearTimeout(){},loopTimer:null,mainLoop(){},compatiblePose:p=>p};
  vm.runInNewContext(source.slice(source.indexOf('function dragMotion('),source.indexOf('function edgeReply(')),box);
  vm.runInNewContext(source.slice(source.indexOf('function endDrag('),source.indexOf('function readPack(')),box);
  vm.runInNewContext(source.slice(source.indexOf("  listen('drag:start'"),source.indexOf("  for(const [channel,run] of [['ai:models'")),box);
  const start=()=>{handlers.get('drag:start')({sender:'pet'},{});box.drag.active=true;return box.drag;};
  const updateSource=source.slice(source.indexOf('function updateDrag('),source.indexOf('function endDrag('));
  vm.runInNewContext(updateSource,box);box.dismissChatForDrag=()=>{};box.canEdgePose=()=>true;
  const update=box.updateDrag;box.updateDrag=()=>{};
  const pending=()=>{const d=start();box.canEdgePose=()=>true;d.edge.step=({bounds})=>{d.edge.changed=true;d.edge.pose='sitting';return {bounds,pose:'sitting'};};cursor={x:cursor.x+12,y:cursor.y};update(cursor,10000);return d;};
  const receipt=(d,patch={})=>({width:1,height:1,mask:[255],canvas:{x:0,y:0,width:300,height:400},frame:{width:300,height:400},regions:[],pose:d.pose,outfit,poseRevision:d.revision,...patch});
  const hit=h=>handlers.get('pet:hit')({sender:'pet'},h);
  return {box,C,session,edits,outfit,pose,events,start,pending,receipt,hit};
}
function forbidLegacy(f){f.box.Appearance=new Proxy({},{get(_target,key){throw Error('legacy Appearance.'+String(key));}});}
test('fixed A/B drops share the selected real CharacterSession and map clothing without active reads',t=>{
  const a=fixture(t,'a'),b=fixture(t,'b'),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;let reads=0;
  Packs.active=()=>{reads++;throw Error('active');};
  try{for(const f of [a,b]){
    const from='a'.repeat(36),to='b'.repeat(36);
    for(const [pose,id]of [[f.pose,from],['sitting',to]]){const scope=pose+':'+f.outfit;f.edits.substates[scope]=[{id,name:'same',wear:'shirtless',bodyKind:'normal',shoes:true}];f.edits.entries[scope+':'+id]={states:[{layers:[{slot:'body',frames:['body']}]}]};}
    for(const s of [f.box.state.settings,f.session.settings])Object.assign(s,{shoes:true,outfitSubstates:{[f.outfit]:{[f.pose]:from,sitting:'original'}}});
    f.session.baselines=structuredClone(f.session.settings.outfitSubstates);
    const before=structuredClone(f.edits),identity=f.session.id,d=f.start();d.pose='sitting';d.edge.changed=true;forbidLegacy(f);f.box.endDrag();
    assert.equal(f.box.state.settings.pose,'sitting');assert.equal(f.box.state.settings.outfitSubstates[f.outfit].sitting,to);
    assert.equal(f.session.id,identity);assert.equal(f.session.settings.pose,'sitting');assert.equal(f.session.settings.outfitSubstates[f.outfit].sitting,to);
    assert.deepEqual(f.edits,before);assert.equal(f.events.filter(e=>e==='persist').length,1);
  }assert.equal(reads,0);}finally{Packs.active=active;}
});
test('free drop holds the pose and phase for sixty seconds without rewriting fixed settings',t=>{
  const f=fixture(t),d=f.start();f.box.state.settings.behaviorMode='free';d.pose='sitting';d.edge.changed=true;forbidLegacy(f);
  f.box.endDrag();assert.equal(f.box.state.settings.pose,f.pose);assert.equal(f.session.settings.pose,'sitting');
  assert.ok(f.events.some(e=>Array.isArray(e)&&e[0]==='hold'&&e[1]==='sitting'&&e[2]===10000));assert.equal(f.box.behavior.phase,'sit');assert.equal(f.box.behavior.until,70000);
});
test('native mouse-up waits for the system commit and then completes once',t=>{
  const f=fixture(t),d=f.start();d.system=true;d.pose='sitting';d.edge.changed=true;forbidLegacy(f);f.box.windowMover.systemDragging=true;
  assert.equal(f.box.endDrag().pending,true);assert.equal(f.box.drag,d);assert.equal(f.events.includes('persist'),false);
  f.box.windowMover.systemDragging=false;f.box.endDrag();assert.equal(f.box.drag,null);assert.equal(f.box.state.settings.pose,'sitting');assert.equal(f.events.filter(e=>e==='persist').length,1);
});
test('mouse-up waits for the matching silhouette and commits the same session exactly once',t=>{
  const f=fixture(t),d=f.pending(),id=f.session.id;forbidLegacy(f);assert.equal(f.box.endDrag().pending,true);assert.equal(f.box.state.settings.pose,f.pose);
  f.hit(f.receipt(d,{poseRevision:d.revision-1}));assert.equal(f.box.drag,d);assert.equal(f.box.hit,null);
  f.hit(f.receipt(d));assert.equal(f.box.drag,null);assert.equal(f.box.state.settings.pose,'sitting');assert.equal(f.session.id,id);assert.equal(f.session.settings.pose,'sitting');
  const count=f.events.length;f.hit(f.receipt(d));assert.equal(f.events.length,count);
});
for(const mismatch of [{pose:'standing'},{outfit:'foreign'}])test('rejected target silhouette rolls back before a queued drop: '+JSON.stringify(mismatch),t=>{
  const f=fixture(t),d=f.pending();forbidLegacy(f);f.box.endDrag();f.hit(f.receipt(d,mismatch));
  assert.equal(f.box.drag,null);assert.equal(f.box.state.settings.pose,f.pose);assert.equal(f.session.settings.pose,f.pose);assert.equal(d.edge.changed,false);assert.equal(d.edge.event,null);
});
test('cancel clears capture without pose follow, holds or replies and ignores late geometry',t=>{
  const f=fixture(t),d=f.pending();forbidLegacy(f);f.box.endDrag(true);const before=structuredClone(f.box.hit),count=f.events.length;
  f.hit(f.receipt(d));assert.equal(f.box.drag,null);assert.equal(f.box.state.settings.pose,f.pose);assert.equal(f.session.settings.pose,f.pose);assert.equal(f.events.includes('reply'),false);assert.equal(f.events.some(Array.isArray),false);assert.deepEqual(f.box.hit,before);assert.equal(f.events.length,count);
});
test('cancelled drag revisions never acknowledge a later drag, even with identical target artwork',t=>{
  const f=fixture(t),first=f.pending(),old=f.receipt(first);f.box.endDrag(true);const next=f.pending();assert.ok(next.revision>first.revision);forbidLegacy(f);f.box.endDrag();
  const before=f.box.hit,count=f.events.length;f.hit(old);assert.equal(f.box.drag,next);assert.equal(next.awaitingShape,true);assert.equal(f.box.hit,before);assert.equal(f.events.length,count);
  f.hit(f.receipt(next));assert.equal(f.box.drag,null);assert.equal(f.box.state.settings.pose,'sitting');
});
test('final cursor sampling may request a silhouette before drop commit',t=>{
  const f=fixture(t),d=f.start();forbidLegacy(f);f.box.updateDrag=()=>{d.pose='sitting';d.edge.changed=true;d.revision=++f.box.dragPoseRevision;d.awaitingShape=true;d.foot=500;d.center=250;};
  assert.equal(f.box.endDrag().pending,true);assert.equal(f.box.state.settings.pose,f.pose);f.box.updateDrag=()=>{};f.hit(f.receipt(d));assert.equal(f.box.state.settings.pose,'sitting');
});
