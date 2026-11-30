// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js'),P=require('../dist/runtime/resource-presets.cjs');
const {CharacterSession}=require('../dist/runtime/character-state.cjs');
function session(surface){return new CharacterSession({...S.defaults().settings,adultMode:true,autoSleep:false},'home','standing',surface);}
function plan(s,action){return s.prepareTurn('turn',action,{...s.versions},P,s.epoch);}
for(const surface of ['desktop','scene']){
  test(surface+': choosing clothes, wear, pose, body and location never enables any lock',()=>{
    const s=session(surface);
    for(const patch of [{outfit:'casual'},{wear:'shirtless'},{pose:'sitting'},
      {outfitSubstates:{casual:{sitting:'original'}}},{location:'break'}]){
      assert.notEqual(s.manual(patch,P),false);
      assert.deepEqual(s.locks,{outfit:false,pose:false,body:false,location:false});
    }
    const event=plan(s,{basis:'instruction',signal:'neutral',outfit:'work',pose:'standing',wear:'shirtless',location:'home'});
    assert.ok(event);assert.equal(event.settings.outfit,'work');assert.equal(event.wear,'shirtless');
  });
  test(surface+': each explicit lock preserves the current appearance and blocks only its dimension',()=>{
    for(const [key,action] of Object.entries({
      outfit:{outfit:'casual'},pose:{pose:'sitting'},body:{substate:'张开（正常）'},location:{location:'break'}
    })){
      const s=session(surface),before=structuredClone(s.settings),body={...s.body};
      assert.notEqual(s.manual({lock:key},P),false);
      assert.deepEqual(s.settings,before);assert.deepEqual(s.body,body);
      assert.deepEqual(Object.entries(s.locks).filter(([,v])=>v).map(([k])=>k),[key]);
      assert.equal(plan(s,{basis:'instruction',signal:'neutral',...action}),null);
      assert.equal(s.lastPreparation.reason,'locked-'+key);
      s.manual({unlock:key},P);assert.deepEqual(s.settings,before);
      assert.ok(plan(s,{basis:'instruction',signal:'neutral',...action}));
    }
  });
  test(surface+': manual changes preserve explicit locks and unlocking preserves selected clothing',()=>{
    const s=session(surface);s.manual({lock:'outfit'},P);s.manual({outfit:'casual',wear:'shirtless'},P);
    assert.equal(s.locks.outfit,true);assert.equal(C.wearing(P,s.settings),'shirtless');
    const selected=structuredClone(s.settings);s.manual({unlock:'all'},P);
    assert.deepEqual(s.settings,selected);assert.ok(Object.values(s.locks).every(v=>!v));
    assert.ok(plan(s,{basis:'instruction',signal:'neutral',wear:'full'}));
  });
  test(surface+': explicit locking invalidates pending changes and invalid lock names are rejected',()=>{
    const s=session(surface),event=s.prepare('pending',{basis:'instruction',signal:'neutral',outfit:'casual'},{...s.versions},P);
    assert.ok(event);s.manual({lock:'outfit'},P);
    assert.equal(s.commit(event.id,event.revision),false);assert.equal(s.settings.outfit,'work');
    const before=s.view();assert.equal(s.manual({lock:'bogus'},P),false);assert.deepEqual(s.view(),before);
  });
  test(surface+': restoring normal body does not lock it and preserves existing explicit locks',()=>{
    const s=session(surface);
    const enter=()=>{const e=s.prepare('aroused',{basis:'present',signal:'explicit'},{...s.versions},P);assert.ok(e);assert.ok(s.commit(e.id,e.revision));};
    enter();assert.equal(s.body.arousal,'aroused');s.manual({resetBody:true},P);
    assert.equal(s.body.arousal,'normal');assert.ok(Object.values(s.locks).every(v=>!v));
    enter();s.manual({lock:'body'},P);s.manual({resetBody:true},P);
    assert.equal(s.body.arousal,'normal');assert.equal(s.locks.body,true);
  });
}
