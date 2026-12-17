// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createComposition}=require('../../dist/runtime/composition.js'),{createStateContext}=require('../../dist/runtime/state.cjs'),{createSubstateCatalog}=require('../../dist/runtime/substate-catalog-factory.cjs'),{createCharacterState}=require('../../dist/runtime/character-state-factory.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../../src/runtime/desktop.cts'),'utf8');
function harness(id,sitting=true){
  const outfit=id+'-coat',spare=id+'-spare',pose=id+'-pose',other=id+'-other',poses=[pose,other,...(sitting?['sitting']:[])];
  const rules={defaults:{outfit,pose},outfitNames:{[outfit]:id+' coat',[spare]:id+' spare'},poseNames:Object.fromEntries(poses.map(p=>[p,p])),headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]};
  const appearance={composition:{assets:{body:{file:'body.png'}},poses:Object.fromEntries(poses.map(p=>[p,{bodies:{[outfit]:{default:'body'},[spare]:{default:'body'}},headwear:{},waist:{},eyes:{},mouths:{},expressionEyes:{},expressionMouths:{}}]))}};
  const composition=createComposition({rules}),calls={poseSettings:0,seated:0};for(const key of Object.keys(calls)){const original=composition[key];composition[key]=(...args)=>{calls[key]++;return original(...args);};}
  const S=createStateContext({characterId:'test.'+id,adapter:'layered-v1',appearance,appearanceRules:rules,persona:{defaultPersona:id},services:{canon:{companionStory:()=>({}),annotateLocal:x=>x},dialogue:{action:()=>({text:id+' action'}),context:()=>({text:id+' context'}),part(){}},daily:{reaction(){},cooldowns:{}}}});
  const pack={read:()=>appearance,catalog:()=>({assets:[{id:'body',source:'身体.png',category:'body'}]}),file:()=>__filename},edits={entries:{},substates:{}},substates=createSubstateCatalog({pack,composition});
  const api=createCharacterState({pack,state:S,composition,substates,presets:edits}),state=S.defaults();state.settings.autoSleep=false;let held=null,persisted=0;
  const box={require:file=>require(path.resolve(__dirname,'../../dist/runtime',file)),edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},platformSettings:null,wardrobeController:null,applyingManagedSettings:false,roleCare:{enabled:true},structuredClone,Date,art:appearance.composition,dialogueComposition:composition,Appearance:new Proxy({},{get(_target,key){throw Error('legacy Appearance.'+String(key));}}),S,state,desktopSession:null,sceneSession:null,sceneWindow:null,sceneRestore:null,sceneContext:null,drag:null,portraitPose:null,
    DesktopVisibility:require('../../dist/runtime/desktop-visibility.cjs'),storyRuntime:{active:null},quitting:false,pet:{isDestroyed:()=>false,isAlwaysOnTop:()=>true,setAlwaysOnTop(){}},replyInteraction:{exclusive:()=>false},poseHold:{get:()=>held,clear(){held=null;}},visualEffects:{clear(){}},behavior:{reset(){}},mover:{reset(){}},customPack:null,mini:null,
    appearanceSnapshot:()=>({appearanceEdits:edits}),activeAppearance:()=>box.sceneSession||box.desktopSession,ensureDesktopAppearance:()=>box.desktopSession||=(new api.CharacterSession(state.settings,'home',state.settings.pose,'desktop')),
    cancelDesktopInteraction(){},cancelTouchLibrary(){},scheduleTouchLibrary(){},packRestricted:()=>false,fitPet(){},setRenderActivity(){},persist(){persisted++;},broadcast(){},raiseFloats(){},poseRepeatReaction:()=>null,manualAppearanceReply(){},snapshot:()=>state,refreshHome(){},speak(){}};
  require('../helpers/interaction.cts')(box);
  for(const [start,end]of [['function compatiblePose(', 'function snapshot('],['function setSettings(', 'function manualAppearanceReply('],['function doAction(', 'function desktopUnavailable(']])vm.runInNewContext(source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start))),box);
  return {box,composition,calls,edits,outfit,spare,pose,other,api,setHeld:p=>held=p,get persisted(){return persisted;},dispose(){S.dispose();composition.dispose();}};
}
function variant(f,poses=[f.pose,f.other]){
  const ids=Object.fromEntries(poses.map((pose,i)=>[pose,(i?'b':'a').repeat(36)]));
  for(const pose of poses){const scope=pose+':'+f.outfit;f.edits.substates[scope]=[{id:ids[pose],name:'matching variant',wear:'shirtless',bodyKind:'wet',shoes:true}];f.edits.entries[scope+':'+ids[pose]]={states:[{layers:[{slot:'body',frames:['body']}]}]};}
  Object.assign(f.box.state.settings,{adultMode:true,shoes:true,outfitSubstates:{[f.outfit]:{[f.pose]:ids[f.pose],[poses[1]]:'original'}}});return ids;
}
test('main pose selection and settings use A/B explicit rules with legacy access forbidden',()=>{
  const a=harness('a'),b=harness('b',false);try{
    for(const [f,other]of [[a,b],[b,a]]){assert.equal(f.box.currentPose(),f.pose);assert.equal(f.box.compatiblePose(other.other),f.pose);f.box.setSettings({pose:f.other});assert.equal(f.box.state.settings.pose,f.other);assert.ok(f.calls.poseSettings>0);assert.ok(f.calls.seated>0);}
    a.box.state.sleepOverride={value:true,until:Date.now()+60000};b.box.state.sleepOverride={value:true,until:Date.now()+60000};assert.equal(a.box.currentPose(),'sitting');assert.equal(b.box.currentPose(),b.pose);assert.equal(a.box.state.settings.pose,a.other);assert.equal(b.box.state.settings.pose,b.other);
  }finally{a.dispose();b.dispose();}
});
test('requested pose precedence preserves sleep drag hold scene ownership and free behavior',()=>{
  const f=harness('a');try{
    const b=f.box;b.drag={active:true,pose:f.other};f.setHeld('sitting');assert.equal(b.currentPose(),f.other);b.state.sleepOverride={value:true,until:Date.now()+60000};assert.equal(b.currentPose(),'sitting');b.state.sleepOverride=null;b.drag=null;assert.equal(b.currentPose(),'sitting');
    f.setHeld(null);b.sceneWindow={};b.sceneRestore={pose:f.other};assert.equal(b.currentPose(),f.other);b.sceneSession={settings:{...b.state.settings,pose:'sitting'},locks:{pose:true}};assert.equal(b.compatiblePose(f.pose),'sitting');
    b.sceneWindow=null;b.sceneSession=null;b.desktopSession=new f.api.CharacterSession(b.state.settings,'home',f.other,'desktop');b.desktopSession.poseOwned=true;assert.equal(b.currentPose(),f.other);b.desktopSession=null;b.state.settings.behaviorMode='free';b.portraitPose='sitting';assert.equal(b.currentPose(),'sitting');b.state.settings.mode='custom';assert.equal(b.compatiblePose('custom-animation'),f.pose);
  }finally{f.dispose();}
});
test('main manual pose settings carry the selected clothing variant and reject missing mappings atomically',()=>{
  const f=harness('a');try{
    const ids=variant(f),before=structuredClone(f.box.state.settings);f.box.setSettings({pose:f.other});assert.equal(f.box.state.settings.pose,f.other);assert.equal(f.composition.wearing(f.edits,f.box.state.settings),'shirtless');assert.equal(f.box.state.settings.outfitSubstates[f.outfit][f.other],ids[f.other]);assert.equal(f.box.state.settings.shoes,true);
    f.box.setSettings({pose:f.pose});assert.equal(f.box.state.settings.outfitSubstates[f.outfit][f.pose],ids[f.pose]);f.edits.substates[f.other+':'+f.outfit]=[];const saved=structuredClone(f.box.state.settings),writes=f.persisted;
    assert.equal(f.box.compatiblePose(f.other),f.pose);f.box.setSettings({pose:f.other});assert.deepEqual(structuredClone(f.box.state.settings),saved);assert.equal(f.persisted,writes);assert.equal(before.outfit,f.box.state.settings.outfit);
  }finally{f.dispose();}
});
test('settings preserve the same session and invalidate its pending event while B remains unchanged',()=>{
  const a=harness('a'),b=harness('b');try{
    const session=a.box.ensureDesktopAppearance(),pending=session.prepareTurn('pending',{signal:'neutral',basis:'instruction',outfit:a.spare},{...session.versions},a.edits),original=structuredClone(b.box.state.settings);assert.ok(pending);
    a.box.setSettings({pose:a.other});assert.equal(a.box.desktopSession,session);assert.equal(session.settings.pose,a.other);assert.equal(session.commit(pending.id,pending.revision),false);assert.deepEqual(b.box.state.settings,original);
    session.manual({lock:'pose'},a.edits);assert.equal(a.box.compatiblePose('sitting'),a.other);
  }finally{a.dispose();b.dispose();}
});
test('sitChat uses the selected mapping and retains clothing shoes and ordinary behavior',()=>{
  const f=harness('a');try{
    const ids=variant(f,[f.pose,'sitting']),before=structuredClone(f.box.state.settings);f.box.ensureDesktopAppearance();f.box.doAction('sitChat');assert.equal(f.box.state.settings.pose,'sitting');assert.equal(f.box.desktopSession.settings.pose,'sitting');assert.equal(f.box.state.settings.outfitSubstates[f.outfit].sitting,ids.sitting);assert.equal(f.composition.wearing(f.edits,f.box.state.settings),'shirtless');assert.equal(f.box.state.settings.shoes,before.shoes);assert.equal(f.box.behavior.phase,'sit');assert.ok(f.calls.seated>0);
  }finally{f.dispose();}
});
test('exclusive interaction and shutdown preserve settings and do not call appearance services',()=>{
  const f=harness('a');try{
    const b=f.box,before=structuredClone(b.state.settings),calls={...f.calls};b.replyInteraction.exclusive=()=>true;b.setSettings({pose:f.other});assert.deepEqual(b.state.settings,before);assert.deepEqual(f.calls,calls);assert.equal(b.doAction('sitChat'),b.state);
    b.replyInteraction.exclusive=()=>false;b.quitting=true;b.setSettings({pose:f.other});assert.deepEqual(b.state.settings,before);assert.deepEqual(f.calls,calls);
  }finally{f.dispose();}
});
