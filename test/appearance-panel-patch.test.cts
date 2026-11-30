// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js');
const {CharacterSession}=require('../dist/runtime/character-state.cjs');
const presets=require('../dist/runtime/resource-presets.cjs');

for(const surface of ['desktop','scene'])test(`${surface}: applying helmet changes leaves chat clothing and body control unlocked`,()=>{
  const initial={...S.defaults().settings,outfit:'work',pose:'standing',adultMode:true,headwear:'none',helmet:false};
  const session=new CharacterSession(initial,'work','standing',surface);
  let current=initial;
  for(const headwear of ['helmet','none']){
    const selected=structuredClone({...current,headwear,helmet:headwear==='helmet'});
    const patch=C.appearancePatch(current,selected);
    assert.ok(Object.keys(patch).every(k=>k==='headwear'));
    session.manual(patch,presets);current=S.validateSettings(patch,current);
    assert.deepEqual(session.locks,{outfit:false,pose:false,body:false,location:false});
  }
  const event=session.prepareTurn('shirtless',{signal:'neutral',basis:'instruction',wear:'shirtless',substate:'脱上衣'},{...session.versions},presets);
  assert.ok(event);assert.equal(event.wear,'shirtless');
});

test('applying a nested body selection leaves locks unchanged until explicitly locked',()=>{
  const initial={...S.defaults().settings,outfit:'work',pose:'standing',adultMode:true};
  assert.deepEqual(C.appearancePatch(initial,structuredClone(initial)),{});
  const session=new CharacterSession(initial,'work','standing','desktop');
  const selected={...initial,outfitSubstates:{work:{standing:'original'}}};
  const patch=C.appearancePatch(initial,selected);
  assert.deepEqual(Object.keys(patch),['outfitSubstates']);session.manual(patch,presets);
  assert.equal(session.locks.body,false);assert.equal(session.locks.outfit,false);assert.equal(session.locks.pose,false);
  session.manual({lock:'body'},presets);assert.equal(session.locks.body,true);
  session.manual({unlock:'all'},presets);assert.equal(session.locks.body,false);
});
