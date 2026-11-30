// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js');
const {CharacterSession}=require('../dist/runtime/character-state.cjs'),presets=require('../dist/runtime/resource-presets.cjs');
function harness(surface){
  const state=S.defaults();Object.assign(state.settings,{adultMode:true,autoSleep:false});
  const session=new CharacterSession(state.settings,'home','standing',surface);
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},state,S,Appearance:C,Date,replyInteraction:{exclusive:()=>false},poseHold:{clear(){}},visualEffects:{clear(){}},
    appearanceSnapshot:()=>({appearanceEdits:presets}),activeAppearance:()=>session,desktopSession:surface==='desktop'?session:null,
    behavior:{},sceneContext:null,lastInteraction:0,refreshHome(){},scheduleTouchLibrary(){},persist(){},broadcast(){},speak(){},snapshot:()=>state};
  require('./helpers/interaction.cts')(box);
  const source=fs.readFileSync(require.resolve('../dist/runtime/main.cjs'),'utf8');
  vm.runInNewContext(source.slice(source.indexOf('function doAction('),source.indexOf('function desktopUnavailable(')),box);
  return {box,session};
}
for(const surface of ['desktop','scene']){
  test(surface+': sleeping and waking never claim manual clothing control or block chat clothing',()=>{
    const {box,session}=harness(surface);
    for(let i=0;i<2;i++){
      box.doAction('rest');assert.equal(session.locks.outfit,false);
      assert.equal(session.versions.outfit,0);
    }
    const event=session.prepareTurn('remove-upper',{signal:'neutral',basis:'instruction',wear:'shirtless'},
      {...session.versions},presets,session.epoch,'脱下上衣');
    assert.ok(event);assert.equal(event.wear,'shirtless');
  });
  test(surface+': sleeping and waking preserve a deliberate manual clothing selection',()=>{
    const {box,session}=harness(surface);session.manual({outfit:'casual'},presets);session.manual({lock:'outfit'},presets);
    box.state.settings.outfit='casual';const versions={...session.versions};
    box.doAction('rest');box.doAction('rest');
    assert.equal(session.settings.outfit,'casual');assert.equal(session.locks.outfit,true);
    assert.deepEqual(session.versions,versions);
  });
}
