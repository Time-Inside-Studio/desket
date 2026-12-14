// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {createPresentationRuntime}=require('../../dist/runtime/plugins/presentation-runtime.cjs');
const {createStateContext}=require('../../dist/runtime/state.cjs');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
function pack(id){
  const outfit=id+'-coat',pose=id+'-pose';
  const appearanceRules={defaults:{outfit,pose},outfitNames:{[outfit]:id+' coat'},poseNames:{[pose]:id+' pose'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]};
  const appearance={composition:{assets:{body:{file:'body.png'}},poses:{[pose]:{bodies:{[outfit]:{default:'body'}},headwear:{},waist:{},eyes:{},mouths:{},expressionEyes:{},expressionMouths:{}}}}};
  const data={appearance,appearanceRules,persona:{defaultPersona:id},presets:{entries:{},substates:{}},wardrobe:{entries:{},substates:{}},clothing:{entries:{},substates:{}}};
  return {manifest:{characterId:'test.'+id,runtime:{adapter:'layered-v1'}},read:key=>structuredClone(data[key]),catalog:()=>({assets:[]}),file:()=>__filename};
}
function state(pack){return createStateContext({characterId:pack.manifest.characterId,adapter:'layered-v1',appearance:pack.read('appearance'),appearanceRules:pack.read('appearanceRules'),persona:pack.read('persona'),services:{canon:{companionStory:()=>({}),annotateLocal:x=>x},dialogue:{action(){},context(){},part(){}},daily:{reaction(){},cooldowns:{}}}});}
function repository(){let data={plugins:{}},revision=0;return {core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(revision,expected);data=next;return ++revision;}};}
function library(){return {id:'base.library',name:'library',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['library.service'],create:s=>({start(){s.registerLibrary({view(){},resolve(){}});},stop(){},dispose(){}})};}
test('presentation contexts isolate package rules, effects, menus and sessions without active character lookup',()=>{
  const runtime=createPresentationRuntime(),a=pack('a'),b=pack('b'),ca=runtime.create({pack:a}),cb=runtime.create({pack:b}),sa=state(a),sb=state(b);
  try{
    const apiA=ca.attach(sa),apiB=cb.attach(sb),sessionA=new apiA.characterState.CharacterSession(sa.defaults().settings,'home'),sessionB=new apiB.characterState.CharacterSession(sb.defaults().settings,'home');
    assert.equal(sessionA.view().settings.outfit,'a-coat');assert.equal(sessionB.view().settings.outfit,'b-coat');assert.notEqual(ca.composition,cb.composition);
    assert.equal(ca.attach(sa),apiA);assert.throws(()=>ca.attach(sb),/其他状态/);
    ca.effects.speak({effects:{activitySweat:true}},1000);assert.equal(ca.effects.snapshot(1001).activityUntil,13000);assert.equal(cb.effects.snapshot(1001).activityUntil,0);
    const names=c=>c.clothingMenu(c===apiA?sa.defaults().settings:sb.defaults().settings,{entries:{},substates:{}},()=>{}).map(row=>row.label).join(' ');
    assert.match(names(apiA),/a coat/);assert.doesNotMatch(names(apiA),/b coat/);assert.match(names(apiB),/b coat/);
    ca.dispose();assert.equal(runtime.view().contexts,1);assert.equal(new apiB.characterState.CharacterSession(sb.defaults().settings,'home').view().settings.outfit,'b-coat');
  }finally{sa.dispose();sb.dispose();ca.dispose();cb.dispose();runtime.close();}
});
test('presentation resolves bundled recipes from package assets and drops local workbench references', t=>{
  const role=pack('a'), read=role.read;
  const appearance=read('appearance'), layout=appearance.composition.poses['a-pose'];
  layout.width=64;layout.height=64;
  const model=require('../../dist/runtime/workshop-model.js');
  const recipe=model.outfit('已随包发布的造型');
  recipe.width=64;recipe.height=64;
  recipe.states[0].layers.push(model.layer('body'));
  const missing=model.duplicate(recipe);
  missing.states[0].layers[0].frames=['user-'+'a'.repeat(32)];
  role.read=key=>key==='appearance'?appearance:key==='presets'
    ?{entries:{'a-pose:a-coat':recipe,'a-pose:a-coat:local':missing},substates:{}}:read(key);
  const runtime=createPresentationRuntime(),context=runtime.create({pack:role});
  t.after(()=>{context.dispose();runtime.close();});
  assert.deepEqual(Object.keys(context.presets.entries),['a-pose:a-coat']);
  assert.equal(context.presets.entries['a-pose:a-coat'].states[0].layers[0].frames[0],'body');
});
test('presentation refuses unload while borrowed and releases workshop and role compositions exactly once',()=>{
  const runtime=createPresentationRuntime(),c=runtime.create({pack:pack('a')}),workshop=c.createComposition(),counts={role:0,workshop:0};
  for(const [key,value] of [['role',c.composition],['workshop',workshop]]){const release=value.dispose;value.dispose=()=>{counts[key]++;release();};}
  assert.throws(()=>runtime.close(),/仍被角色使用/);c.dispose();c.dispose();assert.deepEqual(counts,{role:1,workshop:1});assert.equal(runtime.view().contexts,0);
  assert.throws(()=>c.attach({}),/已释放/);assert.throws(()=>c.createComposition(),/已释放/);runtime.close();assert.throws(()=>runtime.create({pack:pack('b')}),/已停止/);
});
test('invalid package startup rolls back acquired appearance resources and permits a clean retry',()=>{
  const runtime=createPresentationRuntime(),broken=pack('bad'),read=broken.read;
  broken.read=key=>key==='presets'?null:read(key);
  const composition=require('../../dist/runtime/composition.js'),create=composition.createComposition;let acquired=0,released=0;
  composition.createComposition=options=>{const c=create(options),dispose=c.dispose;acquired++;c.dispose=()=>{released++;dispose();};return c;};
  try{assert.throws(()=>runtime.create({pack:broken}));assert.equal(acquired,1);assert.equal(released,1);assert.equal(runtime.view().contexts,0);}
  finally{composition.createComposition=create;}
  const valid=runtime.create({pack:pack('good')});valid.dispose();runtime.close();
});
test('host protects presentation dependencies and retains failed release for explicit retry',async()=>{
  const presentation=require('../../dist/runtime/plugins/presentation.cjs'),desktop=require('../../dist/runtime/plugins/desktop-companion.cjs')({launch:()=>{throw Error('not launched');}});
  const host=new PluginHost({repository:repository(),plugins:[library(),presentation,desktop]});await host.ready;
  await assert.rejects(host.toggle(presentation.id,false,host.view().revision),/桌面陪伴/);
  const provider=host.get('character.presentation','presentation'),context=provider.create({pack:pack('a')});
  await host.toggle(desktop.id,false,host.view().revision);
  await assert.rejects(host.toggle(presentation.id,false,host.view().revision),/仍被角色使用/);assert.equal(host.view().items.find(i=>i.id===presentation.id).status,'stop-failed');assert.equal(host.get('character.presentation','presentation'),null);
  context.dispose();await host.toggle(presentation.id,false,host.view().revision);await host.toggle(desktop.id,true,host.view().revision);
  assert.notEqual(host.get('character.presentation','presentation'),provider);assert.equal(host.view().items.every(i=>i.status==='running'),true);await host.dispose();
});
