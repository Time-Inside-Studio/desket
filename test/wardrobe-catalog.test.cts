// @ts-nocheck — A small role fixture exercises the catalog contract.
const test=require('node:test'),assert=require('node:assert/strict');
const {createWardrobeCatalog}=require('../dist/runtime/wardrobe-catalog.cjs');

test('catalog keeps preview pose separate and filters unsupported accessories',()=>{
  const appearance={composition:{poses:{standing:{bodies:{work:{},casual:{}},headwear:{hat:{}}},sitting:{bodies:{casual:{}},headwear:{}},back:{back:true,bodies:{casual:{}},headwear:{}}}}};
  const composition={defaults:{pose:'standing'},clothingOptions:()=>[['work','Work'],['casual','Casual']],restricted:()=>false,appearanceOptions:()=>[{id:'original',name:'Default'}],activeSubstate:()=> 'original',headNames:{none:'None',hat:'Hat'},poseNames:{standing:'Standing',sitting:'Sitting',back:'Back'}};
  const catalog=createWardrobeCatalog({composition,appearance,rules:{headwearOutfits:{hat:['work']}},expression:{names:{smile:'Smile'}},text:key=>key});
  const applied={outfit:'work',pose:'standing',headwear:'none',expression:'auto'},draft={...applied,outfit:'casual'};
  const hats=catalog.build('headwear',draft,applied,'sitting',{});assert.equal(hats.find(card=>card.id==='headwear:hat').enabled,false);
  const poses=catalog.build('pose',draft,applied,'sitting',{});assert.equal(poses.find(card=>card.id==='pose:sitting').selected,true);assert.equal(poses.find(card=>card.id==='pose:standing').applied,true);
  const faces=catalog.build('expression',draft,applied,'back',{});assert.equal(faces.find(card=>card.id==='front').previewPose,'standing');assert.equal(faces.find(card=>card.id==='expression:smile').enabled,false);
});
