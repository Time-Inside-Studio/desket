// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js'),States=require('../dist/runtime/substate-catalog.cjs');
const P=require('../dist/runtime/resource-presets.cjs'),{CharacterSession}=require('../dist/runtime/character-state.cjs');
function session(outfit='work',pose='standing',surface='desktop'){
  return new CharacterSession({...S.defaults().settings,outfit,pose,adultMode:true,autoSleep:false},'home',pose,surface);
}
function run(s,input='',action=null){
  const plan=s.prepareTurn('turn-'+s.revision,action,{...s.versions},P,s.epoch,input);
  if(plan){assert.ok(s.validatePlan(plan.events,P));for(const e of plan.events)assert.ok(s.commit(e.id,e.revision));}
  return plan;
}
const remove={basis:'instruction',signal:'neutral',meaning:{actor:'character',mode:'request',operation:'remove-pants'}};
for(const surface of ['desktop','scene'])for(const outfit of ['work','casual','shirt'])for(const pose of Object.keys(C.poseNames)){
  test(`${surface} ${outfit} ${pose}: removing the upper garment then trousers reaches underwear without changing pose or location`,()=>{
    const s=session(outfit,pose,surface);assert.ok(run(s,'脱下上衣'));
    const plan=run(s,'继续脱裤子');assert.ok(plan);assert.equal(s.settings.outfit,'underwear');
    assert.equal(s.settings.pose,pose);assert.equal(s.location,'home');assert.equal(s.settings.shoes,false);
    const row=States.current(P,s.settings);assert.equal(row.traits.opening,'closed');assert.equal(row.traits.arousal,'normal');
    assert.equal(row.traits.exposed,false);assert.ok(States.preflight(row));
  });
}
test('the two actions work as one atomic local or semantic sequence',()=>{
  for(const action of [null,{basis:'action',signal:'neutral',steps:[
    {basis:'action',signal:'neutral',meaning:{actor:'character',mode:'action',operation:'remove-upper'}},remove]}]){
    const s=session(),plan=run(s,'脱下上衣；把示例角色的裤子脱了',action);
    assert.ok(plan);assert.equal(plan.events.length,2);assert.equal(s.settings.outfit,'underwear');
  }
});
test('accepted natural requests and direct preparation share the underwear mapping',()=>{
  const s=session();assert.ok(run(s,'脱下上衣'));assert.ok(run(s,'',remove));assert.equal(s.settings.outfit,'underwear');
  const other=session();assert.ok(run(other,'脱下上衣'));
  const event=other.prepare('direct',remove,{...other.versions},P);assert.ok(event);assert.equal(event.settings.outfit,'underwear');
});
test('existing body reactions persist instead of silently returning to normal',()=>{
  const s=session();assert.ok(run(s,'脱下上衣'));assert.ok(run(s,'',{basis:'present',signal:'explicit'}));
  assert.equal(s.body.arousal,'aroused');assert.ok(run(s,'脱下裤子'));
  assert.equal(s.settings.outfit,'underwear');assert.equal(s.body.arousal,'aroused');
});
test('full clothing, already underwear and unsupported wet or shoe artwork remain unchanged',()=>{
  const full=session(),bare=session('underwear');
  for(const s of [full,bare]){const before=s.view();assert.equal(run(s,'脱下裤子'),null);assert.deepEqual(s.view(),before);}
  for(const patch of [{wear:'shirtless',shoes:true},{outfitSubstates:{work:{standing:P.substates['standing:work'].find(r=>r.wear==='shirtless'&&r.bodyKind==='wet').id}}}]){
    const s=session();assert.notEqual(s.manual(patch,P),false);const before=s.view();
    assert.equal(run(s,'脱下裤子'),null);assert.deepEqual(s.view(),before);
  }
});
test('locks, private artwork permissions and semantic conflicts cannot bypass validation',()=>{
  for(const patch of [{lock:'outfit'},{lock:'body'},{adultMode:false}]){
    const s=session();assert.ok(run(s,'脱下上衣'));if(patch.adultMode===false)s.sync({...s.settings,adultMode:false},P);else s.manual(patch,P);
    const before=s.view();assert.equal(run(s,'',remove),null);assert.deepEqual(s.view(),before);
  }
  const s=session();assert.ok(run(s,'脱下上衣'));const before=s.view();
  for(const extra of [{outfit:'zenra'},{location:'bath'},{pose:'sitting'},{arousal:'aroused'}]){
    assert.equal(run(s,'',{...remove,...extra}),null);assert.deepEqual(s.view(),before);
  }
});
test('negated, quoted, future and other actors actions remain inert after removing the shirt',()=>{
  const s=session();assert.ok(run(s,'脱下上衣'));const before=s.view();
  for(const input of ['不要脱裤子','明天脱裤子','“脱裤子”','脱下我的裤子']){
    run(s,input);assert.deepEqual(s.view(),before);
  }
  assert.equal(run(s,'',{...remove,meaning:{...remove.meaning,mode:'noncurrent'}}),null);assert.deepEqual(s.view(),before);
});
test('failure in a later step never commits the preceding shirt or trousers changes',()=>{
  const s=session(),before=s.view();assert.equal(run(s,'脱下上衣；脱下裤子；继续脱裤子'),null);
  assert.deepEqual(s.view(),before);assert.equal(s.pending.size,0);
});
for(const surface of ['desktop','scene'])test(`${surface}: manual clothing changes clear the old failure and feed the next pants request`,()=>{
  const s=session('work','standing',surface);
  assert.equal(run(s,'脱下裤子'),null);
  assert.equal(s.lastPreparation.reason,'unsupported-clothing');
  assert.notEqual(s.manual({wear:'shirtless'},P),false);
  assert.equal(s.lastPreparation,null);
  assert.notEqual(s.manual({pose:'sitting'},P),false);
  s.sync({...S.defaults().settings,adultMode:true},P);
  assert.equal(s.context(P).wear,'shirtless');
  assert.equal(s.settings.pose,'sitting');
  assert.ok(run(s,'继续脱裤子'));
  assert.equal(s.settings.outfit,'underwear');
});
test('rejected manual changes retain the failure diagnostic',()=>{
  const s=session();assert.equal(run(s,'脱下裤子'),null);
  const before=s.lastPreparation;
  assert.equal(s.manual({lock:'invalid'},P),false);
  assert.deepEqual(s.lastPreparation,before);
  s.manual({lock:'outfit'},P);assert.equal(s.lastPreparation,null);
  assert.equal(run(s,'脱下裤子'),null);
  s.manual({unlock:'outfit'},P);assert.equal(s.lastPreparation,null);
});
