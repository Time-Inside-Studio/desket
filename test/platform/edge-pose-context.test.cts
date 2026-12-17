// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createComposition}=require('../../dist/runtime/composition.js'),{EdgeInteraction}=require('../../dist/runtime/edge-interaction.cjs');
const {canEdgePose}=require('../../dist/runtime/platform/edge-pose.cjs');
function fixture(t,id='a'){
  const outfit=id+'-coat',body=id+'-body',shoe=id+'-shoe',pose=id+'-front';
  const rules={defaults:{outfit,pose},poseNames:{[pose]:id+' front',standing:'stand',sitting:'sit'},outfitNames:{[outfit]:id+' coat'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]};
  const art={assets:{[body]:{},[shoe]:{}},poses:Object.fromEntries([pose,'standing','sitting'].map(p=>[p,{bodies:{[outfit]:{default:body,shoes:shoe}},headwear:{},waist:{}}]))};
  const C=createComposition({rules}),calls={};t.after(()=>C.dispose());
  for(const key of ['seated','poseSettings','resolve','resolveEdit','projectRestricted']){const fn=C[key];C[key]=(...args)=>{calls[key]=(calls[key]||0)+1;return fn(...args);};}
  const settings={pose,outfit,headwear:'none',mode:'original',adultMode:false,shoes:false,outfitSubstates:{[outfit]:{[pose]:'original'}}},edits={entries:{},substates:{}};
  const box={art,state:{settings},desktopSession:null,sceneSession:null,workshop:null,customPack:null,dialogueComposition:C,Appearance:new Proxy({},{get(_target,key){throw Error('legacy Appearance.'+String(key));}}),appearanceSnapshot:()=>({appearanceEdits:edits}),activeAppearance:()=>box.sceneSession||box.desktopSession};
  box.canEdgePose=pose=>canEdgePose({pose,active:box.activeAppearance(),art,edits:()=>box.appearanceSnapshot().appearanceEdits,settings:()=>box.desktopSession?.settings||box.state.settings,composition:C});
  return {box,C,calls,settings,edits,art,body,shoe,pose,outfit};
}
test('main edge predicate uses A/B explicit rules and rejects foreign or missing artwork without active',t=>{
  const a=fixture(t,'a'),b=fixture(t,'b'),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;let reads=0;Packs.active=()=>{reads++;throw Error('active');};
  try{for(const [f,other]of [[a,b],[b,a]]){
    const before=structuredClone([f.settings,f.edits,f.art]);assert.equal(f.box.canEdgePose('sitting'),true);assert.equal(f.box.canEdgePose(other.pose),false);assert.equal(f.box.canEdgePose('back-sitting'),false);
    delete f.art.poses.sitting.bodies[f.outfit];assert.equal(f.box.canEdgePose('sitting'),false);f.art.poses.sitting=structuredClone(before[2].poses.sitting);
    assert.deepEqual([f.settings,f.edits,f.art],before);assert.ok(f.calls.resolve>0);assert.ok(f.calls.poseSettings>0);
  }assert.equal(reads,0);}finally{Packs.active=active;}
});
test('pose locks reject before mapping and desktop session settings remain the mapping source',t=>{
  const f=fixture(t);f.box.desktopSession={locks:{pose:true},settings:{...f.settings}};
  assert.equal(f.box.canEdgePose('sitting'),false);assert.deepEqual(f.calls,{});assert.equal(f.box.canEdgePose(f.pose),true);
  f.box.desktopSession.locks.pose=false;f.box.state.settings={...f.settings,outfit:'missing'};assert.equal(f.box.canEdgePose('sitting'),true);
  f.box.sceneSession={locks:{pose:true},settings:{...f.settings,pose:'sitting'}};const before={...f.calls};assert.equal(f.box.canEdgePose(f.pose),false);assert.deepEqual(f.calls,before);assert.equal(f.box.canEdgePose('sitting'),true);
});
test('unavailable pose artwork is rejected before resolving a body or edited project',t=>{
  const f=fixture(t);delete f.art.poses.sitting.bodies[f.outfit];
  assert.equal(f.box.canEdgePose('sitting'),false);assert.equal(f.calls.poseSettings,1);assert.equal(f.calls.resolve,undefined);assert.equal(f.calls.resolveEdit,undefined);
  assert.equal(f.box.canEdgePose('missing'),false);assert.equal(f.calls.resolve,undefined);
});
test('raw body and edited asset privacy use the resolved shoe variant and respect adult permission',t=>{
  const f=fixture(t);f.settings.shoes=true;f.art.assets[f.body].restricted=true;assert.equal(f.box.canEdgePose('sitting'),true);
  f.art.assets[f.shoe].restricted=true;assert.equal(f.box.canEdgePose('sitting'),false);f.settings.adultMode=true;assert.equal(f.box.canEdgePose('sitting'),true);
  f.settings.adultMode=false;delete f.art.assets[f.shoe].restricted;f.edits.assetPrivacy={[f.shoe]:true};assert.equal(f.box.canEdgePose('sitting'),false);f.settings.adultMode=true;assert.equal(f.box.canEdgePose('sitting'),true);
});
test('matching clothing variants map once while missing or private targets are rejected without mutation',t=>{
  const f=fixture(t),from='a'.repeat(36),to='b'.repeat(36),project={states:[{layers:[{slot:'body',frames:[f.body]}]}]};
  f.edits.substates[f.pose+':'+f.outfit]=[{id:from,name:'same',wear:'shirtless',bodyKind:'normal',shoes:true}];f.edits.substates['sitting:'+f.outfit]=[{id:to,name:'same',wear:'shirtless',bodyKind:'normal',shoes:true}];
  f.edits.entries[f.pose+':'+f.outfit+':'+from]=structuredClone(project);f.edits.entries['sitting:'+f.outfit+':'+to]=structuredClone(project);f.settings.shoes=true;f.settings.outfitSubstates[f.outfit][f.pose]=from;
  const before=structuredClone([f.settings,f.edits]);assert.equal(f.box.canEdgePose('sitting'),true);assert.ok(f.calls.resolveEdit>0);assert.ok(f.calls.projectRestricted>0);assert.deepEqual([f.settings,f.edits],before);
  f.edits.entries['sitting:'+f.outfit+':'+to].restricted=true;assert.equal(f.box.canEdgePose('sitting'),false);f.settings.adultMode=true;assert.equal(f.box.canEdgePose('sitting'),true);f.edits.substates['sitting:'+f.outfit]=[];assert.equal(f.box.canEdgePose('sitting'),false);
});
test('unavailable private saved edits retain the existing safe original fallback',t=>{
  const f=fixture(t),sub='a'.repeat(36);f.settings.pose='sitting';f.settings.outfitSubstates[f.outfit].sitting=sub;f.edits.substates['sitting:'+f.outfit]=[{id:sub,name:'private'}];f.edits.entries['sitting:'+f.outfit+':'+sub]={restricted:true};
  assert.equal(f.C.resolveEdit(f.edits,f.settings,f.outfit,'sitting'),null);assert.equal(f.box.canEdgePose('sitting'),true);assert.equal(f.settings.outfitSubstates[f.outfit].sitting,sub);
});
test('real edge detector follows the production predicate for acceptance and privacy rejection',t=>{
  const f=fixture(t),input={bounds:{x:100,y:500,width:300,height:400},area:{x:0,y:0,width:1000,height:800},visible:{x:30,y:40,width:200,height:300},cursor:{x:200,y:400},canPose:f.box.canEdgePose};f.settings.pose='standing';f.settings.outfitSubstates[f.outfit].standing='original';
  const accepted=new EdgeInteraction('standing',input.cursor).step(input);assert.equal(accepted.pose,'sitting');assert.equal(accepted.event,'edge-sit');
  f.art.assets[f.body].restricted=true;assert.equal(new EdgeInteraction('standing',input.cursor).step(input).pose,null);f.settings.adultMode=true;assert.equal(new EdgeInteraction('standing',input.cursor).step(input).pose,'sitting');
});
