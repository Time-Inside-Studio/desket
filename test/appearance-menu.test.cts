// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {clothingMenu}=require('../dist/runtime/appearance-menu.cjs'),S=require('../dist/runtime/state.cjs');
const a='a'.repeat(36),b='b'.repeat(36);
const edits={entries:{},substates:{'standing:towel':[{id:a,name:'雨后毛巾'}],'sitting:towel':[{id:b,name:'休息搭配'}]}};
const find=(items,name)=>items.find(i=>i.label===name),pose=(items,outfit,name)=>find(find(items,outfit).submenu,name).submenu;
test('native menu is outfit then supported pose then normal or custom substate',()=>{
  let settings=S.validateSettings({outfit:'work',outfitSubstates:{towel:{sitting:b}},mode:'custom'}),opened=false,woken=0;const apply=p=>{settings=S.validateSettings(p,settings);};
  let items=clothingMenu(settings,edits,apply,()=>{opened=true;},()=>woken++);
  assert.equal(items.filter(i=>i.submenu).length,13);assert.deepEqual(find(items,'西装').submenu.map(i=>i.label),['正面站立','正面盘坐']);assert.deepEqual(pose(items,'毛巾','正面站立').map(i=>i.label),['平时（原版）','雨后毛巾']);assert.deepEqual(pose(items,'毛巾','正面盘坐').map(i=>i.label),['平时（原版）','休息搭配']);
  find(pose(items,'毛巾','正面站立'),'雨后毛巾').click();assert.equal(settings.outfit,'towel');assert.equal(settings.pose,'standing');assert.equal(settings.mode,'original');assert.equal(settings.behaviorMode,'fixed');assert.equal(settings.outfitSubstates.towel.standing,a);assert.equal(settings.outfitSubstates.towel.sitting,b);assert.equal(woken,1);
  items=clothingMenu(settings,edits,apply,()=>{opened=true;});assert.equal(find(pose(items,'毛巾','正面站立'),'雨后毛巾').checked,true);assert.equal(find(pose(items,'毛巾','正面盘坐'),'休息搭配').checked,false);
  find(pose(items,'毛巾','正面盘坐'),'休息搭配').click();assert.equal(settings.pose,'sitting');assert.equal(settings.outfitSubstates.towel.standing,a);find(items,'管理服饰子状态…').click();assert.equal(opened,true);
});
test('privacy and deletion are pose-local, actual displayed pose determines menu checks',()=>{
  const data=structuredClone(edits);data.entries['standing:towel:'+a]={restricted:true};const settings=S.validateSettings({outfit:'towel',outfitSubstates:{towel:{standing:a,sitting:b}}});let items=clothingMenu(settings,data,()=>{},()=>{});
  assert.equal(find(pose(items,'毛巾','正面站立'),'雨后毛巾（私人素材）').enabled,false);assert.equal(find(pose(items,'毛巾','正面站立'),'平时（原版）').checked,true);assert.equal(find(pose(items,'毛巾','正面盘坐'),'休息搭配').enabled,true);
  settings.adultMode=true;items=clothingMenu(settings,data,()=>{},()=>{},()=>{},'sitting');assert.equal(find(pose(items,'毛巾','正面盘坐'),'休息搭配').checked,true);assert.equal(find(pose(items,'毛巾','正面站立'),'雨后毛巾（私人素材）').checked,false);
  data.substates['standing:towel']=[];items=clothingMenu(settings,data,()=>{},()=>{});assert.equal(pose(items,'毛巾','正面站立').length,1);assert.equal(pose(items,'毛巾','正面盘坐').length,2);
});
test('clothing selectors hide workshop defaults while original and named states remain selectable',()=>{
  const C=require('../dist/runtime/composition.js'),data=structuredClone(edits);data.entries['standing:towel']={restricted:true};let settings=S.validateSettings({outfit:'towel',adultMode:true});
  const items=clothingMenu(settings,data,p=>{settings=S.validateSettings(p,settings);},()=>{}),options=pose(items,'毛巾','正面站立');
  assert.deepEqual(options.map(s=>s.label),['平时（原版）','雨后毛巾（私人素材）']);
  assert.deepEqual(C.appearanceOptions(data,'towel','standing').map(s=>s.id),['original',a]);
  assert.equal(C.substateOptions(data,'towel','standing')[0].id,'default');
  assert.equal(C.activeSubstate(data,settings),'default');assert.equal(C.resolveEdit(data,settings,'towel','standing'),data.entries['standing:towel']);assert.ok(options.every(s=>!s.checked));
  find(options,'平时（原版）').click();assert.equal(settings.outfitSubstates.towel.standing,'original');assert.equal(C.resolveEdit(data,settings,'towel','standing'),null);
  assert.equal(S.normalize({settings}).settings.outfitSubstates.towel.standing,'original');
  const safe=clothingMenu({...settings,adultMode:false},data,()=>{},()=>{});assert.equal(find(pose(safe,'毛巾','正面站立'),'平时（原版）').enabled,true);
  assert.deepEqual(pose(safe,'毛巾','正面站立').map(s=>s.label),['平时（原版）','雨后毛巾（私人素材）']);
  assert.equal(find(pose(safe,'毛巾','正面站立'),'雨后毛巾（私人素材）').enabled,false);
});
test('even an unchanged saved default never creates a clothing menu entry',()=>{
  const C=require('../dist/runtime/composition.js'),{Workshop}=require('../tools/legacy-workshop.cts'),manifest=require('../assets/manifest.json');
  const data={entries:{'standing:towel':Workshop.prototype.presetTemplate.call({manifest,composition:C,presetTarget:()=>{}},'towel','standing')},substates:{}};
  const settings=S.validateSettings({outfit:'towel',outfitSubstates:{towel:'original'}}),before=structuredClone(data);
  assert.deepEqual(C.appearanceOptions(data,'towel').map(s=>s.name),['平时（原版）']);
  const options=pose(clothingMenu(settings,data,()=>{},()=>{}),'毛巾','正面站立');
  assert.deepEqual(options.map(s=>s.label),['平时（原版）']);assert.equal(options[0].checked,true);assert.deepEqual(data,before);
});
test('headwear menu applies only the existing selector and stays in sync with helmet shortcuts',()=>{
  let settings=S.validateSettings({outfit:'work',outfitSubstates:{towel:{standing:a}},mode:'custom'});
  const before=structuredClone(edits),patches=[],apply=p=>{patches.push(p);settings=S.validateSettings(p,settings);};
  const menu=()=>clothingMenu(settings,edits,apply,()=>assert.fail('must not open workshop'),()=>assert.fail('must not wake or change pose'));
  const heads=()=>find(menu(),'头饰').submenu;
  assert.deepEqual(heads().map(i=>i.label),['无','安全帽','头巾（毛巾）','眼罩']);
  for(const [label,id] of [['头巾（毛巾）','towel'],['眼罩','eyemask'],['无','none'],['安全帽','helmet']]){
    const previous=structuredClone(settings);find(heads(),label).click();
    assert.deepEqual(patches.at(-1),{headwear:id});assert.deepEqual(settings,{...previous,headwear:id,helmet:id==='helmet'});
    assert.deepEqual(heads().filter(i=>i.checked).map(i=>i.label),[label]);
    assert.equal(find(menu(),'工作服戴安全帽').checked,id==='helmet');
  }
  find(menu(),'工作服戴安全帽').click();assert.equal(find(heads(),'无').checked,true);
  find(menu(),'工作服戴安全帽').click();assert.equal(find(heads(),'安全帽').checked,true);
  find(heads(),'眼罩').click();apply({helmet:true});assert.equal(find(heads(),'安全帽').checked,true);
  assert.deepEqual(edits,before);
});
test('headwear follows every pose and clothing change while incompatible helmets stay saved',()=>{
  const C=require('../dist/runtime/composition.js'),manifest=require('../assets/manifest.json');
  for(const headwear of ['towel','eyemask','helmet']){
    let settings=S.validateSettings({headwear});
    const apply=p=>{settings=S.validateSettings(p,settings);};
    for(const shownPose of Object.keys(C.poseNames)){
      apply({pose:shownPose});
      for(const outfit of ['work','casual','matsuri']){
        const items=clothingMenu(settings,edits,apply,()=>{},()=>{},shownPose);
        find(pose(items,C.outfitNames[outfit],C.poseNames[shownPose]),['work','casual'].includes(outfit)?'正常':'平时（原版）').click();
        const heads=find(clothingMenu(settings,edits,apply,()=>{},()=>{},shownPose),'头饰').submenu;
        assert.equal(settings.headwear,headwear);assert.equal(heads.filter(i=>i.checked).length,1);
        assert.equal(find(heads,'安全帽').enabled,outfit==='work');
        assert.equal(find(heads,'头巾（毛巾）').enabled,true);assert.equal(find(heads,'眼罩').enabled,true);
        const bundle=C.resolve(manifest,settings),asset=manifest.composition.poses[shownPose].headwear[headwear];
        assert.equal(bundle.ids.includes(asset),headwear!=='helmet'||outfit==='work');
      }
    }
  }
});
test('headwear selected from the menu survives a save and reload',()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-headwear-')),file=path.join(dir,'state.json');
  try{
    for(const [label,id] of [['无','none'],['安全帽','helmet'],['头巾（毛巾）','towel'],['眼罩','eyemask']]){
      const state=S.defaults(),apply=p=>{state.settings=S.validateSettings(p,state.settings);S.save(file,state);};
      find(find(clothingMenu(state.settings,edits,apply,()=>{}),'头饰').submenu,label).click();
      const loaded=S.load(file);assert.equal(loaded.settings.headwear,id);assert.equal(loaded.settings.helmet,id==='helmet');
      assert.equal(find(find(clothingMenu(loaded.settings,edits,apply,()=>{}),'头饰').submenu,label).checked,true);
    }
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
