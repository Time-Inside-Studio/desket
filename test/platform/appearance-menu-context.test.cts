// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {createAppearanceMenu}=require('../../dist/runtime/appearance-menu.cjs'),{createComposition}=require('../../dist/runtime/composition.js');
const find=(items,label)=>{const item=items.find(i=>i.label===label);assert.ok(item,label);return item;};
function fixture(t,id='a'){
  const outfit=id+'-coat',pose=id+'-front',back=id+'-back',privateOutfit=id+'-private';
  const rules={defaults:{outfit,pose},outfitNames:{[outfit]:id+' coat',[privateOutfit]:id+' private'},poseNames:{[pose]:id+' front',[back]:id+' back'},headNames:{none:'none',[id+'-hat']:id+' hat'},waistNames:{none:'none'},restrictedOutfits:[privateOutfit]};
  const appearance={composition:{poses:{[pose]:{bodies:{[outfit]:{default:'body'},[privateOutfit]:{default:'body'}},headwear:{[id+'-hat']:'hat'},expressionEyes:{[id+'-eye']:'eye'},expressionMouths:{[id+'-mouth']:'mouth'}},[back]:{back:true,bodies:{[outfit]:{default:'body'}},headwear:{},expressionEyes:{},expressionMouths:{}}}}};
  const C=createComposition({rules}),expression={names:{neutral:id+' neutral'}},api=createAppearanceMenu({appearance,composition:C,expression});t.after(()=>C.dispose());
  const sub='a'.repeat(36),edits={entries:{[pose+':'+outfit+':'+sub]:{restricted:true}},substates:{[pose+':'+outfit]:[{id:sub,name:id+' custom'}]}};
  const settings={pose,outfit,headwear:'none',mode:'custom',adultMode:false,outfitSubstates:{[outfit]:{[pose]:sub}},expression:'custom',expressionEyes:id+'-eye',expressionMouth:id+'-mouth',expressionBlush:true};
  return {api,C,appearance,expression,rules,settings,edits,outfit,privateOutfit,pose,back,sub};
}
test('cold menu import and explicit creation do not require active or legacy modules',t=>{
  const module={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../../dist/runtime/appearance-menu.cjs'),'utf8'),{module,require:id=>{if(id==='./platform/native-dialog-i18n.cjs')return require('../../dist/runtime/platform/native-dialog-i18n.cjs');throw Error('unexpected '+id);}});
  const f=fixture(t),api=module.exports.createAppearanceMenu({appearance:f.appearance,composition:f.C,expression:f.expression});
  assert.equal(typeof module.exports.clothingMenu,'function');assert.equal(typeof module.exports.expressionMenu,'function');
  assert.equal(api.clothingMenu(f.settings,f.edits,()=>{},()=>{})[0].label,'a coat');assert.equal(api.expressionMenu(f.settings,f.pose,()=>{})[1].submenu[0].label,'a neutral');
});
test('A/B menus use independent selected names artwork and privacy without active lookups',t=>{
  const a=fixture(t,'a'),b=fixture(t,'b'),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;let reads=0;Packs.active=()=>{reads++;throw Error('active');};
  try{for(const f of [a,b]){
    const items=f.api.clothingMenu(f.settings,f.edits,()=>{},()=>{}),coat=find(items,f.rules.outfitNames[f.outfit]);
    assert.deepEqual(coat.submenu.map(i=>i.label),Object.values(f.rules.poseNames));assert.equal(find(items,f.rules.outfitNames[f.privateOutfit]).enabled,false);
    const front=find(coat.submenu,f.rules.poseNames[f.pose]).submenu;assert.equal(find(front,f.rules.outfitNames[f.outfit][0]+' custom（私人素材）').enabled,false);assert.equal(front[0].checked,true);
    assert.equal(find(items,'头饰').submenu[1].label,f.rules.headNames[Object.keys(f.rules.headNames)[1]]);
    const face=f.api.expressionMenu(f.settings,f.pose,()=>{});assert.equal(face[2].submenu[0].checked,true);assert.equal(face[3].submenu[0].checked,true);assert.equal(face[4].checked,true);
  }assert.equal(reads,0);}finally{Packs.active=active;}
});
test('menu factories snapshot artwork and expression labels and use selected default for missing poses',t=>{
  const f=fixture(t);delete f.appearance.composition.poses[f.pose].expressionEyes['a-eye'];f.expression.names.neutral='changed';f.rules.poseNames[f.pose]='changed';
  const face=f.api.expressionMenu(f.settings,'missing',()=>{});assert.equal(face[2].submenu[0].label,'a-eye');assert.equal(face[1].submenu[0].label,'a neutral');
  assert.equal(find(f.api.clothingMenu(f.settings,f.edits,()=>{},()=>{},()=>{},'missing'),'头饰').submenu[1].enabled,true);
  assert.equal(f.api.expressionMenu(f.settings,f.back,()=>{})[1].enabled,false);
});
test('clothing and body clicks retain patch contracts wake ordering shown pose and input isolation',t=>{
  const f=fixture(t),settings={...f.settings,adultMode:true},before=structuredClone([settings,f.edits]),calls=[];
  const menu=f.api.clothingMenu(settings,f.edits,p=>calls.push(p),()=>calls.push('workshop'),()=>calls.push('wake'),f.pose);
  const custom=find(find(find(menu,'a coat').submenu,'a front').submenu,'a custom（私人素材）');assert.equal(custom.checked,true);custom.click();
  assert.deepEqual(calls,['wake',{outfit:f.outfit,pose:f.pose,behaviorMode:'fixed',mode:'original',outfitSubstates:{[f.outfit]:{[f.pose]:f.sub}}}]);
  calls.length=0;find(find(menu,'身体状态与个人搭配').submenu,'a custom（私人素材）').click();assert.deepEqual(calls,['wake',{pose:f.pose,mode:'original',outfitSubstates:{[f.outfit]:{[f.pose]:f.sub}}}]);
  calls.length=0;find(find(menu,'头饰').submenu,'a hat').click();find(menu,'管理服饰子状态…').click();assert.deepEqual(calls,[{headwear:'a-hat'},'workshop']);assert.deepEqual([settings,f.edits],before);
  const backMenu=f.api.clothingMenu(settings,f.edits,()=>{},()=>{},()=>{},f.back);assert.equal(find(find(find(backMenu,'a coat').submenu,'a front').submenu,'a custom（私人素材）').checked,false);assert.equal(find(find(backMenu,'a coat').submenu,'a back').submenu[0].checked,true);
});
test('localized menu labels preserve resource identities and fallback labels',t=>{
  const f=fixture(t),calls=[],labels={outfits:{[f.outfit]:'Coat'},poses:{[f.pose]:'Front'},headwear:{'a-hat':'Hat'}};
  const menu=f.api.clothingMenu({...f.settings,adultMode:true},f.edits,p=>calls.push(p),()=>{},()=>{},f.pose,labels);
  const coat=find(menu,'Coat'),front=find(coat.submenu,'Front');
  assert.equal(find(coat.submenu,'a back').label,'a back');
  find(front.submenu,'a custom（私人素材）').click();find(find(menu,'头饰').submenu,'Hat').click();
  assert.equal(calls[0].outfit,f.outfit);assert.equal(calls[0].pose,f.pose);assert.equal(calls[1].headwear,'a-hat');
});
test('translated menu controls preserve authored expression and clothing names',t=>{
  const f=fixture(t),text=source=>require('../../dist/runtime/platform/native-dialog-i18n.cjs').text('en',source),calls=[];
  f.edits.substates[f.pose+':'+f.outfit][0].name='正常';
  const labels={outfits:{[f.outfit]:'Coat'},poses:{[f.pose]:'Front'},headwear:{'a-hat':'Hat'}};
  const menu=f.api.clothingMenu({...f.settings,adultMode:true},f.edits,p=>calls.push(p),()=>{},()=>{},f.pose,labels,text);
  const custom=find(find(find(menu,'Coat').submenu,'Front').submenu,'正常 (private asset)');custom.click();
  assert.equal(calls[0].outfit,f.outfit);assert.equal(calls[0].outfitSubstates[f.outfit][f.pose],f.sub);
  const face=f.api.expressionMenu(f.settings,f.pose,()=>{},{presets:{neutral:'作者表情'},eyes:{'a-eye':'原眼睛'}},text);
  assert.equal(face[0].label,'Automatic expression (model selects)');assert.equal(face[1].submenu[0].label,'作者表情');assert.equal(face[2].submenu[0].label,'原眼睛');
  assert.equal(find(menu,'Headwear').submenu[1].label,'Hat');
});
test('expression labels and callbacks preserve original mode and separate eye mouth blush selections',t=>{
  const f=fixture(t),patches=[],items=f.api.expressionMenu(f.settings,f.pose,p=>patches.push(p),{presets:{neutral:'preset'},eyes:{'a-eye':'eye label'},mouths:{'a-mouth':'mouth label'}});
  items[0].click();find(items[1].submenu,'preset').click();find(items[2].submenu,'eye label').click();find(items[3].submenu,'mouth label').click();items[4].click();
  assert.deepEqual(patches,[{mode:'original',expression:'auto'},{mode:'original',expression:'neutral'},{mode:'original',expression:'custom',expressionEyes:'a-eye'},{mode:'original',expression:'custom',expressionMouth:'a-mouth'},{mode:'original',expression:'custom',expressionBlush:false}]);
});
test('separate clothing selectors retain wear patches and private option restrictions',t=>{
  const f=fixture(t);f.rules.clothingFamilies={[f.outfit]:{shirtlessBody:'body'}};const C=createComposition({rules:f.rules});t.after(()=>C.dispose());
  const api=createAppearanceMenu({appearance:f.appearance,composition:C}),row=f.edits.substates[f.pose+':'+f.outfit][0];Object.assign(row,{wear:'shirtless',bodyKind:'normal'});const calls=[];
  const options=adultMode=>find(find(api.clothingMenu({...f.settings,adultMode},f.edits,p=>calls.push(p),()=>{},()=>calls.push('wake')),'a coat').submenu,'a front').submenu;
  assert.equal(find(options(false),'脱上衣').enabled,false);const selected=find(options(true),'脱上衣');assert.equal(selected.checked,true);selected.click();assert.deepEqual(calls,['wake',{outfit:f.outfit,pose:f.pose,wear:'shirtless',behaviorMode:'fixed',mode:'original'}]);
});
test('built-in appearance states translate by stable identity while authored labels remain unchanged',t=>{
  const f=fixture(t);f.rules.clothingFamilies={[f.outfit]:{shirtlessBody:'body'}};
  const C=createComposition({rules:f.rules});t.after(()=>C.dispose());
  const api=createAppearanceMenu({appearance:f.appearance,composition:C}),row=f.edits.substates[f.pose+':'+f.outfit][0];
  const translate=selector=>require('../../dist/runtime/platform/native-dialog-i18n.cjs').text('en',selector);
  Object.assign(row,{wear:'shirtless',bodyKind:'normal',name:'作者原文'});
  const menu=api.clothingMenu({...f.settings,adultMode:true},f.edits,()=>{},()=>{},()=>{},f.pose,{},translate);
  const wear=find(find(menu,'a coat').submenu,'a front').submenu;
  assert.ok(find(wear,'Normal'));assert.ok(find(wear,'Remove top'));
  assert.ok(find(find(menu,'Body state and custom combinations').submenu,'Normal (private asset)'));
  row.bodyKind='custom';row.name='正常';
  const custom=api.clothingMenu({...f.settings,adultMode:true},f.edits,()=>{},()=>{},()=>{},f.pose,{},translate);
  assert.ok(find(find(custom,'Body state and custom combinations').submenu,'正常 (private asset)'));
});
test('invalid explicit menu dependencies fail immediately',t=>{
  const f=fixture(t);for(const input of [undefined,{}, {appearance:f.appearance},{appearance:f.appearance,composition:{}},{appearance:{composition:{poses:{}}},composition:f.C},{appearance:f.appearance,composition:f.C,expression:{}}])assert.throws(()=>createAppearanceMenu(input),/显式角色服务/);
});
