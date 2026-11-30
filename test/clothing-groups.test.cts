// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const C=require('../dist/runtime/composition.js'),S=require('../dist/runtime/state.cjs'),{CharacterSession}=require('../dist/runtime/character-state.cjs');
const builtins=require('../dist/runtime/resource-presets.cjs'),manifest=require('../assets/manifest.json'),catalog=require('../assets/layered/catalog.json');
const {Workshop}=require('../tools/legacy-workshop.cts'),D=require('../dist/runtime/dialogue.cjs');
const sources=new Map(catalog.assets.map(a=>[a.id,a]));
const make=(outfit='work',pose='standing',shoes=false)=>new CharacterSession({...S.defaults().settings,outfit,pose,shoes,adultMode:true},'work',pose);
function step(s,action,edits=builtins){const e=s.prepare('turn',{signal:'neutral',basis:'instruction',...action},{...s.versions},edits);if(e){assert.ok(s.validateEvent(e,edits));assert.ok(s.commit(e.id,e.revision));}return e;}
test('full dress and shirt removal keep their family, pants, footwear and pose in every supported view',async()=>{
  for(const outfit of ['work','casual'])for(const pose of Object.keys(C.poseNames))for(const shoes of [false,true]){
    const s=make(outfit,pose,shoes);assert.ok(step(s,{wear:'shirtless'}));assert.equal(s.settings.outfit,outfit);assert.equal(s.settings.pose,pose);assert.equal(s.location,'work');assert.equal(C.wearing(builtins,s.settings),'shirtless');
    const rig=new C.Rig(manifest,async file=>({file}));await rig.update({settings:{...s.settings,headwear:'helmet'},appearanceEdits:builtins});assert.ok(rig.bundle.edit);
    const body=rig.bundle.edit.states[0].layers.find(l=>l.slot==='body'),source=sources.get(body.frames[0]);assert.equal(body.follow,false);assert.equal(source.pose,pose);assert.equal(source.outfit,outfit==='work'?'hanra':'casual');assert.equal(source.source.endsWith('_鞋.png'),shoes);
    const layers=C.editLayers(rig.bundle.edit,rig.bundle);if(outfit==='work')assert.ok(layers.some(l=>l.slot==='headwear'&&l.frames[0]===manifest.composition.poses[pose].headwear.helmet));
    assert.ok(step(s,{wear:'full'}));assert.equal(C.wearing(builtins,s.settings),'full');assert.equal(s.settings.outfit,outfit);
  }
});
test('body reactions, recovery, pause and scene exit preserve completed shirt removal',()=>{
  const s=make();step(s,{wear:'shirtless'});step(s,{signal:'explicit',basis:'present'});assert.equal(s.body.arousal,'aroused');assert.equal(C.wearing(builtins,s.settings),'shirtless');
  step(s,{signal:'ended',basis:'present'});assert.equal(s.body.arousal,'normal');assert.equal(C.wearing(builtins,s.settings),'shirtless');
  step(s,{signal:'explicit',basis:'present'});s.manual({pause:true},builtins);assert.equal(s.body.arousal,'normal');assert.equal(C.wearing(builtins,s.settings),'shirtless');
  s.manual({unlock:'all'},builtins);step(s,{pose:'sitting'});assert.equal(C.wearing(builtins,s.settings),'shirtless');assert.equal(C.wearing(builtins,{...s.settings,outfitSubstates:s.baselines}),'shirtless');const exit=s.exit();assert.equal(exit.pose,'sitting');assert.equal(exit.outfit,'work');assert.equal(C.wearing(builtins,{...s.settings,...exit}),'shirtless');
  const manual=make('casual');step(manual,{wear:'shirtless'});manual.manual({pose:'back-sitting'},builtins);assert.equal(C.wearing(builtins,manual.settings),'shirtless');assert.equal(C.wearing(builtins,{...manual.settings,outfitSubstates:manual.baselines}),'shirtless');
});
test('audited casual reactions do not put a casual shirt back on or exchange trousers',()=>{
  const s=make('casual');step(s,{wear:'shirtless'});step(s,{signal:'explicit',basis:'present'});assert.equal(s.body.arousal,'aroused');assert.equal(s.settings.outfit,'casual');assert.equal(C.wearing(builtins,s.settings),'shirtless');
  assert.deepEqual(s.context(builtins).wearCandidates.casual.standing,['full','shirtless']);assert.equal(s.context(builtins).candidates.hanra,undefined);
});
test('manual choices, privacy, missing recipes and altered personal artwork retain authority',()=>{
  const s=make();s.manual({outfit:'work'},builtins);s.manual({lock:'outfit'},builtins);step(s,{wear:'shirtless'});assert.equal(C.wearing(builtins,s.settings),'full');s.manual({unlock:'all'},builtins);
  const edited=structuredClone(builtins),items=edited.substates['standing:work'].filter(i=>i.wear==='shirtless'&&i.bodyKind==='normal');for(const item of items)edited.entries['standing:work:'+item.id].states[0].layers[0].x+=10;
  assert.equal(step(s,{wear:'shirtless'},edited),null);
  const missing=structuredClone(builtins);missing.substates['standing:work']=missing.substates['standing:work'].filter(i=>i.wear!=='shirtless');assert.equal(step(s,{wear:'shirtless'},missing),null);
  s.sync({...s.settings,adultMode:false},builtins);assert.equal(step(s,{wear:'shirtless'}),null);
  s.sync({...s.settings,adultMode:true},builtins);step(s,{wear:'shirtless'});s.sync({...s.settings,adultMode:false},builtins);assert.equal(C.wearing(builtins,s.settings),'full');
});
test('renamed personal states retain classification, old half-naked saves and artwork remain accessible',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-clothing-groups-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const w=new Workshop(root,manifest,null,builtins);assert.equal(w.presetError,'');
  const item=w.listSubstates('casual').find(s=>s.wear==='shirtless'&&s.bodyKind==='normal'&&!s.shoes);w.renameSubstate('casual','standing',item.id,'我的私服脱上衣');
  const reloaded=new Workshop(root,manifest,null,builtins),settings={...make('casual').settings,outfitSubstates:{casual:{standing:item.id}}};assert.equal(C.wearing(reloaded.appearanceEdits,settings),'shirtless');assert.ok(C.appearanceOptions(reloaded.appearanceEdits,'casual').some(s=>s.name==='我的私服脱上衣'));
  assert.ok(w.loadPreset('hanra','standing').project);assert.equal(C.clothingOptions().some(([id])=>id==='hanra'),false);assert.ok(C.clothingOptions({outfit:'hanra'}).some(([id,name])=>id==='hanra'&&name.includes('旧分类')));
});
test('click feedback reads shirtless state without changing the working location or clothing family',()=>{
  const s=make();step(s,{wear:'shirtless'});const stats=s.effective(S.defaults());assert.equal(stats.settings.wear,'shirtless');const result=D.partBank(stats,'torso');assert.equal(result.outfit,'work');assert.equal(result.scene,'work');assert.match(result.key,/hanra/);
});
test('new bundled clothing states never invalidate an old wardrobe already holding 32 personal states',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-wardrobe-upgrade-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const old=new Workshop(root,manifest,null),personal=Array.from({length:32},(_,i)=>({id:require('node:crypto').randomUUID(),name:'个人搭配 '+i}));
  fs.writeFileSync(old.presetFile,JSON.stringify({version:3,entries:{},substates:{'standing:work':personal},assetPrivacy:{}}));
  const upgraded=new Workshop(root,manifest,null,builtins);assert.equal(upgraded.presetFatal,false);assert.equal(upgraded.presetError,'');assert.equal(upgraded.personalSubstateCount('standing:work'),32);
  for(const item of personal)assert.ok(upgraded.listSubstates('work').some(s=>s.id===item.id&&s.name===item.name));
  assert.throws(()=>upgraded.createSubstate('work','standing','超出上限'),/32/);assert.ok(upgraded.listSubstates('work').some(s=>s.wear==='shirtless'));
});
test('clothing menu ends at normal or shirtless; body states stay in a separate menu',()=>{
  const {clothingMenu}=require('../dist/runtime/appearance-menu.cjs'),s=make();
  step(s,{signal:'explicit',basis:'present'});assert.equal(s.body.arousal,'aroused');
  let patch;const menu=()=>clothingMenu(s.settings,builtins,p=>{patch=p;assert.notEqual(s.manual(p,builtins),false);},()=>{});
  for(const outfit of ['工作服','私服'])for(const pose of menu().find(m=>m.label===outfit).submenu)assert.deepEqual(pose.submenu.map(v=>v.label),['正常','脱上衣']);
  menu().find(m=>m.label==='工作服').submenu.find(m=>m.label==='正面站立').submenu.find(m=>m.label==='脱上衣').click();
  assert.equal(patch.wear,'shirtless');assert.equal(patch.outfitSubstates,undefined);assert.equal(C.wearing(builtins,s.settings),'shirtless');assert.equal(s.body.arousal,'aroused');assert.equal(s.locks.body,false);
  const body=menu().find(m=>m.label==='身体状态与个人搭配');assert.ok(body.submenu.some(m=>m.label.startsWith('勃起')));assert.ok(body.submenu.every(m=>!m.label.includes('脱上衣')));
  menu().find(m=>m.label==='工作服').submenu[0].submenu.find(m=>m.label==='正常').click();assert.equal(s.body.arousal,'aroused');assert.equal(C.wearing(builtins,s.settings),'full');
});
test('unsupported independent clothing selection is atomic and private assets remain gated',()=>{
  const s=make('casual');step(s,{signal:'explicit',basis:'present'});const before=s.view(),missing=structuredClone(builtins);missing.substates['standing:casual']=missing.substates['standing:casual'].filter(row=>row.wear!=='shirtless');assert.equal(s.manual({wear:'shirtless'},missing),false);assert.deepEqual(s.view(),{...before,epoch:before.epoch+1});
  const safe=make();safe.sync({...safe.settings,adultMode:false},builtins);const state=safe.view();assert.equal(safe.manual({wear:'shirtless'},builtins),false);assert.deepEqual(safe.view(),{...state,epoch:state.epoch+1});
  assert.deepEqual(C.wearOptions(builtins,s.settings).map(v=>v.name),['正常','脱上衣']);
});
