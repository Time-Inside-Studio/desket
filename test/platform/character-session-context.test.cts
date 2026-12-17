// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {createCharacterState}=require('../../dist/runtime/character-state-factory.cjs');
const {createStateContext}=require('../../dist/runtime/state.cjs');
const {createSubstateCatalog}=require('../../dist/runtime/substate-catalog-factory.cjs');
const {createComposition}=require('../../dist/runtime/composition.js');
function fixture(id){
  const outfit=id+'-coat',spare=id+'-spare',pose=id+'-pose',other=id+'-seated';
  const rules={defaults:{outfit,pose},outfitNames:{[outfit]:id+' coat',[spare]:id+' spare'},poseNames:{[pose]:id+' pose',[other]:id+' seated'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]};
  const appearance={composition:{assets:{body:{file:'normal.png'},hot:{file:'aroused.png'}},poses:Object.fromEntries([pose,other].map(p=>[p,{bodies:{[outfit]:{default:'body'},[spare]:{default:'body'}},headwear:{},waist:{},eyes:{},mouths:{},expressionEyes:{},expressionMouths:{}}]))}};
  const sources={assets:[{id:'body',source:'身体.png',category:'body'},{id:'hot',source:'勃起.png',category:'body',pose,outfit}]};
  const project={states:[{layers:[{slot:'body',frames:['hot']}]}]},scope=pose+':'+outfit;
  const presets={entries:{[scope+':'+id+'-hot']:project},substates:{[scope]:[{id:id+'-hot',name:'勃起',restricted:true}]}};
  const pack={read:key=>({appearance})[key],catalog:()=>sources,file:()=>__filename};
  const composition=createComposition({rules});
  const state=createStateContext({characterId:'test.'+id,adapter:'layered-v1',appearance,appearanceRules:rules,persona:{defaultPersona:id},services:{canon:{companionStory:()=>({}),annotateLocal:x=>x},dialogue:{action(){},context(){},part(){}},daily:{reaction(){},cooldowns:{}}}});
  const substates=createSubstateCatalog({pack,composition}),options={pack,state,composition,substates,presets},api=createCharacterState(options);
  const settings={...state.defaults().settings,adultMode:true};
  return {id,outfit,spare,pose,other,rules,appearance,sources,settings,options,api,session:surface=>new api.CharacterSession(settings,'home',pose,surface),dispose(){state.dispose();composition.dispose();}};
}
function event(f,s,extra={},id='turn'){return s.prepare(id,{signal:'neutral',basis:'instruction',...extra},{...s.versions},f.options.presets);}
function apply(f,s,extra={}){const e=event(f,s,extra);assert.ok(e,s.lastPreparation?.reason);assert.equal(s.validateEvent(e,f.options.presets),true);assert.equal(s.commit(e.id,e.revision),true);return e;}
test('cold compatibility wrapper and explicit factory never import legacy role services',()=>{
  const forbidden=new Set(['./character-pack.cjs','./state.cjs','./composition.js','./substate-catalog.cjs','./resource-presets.cjs']);
  function isolated(name){const file=path.resolve(__dirname,'../../dist/runtime',name),module={exports:{}},local=createRequire(file);vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,structuredClone,require:id=>{assert.ok(!forbidden.has(id),'implicit '+id);return id==='./character-state-factory.cjs'?isolated('character-state-factory.cjs'):local(id);}});return module.exports;}
  const bridge=isolated('character-state.cjs');assert.equal(typeof bridge.createCharacterState,'function');assert.match(bridge.instruction,/appearanceContext/);
  const f=fixture('a');try{const api=isolated('character-state-factory.cjs').createCharacterState(f.options);assert.equal(new api.CharacterSession(f.settings,'home').view().settings.outfit,f.outfit);}finally{f.dispose();}
});
for(const surface of ['desktop','scene'])test(surface+': selected State rules recipes and effective settings stay A/B isolated without active',()=>{
  const a=fixture('a'),b=fixture('b'),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;let reads=0;Packs.active=()=>{reads++;throw Error('unexpected active');};
  try{
    for(const [f,other] of [[a,b],[b,a]]){
      const s=f.session(surface);assert.equal(s.view().surface,surface);assert.equal(s.context(f.options.presets).outfitNames[f.outfit],f.id+' coat');
      assert.throws(()=>f.api.decode({signal:'neutral',basis:'action',outfit:other.outfit}));assert.equal(f.api.decode({signal:'neutral',basis:'action',outfit:f.outfit}).outfit,f.outfit);
      s.manual({outfit:other.outfit},f.options.presets);assert.equal(s.settings.outfit,f.outfit);
      s.sync({...s.settings,pose:other.pose,outfit:other.outfit},f.options.presets);assert.equal(s.settings.pose,f.pose);
      apply(f,s,{signal:'explicit',basis:'present'});assert.equal(s.body.arousal,'aroused');assert.equal(f.options.composition.activeSubstate(f.options.presets,s.settings),f.id+'-hot');
      assert.equal(s.effective({settings:{height:123}}).settings.height,f.settings.height);assert.equal(s.effective({settings:{}}).settings.outfit,f.outfit);
      apply(f,s,{signal:'ended',basis:'present'});assert.equal(s.body.arousal,'normal');apply(f,s,{outfit:f.spare,pose:f.other});assert.equal(s.settings.outfit,f.spare);assert.equal(s.settings.pose,f.other);
    }
    assert.equal(reads,0);
  }finally{Packs.active=active;a.dispose();b.dispose();}
});
test('package preset recipe and returned view mutations cannot alter bound sessions',()=>{
  const a=fixture('a'),b=fixture('b');try{
    const s=a.session(),before=s.context(a.options.presets);a.appearance.composition.poses[a.pose].bodies={};a.sources.assets[1].source='changed';
    a.options.pack.read=()=>{throw Error('late read');};a.options.pack.catalog=()=>{throw Error('late catalog');};
    const approved=a.api.approved;approved[a.pose+':'+a.outfit].aroused.id='changed';
    const view=s.view();view.settings.outfit='changed';view.body.arousal='changed';
    assert.equal(s.settings.outfit,a.outfit);assert.equal(s.body.arousal,'normal');assert.equal(a.api.approved[a.pose+':'+a.outfit].aroused.id,'a-hot');
    a.options.presets.entries[a.pose+':'+a.outfit+':a-hot'].states[0].layers[0].x=10;
    assert.equal(s.target({arousal:'aroused',surface:'dry'},s.settings,a.options.presets),null);
    // The private builtin snapshot remains the audited baseline despite caller edits.
    s.resetBody();assert.equal(s.settings.outfit,a.outfit);assert.equal(b.session().context(b.options.presets).outfit,b.outfit);assert.equal(before.outfit,a.outfit);
  }finally{a.dispose();b.dispose();}
});
test('manual locks stale plans cancellation and cross-session commits preserve the other context',()=>{
  const a=fixture('a'),b=fixture('b');try{
    const sa=a.session(),sb=b.session(),ea=event(a,sa,{outfit:a.spare}),eb=event(b,sb,{outfit:b.spare});
    assert.equal(sb.validateEvent(ea,b.options.presets),false);sa.manual({lock:'outfit'},a.options.presets);assert.equal(sa.commit(ea.id,ea.revision),false);
    assert.equal(event(a,sa,{outfit:a.spare}),null);assert.equal(sa.lastPreparation.reason,'locked-outfit');assert.equal(sb.commit(eb.id,eb.revision),true);
    sa.manual({unlock:'outfit'},a.options.presets);const stale=event(a,sa,{outfit:a.spare});sa.invalidate();assert.equal(sa.commit(stale.id,stale.revision),false);assert.equal(sb.settings.outfit,b.spare);
    apply(a,sa,{outfit:a.spare});assert.equal(sa.settings.outfit,a.spare);assert.equal(sb.settings.outfit,b.spare);
  }finally{a.dispose();b.dispose();}
});
test('multi-step shadow validation fallback exit and reconstructed session use the bound role',()=>{
  const f=fixture('a');try{
    const s=f.session(),versions={...s.versions},action={signal:'neutral',basis:'instruction',steps:[{signal:'neutral',basis:'instruction',outfit:f.spare},{signal:'neutral',basis:'instruction',pose:f.other}]};
    const plan=s.prepareTurn('multi',action,versions,f.options.presets);assert.equal(plan.events.length,2);assert.equal(s.validatePlan(plan.events,f.options.presets),true);assert.equal(s.settings.outfit,f.outfit);
    for(const e of plan.events)assert.equal(s.commit(e.id,e.revision),true);
    assert.equal(s.settings.outfit,f.spare);assert.equal(s.settings.pose,f.other);
    assert.equal(event(f,s,{outfit:'missing'}),null);assert.equal(s.lastPreparation.reason,'invalid-action');assert.equal(s.settings.outfit,f.spare);
    const restored=new f.api.CharacterSession(s.settings,s.location);assert.equal(restored.settings.outfit,f.spare);assert.equal(restored.settings.pose,f.other);
    const patch=s.exit();assert.equal(patch.pose,f.pose);assert.equal(patch.outfit,f.spare);assert.equal(s.pending.size,0);
  }finally{f.dispose();}
});
test('automatic disabled custom artwork and missing dependencies reject conservatively',()=>{
  const f=fixture('a');try{
    for(const key of ['pack','state','composition','substates','presets'])assert.throws(()=>createCharacterState({...f.options,[key]:null}),/缺少/);
    const s=f.session(),e=event(f,s,{outfit:f.spare});s.sync({...s.settings,sceneAutoBody:false},f.options.presets);assert.equal(s.commit(e.id,e.revision),false);assert.equal(event(f,s),null);assert.equal(s.lastPreparation.reason,'automatic-disabled');
    s.sync({...s.settings,sceneAutoBody:true,mode:'custom'},f.options.presets);assert.equal(s.settings.mode,'original');
    s.settings.mode='custom';assert.equal(event(f,s),null);assert.equal(s.lastPreparation.reason,'custom-artwork');
  }finally{f.dispose();}
});
