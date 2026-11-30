// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {CharacterSession,decode,approved}=require('../dist/runtime/character-state.cjs');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js');
const presets=require('../dist/runtime/resource-presets.cjs'),manifest=require('../assets/manifest.json');
function setup(surface='scene'){return new CharacterSession({...S.defaults().settings,outfit:'casual',pose:'standing',adultMode:true,autoSleep:false},'home','standing',surface);}
function prepare(s,signal,extra={}){return s.prepare(String(s.revision),{signal,basis:'present',...extra},{...s.versions},presets);}
function turn(s,signal,extra={}){const e=prepare(s,signal,extra);if(e){assert.equal(s.validateEvent(e,presets),true);assert.equal(s.commit(e.id,e.revision),true);}return e;}
test('switching animation mode updates an existing session while preserving its outfit',()=>{
  const s=setup('desktop'),settings={...S.defaults().settings,mode:'custom'},pending=prepare(s,'explicit');
  s.sync(settings,presets);assert.equal(s.settings.mode,'custom');assert.equal(s.settings.outfit,'casual');
  assert.equal(s.commit(pending.id,pending.revision),false);
  s.sync({...settings,mode:'original'},presets);assert.equal(s.settings.mode,'original');assert.equal(s.settings.outfit,'casual');
});
for(const surface of ['desktop','scene'])test(`${surface}: affection never accumulates; two intimate turns enter, neutral holds, cooling restores`,()=>{
  const s=setup(surface);for(let i=0;i<4;i++)turn(s,'affection');assert.equal(s.body.arousal,'normal');
  const pending=prepare(s,'intimate');assert.equal(s.warm,0);s.commit(pending.id,pending.revision);assert.equal(s.body.arousal,'normal');
  turn(s,'intimate');assert.equal(s.body.arousal,'aroused');assert.equal(C.activeSubstate(presets,s.settings),approved['standing:casual'].aroused.id);
  turn(s,'neutral');assert.equal(s.body.arousal,'aroused');turn(s,'cooling');assert.equal(s.body.arousal,'aroused');turn(s,'cooling');assert.equal(s.body.arousal,'normal');
});
test('explicit present enters once; noncurrent reports do nothing; ending restores',()=>{
  const s=setup();assert.equal(prepare(s,'explicit',{basis:'noncurrent'}),null);assert.equal(s.pending.size,0);
  const e=turn(s,'explicit');assert.equal(s.commit(e.id,e.revision),false);assert.equal(s.body.arousal,'aroused');turn(s,'ended');assert.equal(s.body.arousal,'normal');
});
test('real clothing actions preserve location and the latest complete body and pose on exit',()=>{
  const s=setup();turn(s,'neutral',{outfit:'work'});assert.equal(s.settings.outfit,'casual');
  turn(s,'neutral',{basis:'action',outfit:'work',pose:'sitting'});assert.equal(s.settings.outfit,'work');assert.equal(s.location,'home');
  turn(s,'explicit');const patch=s.exit();assert.equal(patch.outfit,'work');assert.equal(patch.pose,'sitting');assert.equal(patch.outfitSubstates.work.sitting,approved['sitting:work'].aroused.id);assert.equal(s.pending.size,0);
});
test('manual state stays selected, locks prevent stale updates and independent dimensions remain usable',()=>{
  const s=setup(),versions={...s.versions},e=prepare(s,'explicit');
  s.manual({outfit:'suit'},presets);assert.equal(s.commit(e.id,e.revision),false);
  const next=s.prepare('new',{signal:'explicit',basis:'present'},versions,presets);assert.equal(next.settings.outfit,'suit');assert.equal(next.body.arousal,'aroused');
  s.commit(next.id,next.revision);s.manual({pause:true},presets);turn(s,'explicit');assert.equal(s.body.arousal,'normal');
  turn(s,'neutral',{basis:'instruction',control:'resume'});turn(s,'explicit');assert.equal(s.body.arousal,'aroused');
});
test('material deletion, personal edits and disabled private assets cannot sneak through approved mappings',()=>{
  const s=setup(),edits=structuredClone(presets),recipe=approved['standing:casual'].aroused;
  const scope='standing:casual';edits.substates[scope]=edits.substates[scope].filter(v=>v.id!==recipe.id);
  assert.equal(s.target({arousal:'aroused',surface:'dry'},s.settings,edits),null);
  const changed=structuredClone(presets),key=scope+':'+recipe.id;changed.entries[key]||=structuredClone(changed.entries[scope]);changed.entries[key].states[0].layers[0].x=10;
  assert.equal(s.target({arousal:'aroused',surface:'dry'},s.settings,changed),null);
  assert.equal(s.target({arousal:'aroused',surface:'dry'},{...s.settings,adultMode:false},presets),null);
});
test('unsupported combinations preserve existing state instead of discarding wetness or changing clothes',()=>{
  const s=setup();turn(s,'explicit');turn(s,'neutral',{basis:'action',surface:'wet'});assert.deepEqual(s.body,{arousal:'aroused',surface:'dry'});
  turn(s,'ended');turn(s,'neutral',{basis:'action',outfit:'hanra',surface:'wet'});assert.equal(s.body.surface,'wet');turn(s,'explicit');assert.deepEqual(s.body,{arousal:'normal',surface:'wet'});
});
test('cancellation and disabling auto/private modes invalidate prepared events immediately',()=>{
  const s=setup();let e=prepare(s,'explicit');s.invalidate();assert.equal(s.commit(e.id,e.revision),false);
  turn(s,'explicit');s.sync({...s.settings,adultMode:false},presets);assert.equal(s.body.arousal,'normal');assert.equal(s.target({arousal:'aroused',surface:'dry'},s.settings,presets),null);
  s.sync({...s.settings,adultMode:true},presets);e=prepare(s,'explicit');s.sync({...s.settings,sceneAutoBody:false},presets);assert.equal(s.commit(e.id,e.revision),false);assert.equal(prepare(s,'explicit'),null);
});
test('cooling does not dry wet clothes; unsupported shoe recipes do not silently replace footwear',()=>{
  const s=setup();turn(s,'neutral',{basis:'action',outfit:'hanra',surface:'wet'});
  turn(s,'cooling');turn(s,'cooling');assert.equal(s.body.surface,'wet');
  turn(s,'ended');assert.equal(s.body.surface,'wet');turn(s,'neutral',{basis:'action',surface:'dry'});assert.equal(s.body.surface,'dry');
  s.manual({outfit:'casual',shoes:true},presets);turn(s,'explicit');assert.equal(s.settings.shoes,true);assert.equal(s.body.arousal,'normal');
});
test('manual custom baseline returns exactly and malformed planner fields are rejected independently',()=>{
  const s=setup(),id=approved['standing:casual'].sweaty.id;
  s.manual({outfitSubstates:{casual:{standing:id}}},presets);assert.equal(C.activeSubstate(presets,s.settings),id);
  s.manual({unlock:'body'},presets);turn(s,'explicit');turn(s,'ended');assert.equal(C.activeSubstate(presets,s.settings),id);
  assert.throws(()=>decode({signal:'whatever',basis:'present'}));assert.throws(()=>decode({signal:'explicit',basis:'present',outfit:'unknown'}));assert.equal(decode(undefined),null);
});
test('all automatic recipes contain complete source assets and fit their own outfit/pose',()=>{
  let count=0;
  for(const [scope,recipes] of Object.entries(approved))for(const [kind,recipe] of Object.entries(recipes)){
    const [pose,outfit]=scope.split(':'),project=presets.entries[C.editKey(outfit,pose,recipe.id)]||presets.entries[C.editKey(outfit,pose)];
    assert.ok(manifest.composition.poses[pose].bodies[outfit]);assert.ok(project.states[0].layers.some(l=>l.slot==='body'));
    for(const layer of project.states[0].layers)for(const id of layer.frames){assert.ok(manifest.composition.assets[id],scope+'/'+kind+'/'+id);assert.ok(fs.existsSync(path.join(__dirname,'../assets',manifest.composition.assets[id].file)));}
    count++;
  }
  assert.ok(count>20);assert.ok(approved['standing:work'].aroused);assert.ok(approved['sitting:casual'].aroused);
});
