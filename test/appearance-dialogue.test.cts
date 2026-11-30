// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js'),States=require('../dist/runtime/substate-catalog.cjs');
const P=require('../dist/runtime/resource-presets.cjs'),{CharacterSession,approved}=require('../dist/runtime/character-state.cjs');
const {reply}=require('../dist/runtime/appearance-dialogue.cjs');

test('startup clears saved transient recipes for every outfit and pose without deleting records',()=>{
  const state=S.defaults();state.settings=S.validateSettings({adultMode:true,outfit:'casual',mode:'custom',expression:'shy',outfitSubstates:{work:{standing:approved['standing:work'].aroused.id},casual:{standing:approved['standing:casual'].aroused.id}}},state.settings);
  state.history=[{role:'user',content:'保留我'}];S.startSession(state);
  assert.equal(state.settings.outfit,C.defaults.outfit);assert.equal(state.settings.mode,'original');assert.equal(state.settings.expression,'auto');
  for(const poses of Object.values(state.settings.outfitSubstates))for(const id of Object.values(poses))assert.equal(id,'original');
  assert.equal(States.current(P,state.settings).traits.arousal,'normal');assert.equal(state.history[0].content,'保留我');
});

for(const surface of ['desktop','scene'])test(surface+': manual special state then reset changes the visible recipe and saved baseline',()=>{
  const session=new CharacterSession({...S.defaults().settings,adultMode:true},'home','standing',surface);
  const patch={outfitSubstates:{work:{standing:approved['standing:work'].aroused.id}}};
  const before=session.view();session.manual(patch,P);assert.equal(session.body.arousal,'aroused');
  assert.match(reply(before,session.view(),patch,P).text,/反应/);
  const special=session.view();session.manual({resetBody:true},P);
  assert.equal(session.body.arousal,'normal');assert.equal(C.activeSubstate(P,session.settings),'original');assert.equal(session.baseline(),'original');
  assert.match(reply(special,session.view(),{resetBody:true},P).text,/恢复平常/);
  assert.ok(Object.values(session.locks).every(v=>!v));
});

test('manual feedback follows committed clothing, pose, location and equipment, and ignores no-ops',()=>{
  const session=new CharacterSession(S.defaults().settings,'work','standing','scene');
  for(const [patch,pattern] of [[{pose:'sitting'},/坐/],[{outfit:'casual'},/换好了/],[{location:'home'},/到家/],[{headwear:'none'},/摘掉/],[{lock:'body'},/保持/],[{unlock:'all'},/放松/]]){
    const before=session.view();session.manual(patch,P);assert.match(reply(before,session.view(),patch,P).text,pattern);
  }
  assert.equal(reply(session.view(),session.view(),{pose:'sitting'},P),null);
});
