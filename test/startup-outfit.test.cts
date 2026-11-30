// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../dist/runtime/state.cjs');
const Appearance=require('../dist/runtime/composition.js');
const noon=new Date(2026,9,29,12).getTime(),hour=3600000;

test('startup resets clothing recipes and the legacy flag while preserving history and other preferences',()=>{
  for(const outfit of Object.keys(Appearance.outfitNames)){
    const s=S.defaults(noon);
    s.settings=S.validateSettings({outfit,adultMode:true,headwear:'none',pose:'sitting',height:450},s.settings);
    s.settings.adultAuto=true;s.history=[{role:'user',content:'keep my history'}];
    const before=structuredClone(s);
    assert.equal(S.normalize(s,noon).settings.outfit,outfit);
    assert.equal(S.startSession(s),s);
    assert.equal(s.settings.outfit,'work');assert.equal(s.settings.adultAuto,false);
    // Session startup also resets transient recipes to original art. Verify the
    // reset explicitly rather than comparing it with the obsolete empty map.
    assert.equal(s.settings.outfitSubstates.work.standing,'original');
    assert.ok(Object.values(s.settings.outfitSubstates).every(poses=>Object.values(poses).every(mode=>mode==='original')));
    const {outfitSubstates:afterRecipes,...afterSettings}=s.settings;
    const {outfitSubstates:beforeRecipes,...beforeSettings}=before.settings;
    assert.deepEqual(afterSettings,{...beforeSettings,outfit:'work',adultAuto:false,mode:'original',expression:'auto'});
    assert.deepEqual({...s,settings:undefined},{...before,settings:undefined});
  }
});

test('legacy automatic half-nude cannot be re-enabled or loaded',()=>{
  for(const adultMode of [false,true]){
    const s=S.defaults(noon);s.settings.adultMode=adultMode;s.settings.adultAuto=true;
    assert.equal(S.normalize(s,noon).settings.adultAuto,false);
    assert.equal(S.validateSettings({adultAuto:true},s.settings).adultAuto,false);
  }
});

test('rest, wake, seated conversation and scheduled sleep preserve every manual outfit',()=>{
  for(const outfit of Object.keys(Appearance.outfitNames)){
    const s=S.defaults(noon);
    s.settings=S.validateSettings({adultMode:true,outfit,autoSleep:false},s.settings);
    // Even a stale in-memory flag must not trigger a clothing change.
    s.settings.adultAuto=true;
    for(const action of ['rest','rest','rest','sitChat','schedule']){
      S.interact(s,action,noon);assert.equal(s.settings.outfit,outfit,action+': '+outfit);
    }
    s.settings.autoSleep=true;s.settings.sleepStart=13;s.settings.sleepEnd=14;
    for(const time of [noon+hour,noon+2*hour,noon+3*hour]){
      S.advance(s,time);assert.equal(s.settings.outfit,outfit);
    }
  }
});

test('adult-mode safety fallback remains while ordinary clothing stays manual',()=>{
  for(const outfit of Object.keys(Appearance.outfitNames)){
    const s=S.defaults(noon);s.settings=S.validateSettings({adultMode:true,outfit},s.settings);
    const expected=Appearance.restricted({outfit})?'work':outfit;
    assert.equal(S.validateSettings({adultMode:false},s.settings).outfit,expected);
    s.settings.adultMode=false;
    assert.equal(S.normalize(s,noon).settings.outfit,expected);
  }
});
