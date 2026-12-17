// @ts-nocheck — Runtime tests exercise the character startup path.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createStateContext}=require('../../dist/runtime/state.cjs');
const {initializeRoleState,restoreRoleHistory}=require('../../dist/runtime/role-startup.cjs');

test('character startup loads default and restricted settings without legacy appearance globals',context=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-role-startup-'));
  const rules={defaults:{outfit:'safe',pose:'standing'},outfitNames:{safe:'Safe',restricted:'Restricted'},poseNames:{standing:'Standing'},headNames:{none:'None'},waistNames:{none:'None'},restrictedOutfits:['restricted'],resetOutfitOnStart:false};
  const appearance={composition:{assets:{safe:{},restricted:{restricted:true}},poses:{standing:{bodies:{safe:{default:'safe'},restricted:{default:'restricted'}}}}}};
  const services={canon:{companionStory:()=>({}),annotateLocal:value=>value},dialogue:{action(){},context(){},part(){}},daily:{reaction(){},cooldowns:{}}};
  const stateContext=createStateContext({characterId:'test.role',adapter:'layered-v1',appearance,appearanceRules:rules,persona:{defaultPersona:'test'},services,care:{enabled:false,advance(){}}});
  context.after(()=>{stateContext.dispose();fs.rmSync(root,{recursive:true,force:true});});
  for(const adultMode of [false,true]){
    const stateFile=path.join(root,`state-${adultMode}.json`),saved=stateContext.defaults();
    Object.assign(saved.settings,{outfit:'restricted',adultMode,mode:'custom'});
    fs.writeFileSync(stateFile,JSON.stringify(saved),'utf8');
    const state=initializeRoleState({stateContext,stateFile,sharedSettings:null,smoke:false,persistentSmoke:false,restored:''});
    restoreRoleHistory(state,{historyForContext:()=>['loaded-history']});
    assert.equal(state.settings.adultMode,adultMode);
    assert.equal(state.settings.outfit,adultMode?'restricted':'safe');
    assert.equal(state.settings.mode,'original');
    assert.deepEqual(state.history,['loaded-history']);
  }
});

test('startup applies shared settings, recovery notices and smoke-test isolation',()=>{
  const calls=[];
  const stateContext={
    defaults:()=>{calls.push('defaults');return {settings:{autoSleep:true},history:[]};},
    load:file=>{calls.push(['load',file]);return {settings:{autoSleep:true},history:[]};},
    normalize:state=>{calls.push('normalize');return state;},
    startSession:state=>{calls.push('startSession');return state;}
  };
  const sharedSettings={state:state=>{calls.push('sharedSettings');return state;}};
  const smoke=initializeRoleState({stateContext,stateFile:'profile',sharedSettings,smoke:true,persistentSmoke:false,restored:''});
  assert.deepEqual(calls,['defaults','startSession']);assert.equal(smoke.settings.autoSleep,false);
  calls.length=0;
  const restored=initializeRoleState({stateContext,stateFile:'profile',sharedSettings,smoke:true,persistentSmoke:true,restored:'recovered'});
  assert.deepEqual(calls,[['load','profile'],'sharedSettings','normalize','startSession']);
  assert.equal(restored.settings.autoSleep,false);assert.equal(restored.recoveryNotice,'recovered');
});
