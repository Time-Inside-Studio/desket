// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js'),States=require('../dist/runtime/substate-catalog.cjs'),presets=require('../dist/runtime/resource-presets.cjs');
const {CharacterSession}=require('../dist/runtime/character-state.cjs'),{Companion}=require('../dist/runtime/companion-runtime.cjs');
function session(surface='desktop'){return new CharacterSession({...S.defaults().settings,outfit:'work',pose:'standing',adultMode:true},'home','standing',surface);}
function run(s,input,action=null){const p=s.prepareTurn('turn-'+s.revision,action,{...s.versions},presets,s.epoch,input);if(p){assert.ok(s.validatePlan(p.events,presets));for(const e of p.events)assert.ok(s.commit(e.id,e.revision));}return p;}

for(const surface of ['desktop','scene'])test(surface+': removing and restoring the upper garment preserves outfit and location',()=>{
  const s=session(surface);assert.ok(run(s,'脱下示例角色的上衣'));assert.equal(C.wearing(presets,s.settings),'shirtless');assert.equal(s.settings.outfit,'work');assert.equal(s.location,'home');
  assert.ok(run(s,'穿回上衣'));assert.equal(C.wearing(presets,s.settings),'full');
});
test('missing trouser-only artwork is diagnosed and never replaced with an open zipper or a nude outfit',()=>{
  for(const input of ['脱下示例角色的裤子','拉下他的裤子','把示例角色的裤子脱了']){
    const s=session(),before=s.view();assert.equal(run(s,input,{signal:'neutral',basis:'action',outfit:'zenra'}),null);
    assert.equal(s.lastPreparation.reason,'unsupported-clothing');assert.equal(s.lastPreparation.recognized,true);assert.deepEqual(s.view(),before);assert.equal(s.pending.size,0);
  }
  const s=session();assert.equal(s.prepareTurn('request',{signal:'neutral',basis:'instruction',outfit:'zenra'},{...s.versions},presets,s.epoch,'','可以脱掉裤子吗'),null);
  assert.equal(s.lastPreparation.reason,'unsupported-clothing');
  assert.ok(run(session(),'拉下他的裤子拉链'));
});
test('quoted, negated, future and other actors clothing actions stay inert',()=>{
  const rows=States.available(presets,session().settings);
  for(const input of ['不要脱下示例角色的上衣','没有脱下示例角色的上衣','明天脱下示例角色的上衣','“脱下示例角色的上衣”','脱下我的上衣','脱下示例角色B的裤子','让示例角色脱下上衣','可以脱下上衣吗','脱上衣吗','脱上衣么'])assert.deepEqual(States.actions(input,rows),[],input);
  for(const input of ['以后再脱裤子','不要脱裤子','“脱裤子”','脱下我的裤子'])assert.equal(States.clothingRequest(input),null,input);
});
test('a later failure rolls back all earlier steps; long action chains never partially execute',()=>{
  for(const input of ['脱下上衣；脱下裤子；继续脱裤子',Array(17).fill('拉下裤链').join('；')]){
    const s=session(),before=s.view();assert.equal(run(s,input),null);assert.deepEqual(s.view(),before);assert.equal(s.pending.size,0);assert.ok(s.lastPreparation.recognized);
  }
});
test('noncurrent planner envelopes and overlong planner chains cannot smuggle active steps',()=>{
  const step={signal:'neutral',basis:'action',substate:'张开（正常）'},s=session(),before=s.view();
  assert.equal(run(s,'',{signal:'neutral',basis:'noncurrent',steps:[step]}),null);assert.equal(s.lastPreparation.reason,'noncurrent');
  assert.equal(run(s,'',{signal:'neutral',basis:'action',steps:Array(17).fill(step)}),null);assert.equal(s.lastPreparation.reason,'too-many-actions');assert.deepEqual(s.view(),before);
});
test('a named substate after an outfit change resolves in the new scope',()=>{
  const s=session();assert.ok(run(s,'换上私服；切换到脱上衣'));assert.equal(s.settings.outfit,'casual');assert.equal(C.wearing(presets,s.settings),'shirtless');
});

for(const surface of ['desktop','scene'])test(surface+': returning to an outfit uses its normal recipe rather than its remembered shirtless substate',()=>{
  const s=session(surface);assert.ok(run(s,'脱下示例角色的上衣'));assert.ok(run(s,'拉下裤链，并让他勃起'));
  const remembered=C.activeSubstate(presets,s.settings);
  s.manual({outfit:'casual'},presets);s.manual({resetBody:true},presets);
  assert.equal(s.settings.outfitSubstates.work.standing,remembered);
  assert.ok(run(s,'换回工作服'));
  assert.equal(C.wearing(presets,s.settings),'full');assert.equal(C.activeSubstate(presets,s.settings),'original');assert.equal(s.body.arousal,'normal');
});

