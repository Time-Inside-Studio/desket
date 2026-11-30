// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('../dist/runtime/composition.js'),S=require('../dist/runtime/state.cjs');
const presets=require('../dist/runtime/resource-presets.cjs'),States=require('../dist/runtime/substate-catalog.cjs');
const manifest=require('../assets/manifest.json'),{CharacterSession}=require('../dist/runtime/character-state.cjs');
function settings(outfit,pose,item){
  return {...S.defaults().settings,outfit,pose,adultMode:true,shoes:!!item?.shoes,
    outfitSubstates:{[outfit]:{[pose]:item?.id||'original'}}};
}
test('standing and sitting carry matching clothing, shoes and body variants both ways',()=>{
  let count=0;
  for(const outfit of ['work','casual','suit','matsuri','shirt','swim','yukata','towel','hanra','zenra','exposed','underwear']){
    for(const pose of ['standing','sitting']){
      const target=pose==='standing'?'sitting':'standing';
      if(!manifest.composition.poses[target].bodies[outfit])continue;
      for(const item of C.appearanceOptions(presets,outfit,pose)){
        const source=settings(outfit,pose,item),next=C.poseSettings(presets,source,target);
        if(!next)continue;
        const a=States.current(presets,source),b=States.current(presets,next);
        assert.deepEqual(b.traits,a.traits,`${outfit}/${pose}/${item.name}`);
        assert.equal(next.outfit,outfit);assert.equal(next.shoes,source.shoes);
        const back=C.poseSettings(presets,next,pose);
        assert.equal(C.activeSubstate(presets,back),item.id);count++;
      }
    }
  }
  assert.ok(count>100);
});
test('rendering another pose overrides stale saved clothing without mutating the save',async()=>{
  const item=presets.substates['standing:work'].find(s=>s.wear==='shirtless'&&s.bodyKind==='normal'&&s.shoes);
  const source=settings('work','standing',item);source.outfitSubstates.work.sitting='original';
  const before=structuredClone(source),rig=new C.Rig(manifest,async()=>({}));
  await rig.update({settings:source,appearanceEdits:presets},'sitting');
  const expected=C.poseSettings(presets,source,'sitting');
  assert.equal(rig.bundle.pose,'sitting');
  assert.deepEqual(rig.bundle.edit,C.resolveEdit(presets,expected,'work','sitting'));
  assert.equal(C.wearing(presets,expected),'shirtless');assert.deepEqual(source,before);
  const full=settings('work','standing');full.outfitSubstates.work.sitting=C.activeSubstate(presets,expected);
  await rig.update({settings:full,appearanceEdits:presets},'sitting');
  assert.equal(rig.bundle.edit,null);assert.equal(rig.bundle.settings.outfit,'work');
});
test('missing corresponding artwork keeps the current pose and clothing',async()=>{
  const item=presets.substates['sitting:work'].find(s=>s.wear==='shirtless'&&s.bodyKind==='aroused'&&s.shoes);
  const source=settings('work','sitting',item),before=structuredClone(source);
  const missing=structuredClone(presets);missing.substates['standing:work']=missing.substates['standing:work'].filter(s=>!(s.wear==='shirtless'&&s.bodyKind==='aroused'&&s.shoes));
  assert.equal(C.poseSettings(missing,source,'standing'),null);
  const rig=new C.Rig(manifest,async()=>({}));
  await rig.update({settings:source,appearanceEdits:missing},'standing');
  assert.equal(rig.bundle.pose,'sitting');
  assert.deepEqual(rig.bundle.edit,C.resolveEdit(presets,source,'work','sitting'));
  const session=new CharacterSession(source,'home','sitting','desktop');
  assert.equal(session.followPose('standing',missing),false);
  assert.equal(session.manual({pose:'standing'},missing),false);
  assert.deepEqual(session.settings,before);
});
test('manual and drag pose changes carry clothing through the next chat and back',()=>{
  const item=presets.substates['standing:work'].find(s=>s.wear==='shirtless'&&s.bodyKind==='wet');
  const source=settings('work','standing',item);
  for(const manual of [false,true]){
    const session=new CharacterSession(source,'home','standing','desktop');
    if(manual)assert.notEqual(session.manual({pose:'sitting'},presets),false);
    else assert.equal(session.followPose('sitting',presets),true);
    session.sync(source,presets);
    assert.equal(C.wearing(presets,session.settings),'shirtless');
    assert.equal(States.current(presets,session.settings).traits.surface,'wet');
    assert.equal(session.followPose('standing',presets),true);
    assert.equal(C.activeSubstate(presets,session.settings),item.id);
  }
  const entered=new CharacterSession(source,'home','sitting','desktop');
  assert.equal(C.wearing(presets,entered.settings),'shirtless');
  assert.equal(entered.settings.pose,'sitting');
});
