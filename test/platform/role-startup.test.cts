// @ts-nocheck — Runtime tests exercise the character startup path.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {createStateContext}=require('../../dist/runtime/state.cjs');

test('character startup loads default and restricted settings without legacy appearance globals',async context=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-role-startup-'));
  const rules={defaults:{outfit:'safe',pose:'standing'},outfitNames:{safe:'Safe',restricted:'Restricted'},poseNames:{standing:'Standing'},headNames:{none:'None'},waistNames:{none:'None'},restrictedOutfits:['restricted'],resetOutfitOnStart:false};
  const appearance={composition:{assets:{safe:{},restricted:{restricted:true}},poses:{standing:{bodies:{safe:{default:'safe'},restricted:{default:'restricted'}}}}}};
  const services={canon:{companionStory:()=>({}),annotateLocal:value=>value},dialogue:{action(){},context(){},part(){}},daily:{reaction(){},cooldowns:{}}};
  const stateContext=createStateContext({characterId:'test.role',adapter:'layered-v1',appearance,appearanceRules:rules,persona:{defaultPersona:'test'},services,care:{enabled:false,advance(){}}});
  context.after(()=>{stateContext.dispose();fs.rmSync(root,{recursive:true,force:true});});
  const source=fs.readFileSync(path.join(__dirname,'../../src/runtime/desktop.cts'),'utf8');
  const start=source.indexOf('const startup=()=>app.whenReady().then(async()=>{');
  const end=source.indexOf('  refreshHome();journal=',start);
  assert.ok(start>=0&&end>start);
  const startup=source.slice(start,end)+'\nreturn state;});startup();';
  for(const adultMode of [false,true]){
    const stateFile=path.join(root,`state-${adultMode}.json`),saved=stateContext.defaults();
    Object.assign(saved.settings,{outfit:'restricted',adultMode,mode:'custom'});
    fs.writeFileSync(stateFile,JSON.stringify(saved),'utf8');
    const box={
      app:{whenReady:()=>Promise.resolve()},assertStarting(){},refreshDisplays(){},smoke:false,restartProbe:false,persistentSmoke:false,
      require:module=>{assert.equal(module,'./data-backup.cjs');return {applyPending:()=>''};},
      dataDir:root,stateFile,platformSettings:null,sharedSettings:null,managedConfig:null,S:stateContext,path,
      state:null,characterProfile:null,characterPack:{read:()=>({}),manifest:{characterId:'test.role'}},
      TouchCache:{TouchLibrary:class {},LibraryGenerator:class {}},touchLibrary:null,touchGenerator:null,AI:{reply(){}},broadcast(){},
      ensureSessionStore:()=>({historyForContext:()=>['loaded-history']})
    };
    const state=await vm.runInNewContext(startup,box);
    assert.equal(state.settings.adultMode,adultMode);
    assert.equal(state.settings.outfit,adultMode?'restricted':'safe');
    assert.equal(state.settings.mode,'original');
    assert.equal(state.history[0],'loaded-history');
  }
});