test('explicit normal recovery leaves a manually selected normal variant for the canonical normal recipe',()=>{
  const s=session(),row=States.available(presets,s.settings).find(r=>r.id!=='original'&&r.traits.wear==='full'&&r.traits.arousal==='normal'&&r.traits.surface==='dry'&&r.traits.opening==='closed');
  assert.ok(row);s.manual({outfitSubstates:{work:{standing:row.id}}},presets);
  assert.ok(run(s,'恢复常态'));assert.equal(C.activeSubstate(presets,s.settings),'original');
});
test('redundant locked dimensions are accepted, but real clothing changes stay locked',()=>{
  const s=session();s.manual({outfit:'work',pose:'standing'},presets);s.manual({lock:'outfit'},presets);s.manual({lock:'pose'},presets);
  const e=s.prepare('same',{signal:'neutral',basis:'instruction',outfit:'work',pose:'standing',substate:'张开（正常）'},{...s.versions},presets);assert.ok(e);
  assert.equal(s.prepare('different',{signal:'neutral',basis:'instruction',outfit:'casual',substate:'original'},{...s.versions},presets),null);assert.equal(s.lastPreparation.reason,'locked-outfit');
});
test('named targets honor location and body control and reject contradictory attributes',()=>{
  const s=session();s.manual({pause:true},presets);
  let e=s.prepare('resume',{signal:'neutral',basis:'instruction',control:'resume',location:'break',substate:'张开（正常）'},{...s.versions},presets);assert.ok(e);assert.equal(e.locks.body,false);assert.equal(e.location,'break');
  assert.equal(s.prepare('conflict',{signal:'neutral',basis:'instruction',control:'resume',substate:'脱上衣',wear:'full'},{...s.versions},presets),null);assert.equal(s.lastPreparation.reason,'conflicting-traits');
  s.manual({unlock:'all'},presets);s.manual({location:'home'},presets);s.manual({lock:'location'},presets);
  assert.equal(s.prepare('location',{signal:'neutral',basis:'instruction',location:'break',substate:'original'},{...s.versions},presets),null);assert.equal(s.lastPreparation.reason,'locked-location');
});
test('an explicit recovery before closing preserves a normal final state',()=>{
  const s=session();assert.ok(run(s,'拉下裤链，并让他勃起'));assert.ok(run(s,'让示例角色释放完后，拉上裤链'));assert.equal(s.body.arousal,'normal');assert.equal(States.current(presets,s.settings).traits.opening,'closed');
});
test('planner failure does not lose local actions, and unsupported actions never publish model completion text',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-transition-'));
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false},reply:async()=>''});t.after(()=>{c.stop();fs.rmSync(root,{recursive:true,force:true});});
  c.planTurn=async options=>{options.onMoodDiagnostic({reason:'planner-failed',fallback:true,error:'timeout'});return null;};
  async function turn(input,preflight=async()=>true){
    const s=session();let calls=0;
    const result=await c.generateTurn({text:input,currentInput:{dialogue:'',action:input},stats:{settings:s.settings},appearanceContext:s.context(presets),prepareAppearance:a=>s.prepareTurn('turn',a,{...s.versions},presets,s.epoch,input),getAppearanceDiagnostic:()=>s.lastPreparation,preflightAppearance:preflight,discardAppearance:()=>s.pending.clear()},async()=>{calls++;return {text:'已经完成换装。'};});
    return {result,s,calls};
  }
  const supported=await turn('脱下示例角色的上衣');assert.ok(supported.result.appearanceEvent);assert.equal(supported.result.appearanceEvent.wear,'shirtless');assert.equal(supported.calls,1);
  const unsupported=await turn('脱下示例角色的裤子');assert.equal(unsupported.result.appearanceEvent,null);assert.equal(unsupported.result.appearanceOutcome.reason,'unsupported-clothing');assert.match(unsupported.result.appearanceNotice,/没有单独/);assert.doesNotMatch(unsupported.result.text,/已经完成/);assert.equal(unsupported.calls,0);
  const unloaded=await turn('脱下上衣',async()=>false);assert.equal(unloaded.result.appearanceEvent,null);assert.equal(unloaded.result.appearanceOutcome.reason,'asset-load-failed');assert.equal(unloaded.s.pending.size,0);assert.equal(unloaded.calls,0);
  const unrelated=await turn('抱住他');assert.equal(unrelated.result.appearanceEvent,null);assert.equal(unrelated.calls,1);assert.equal(unrelated.result.appearanceNotice,'');
});
test('disabled automatic appearance keeps mood planning small and reports an unexecuted clothing request',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-disabled-'));
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false},reply:async()=>''});t.after(()=>{c.stop();fs.rmSync(root,{recursive:true,force:true});});
  const s=session();s.settings.sceneAutoBody=false;const context=s.context(presets);
  assert.deepEqual(context.substateCandidates,[]);
  c.planTurn=async options=>{assert.equal(options.appearanceContext,undefined);options.onMoodDiagnostic({reason:'disabled',fallback:true});return null;};
  const result=await c.generateTurn({text:'可以脱掉上衣吗',stats:{settings:s.settings},appearanceContext:context,prepareAppearance:a=>s.prepareTurn('turn',a,{...s.versions},presets,s.epoch,'','可以脱掉上衣吗'),getAppearanceDiagnostic:()=>s.lastPreparation},async()=>{throw Error('must not generate false clothing completion');});
  assert.equal(result.appearanceEvent,null);assert.match(result.appearanceNotice,/已关闭/);
});
