// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const C=require('../dist/runtime/composition.js'),S=require('../dist/runtime/state.cjs'),D=require('../dist/runtime/dialogue.cjs');
const {clothingMenu}=require('../dist/runtime/appearance-menu.cjs'),{Workshop}=require('../tools/legacy-workshop.cts');
const manifest=require('../assets/manifest.json'),catalog=require('../assets/layered/catalog.json');
const outfits={exposed:'全裸外露',underwear:'内裤'};

test('additional outfits use exact existing body sources in all four poses',()=>{
  const poses={standing:'站立',sitting:'盘腿坐','back-standing':'背影','back-sitting':'背对盘腿坐'};
  for(const [outfit,label] of Object.entries(outfits))for(const [pose,name] of Object.entries(poses)){
    assert.equal(C.outfitNames[outfit],label);
    const row=catalog.assets.find(a=>a.source===`文次_身体_${name}_${label}.png`);
    assert.equal(row.outfit,outfit);assert.equal(row.restricted,true);
    const settings=S.validateSettings({adultMode:true,outfit,pose,waist:'backpack',shoes:true});
    const bundle=C.resolve(manifest,settings);
    assert.equal(bundle.pose,pose);assert.equal(bundle.settings.outfit,outfit);
    assert.equal(bundle.body,row.id);assert.deepEqual(bundle.ids,[row.id]);
    assert.equal(manifest.composition.assets[row.id].restricted,true);
    assert.equal(S.normalize({settings}).settings.outfit,outfit);
    assert.equal(S.normalize({settings}).settings.pose,pose);
    assert.equal(S.startSession(S.normalize({settings})).settings.outfit,'work');
    assert.equal(S.validateSettings({adultMode:false},settings).outfit,'work');
    assert.equal(C.resolve(manifest,{...settings,adultMode:false}).settings.outfit,'work');
    assert.equal(S.normalize({settings:{...settings,adultMode:false}}).settings.outfit,'work');
    const response=D.part({settings,dialogueCursor:{}},'hand',pose);
    assert.equal(response.outfit,outfit);assert.equal(response.scene,outfit==='exposed'?'bath':'home');
    assert.ok(response.text);
  }
});

test('additional outfits are peer menu entries and retain workshop privacy',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-outfits-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const store=new Workshop(dir,manifest);
  for(const [outfit,label] of Object.entries(outfits)){
    let settings=S.validateSettings({adultMode:true,outfit:'work'});
    const menu=()=>clothingMenu(settings,{entries:{},substates:{}},p=>{settings=S.validateSettings(p,settings);},()=>{});
    assert.equal(menu().find(i=>i.label===label).enabled,true);
    assert.equal(menu().find(i=>i.label===label).submenu.length,4);
    for(const pose of Object.keys(C.poseNames)){
      menu().find(i=>i.label===label).submenu.find(i=>i.label===C.poseNames[pose]).submenu[0].click();
      assert.equal(settings.outfit,outfit);assert.equal(settings.pose,pose);
      const project=store.presetTemplate(outfit,pose);
      assert.equal(store.validatePreset(outfit,pose,project).restricted,true);
      project.restricted=false;assert.equal(store.validate(project).restricted,true);
    }
    settings=S.validateSettings({adultMode:false},settings);
    assert.equal(menu().find(i=>i.label===label).enabled,false);
  }
});
