// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Packs=require('../../dist/runtime/character-pack.cjs'),S=require('../../dist/runtime/state.cjs');
// This compatibility suite tests operations after legacy services have loaded.
// The cold explicit-service path is covered separately by state-services.
require('../../dist/runtime/canon.cjs');require('../../dist/runtime/dialogue.cjs');
const legacyActive=Packs.active;
try{Packs.active=()=>require('../fixtures/companion.cts').pack;void require('../../dist/runtime/daily.cjs').cooldowns;}
finally{Packs.active=legacyActive;}
const now=new Date(2026,10,8,12).getTime();
function role(id,extra={}){
  const pose=id+'-pose',outfit=id+'-coat',eye=id+'-eye',mouth=id+'-mouth';
  return {characterId:'test.'+id,adapter:'layered-v1',
    appearance:{composition:{poses:{[pose]:{bodies:{[outfit]:{default:'body'},[id+'-spare']:{default:'body'}},expressionEyes:{[eye]:{}},expressionMouths:{[mouth]:{}}}}}},
    persona:{defaultPersona:id+' default',legacyPersona:id+' legacy',previousDefaultPersonas:[id+' old']},
    appearanceRules:{defaults:{outfit,pose,headwear:'none',waist:'none'},poseNames:{[pose]:pose},outfitNames:{[outfit]:outfit,[id+'-spare']:'spare'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]},...extra};
}
test('explicit A/B creation, normalization and session paths never query active after legacy services load',()=>{
  const active=Packs.active;let reads=0;
  Packs.active=()=>{reads++;throw Error('unexpected active lookup');};
  const a=S.createStateContext(role('a')),b=S.createStateContext(role('b'));
  try{
    for(const [context,id,other] of [[a,'a','b'],[b,'b','a']]){
      const state=context.normalize({settings:{outfit:other+'-coat',pose:other+'-pose',expression:'unknown',expressionEyes:other+'-eye',expressionMouth:other+'-mouth'}},now);
      assert.equal(state.settings.outfit,id+'-coat');assert.equal(state.settings.pose,id+'-pose');
      assert.equal(state.settings.expression,'auto');assert.equal(state.settings.expressionEyes,'');assert.equal(state.settings.expressionMouth,'');
      assert.equal(state.ai.persona,id+' default');assert.deepEqual(state.personaSource,{characterId:'test.'+id,value:id+' default'});
      const selected=context.validateSettings({expression:'amused',expressionEyes:id+'-eye',expressionMouth:id+'-mouth'},state.settings);
      assert.equal(selected.expression,'amused');assert.equal(selected.expressionEyes,id+'-eye');assert.equal(selected.expressionMouth,id+'-mouth');
      assert.equal(context.startSession(state),state);
    }
    assert.equal(reads,0);
  }finally{Packs.active=active;a.dispose();b.dispose();}
});
test('desktop edge peek defaults to horizontal and preserves saved preferences', () => {
  const context = S.createStateContext(role('a'));
  try {
    assert.equal(context.defaults(now).settings.edgePeekMode, 'horizontal');
    assert.equal(context.validateSettings({}).edgePeekMode, 'horizontal');
    assert.equal(context.normalize({ settings: {} }, now).settings.edgePeekMode, 'horizontal');
    assert.equal(context.normalize({ settings: { edgePeekMode: 'upward' } }, now).settings.edgePeekMode, 'upward');
  } finally { context.dispose(); }
});
test('role snapshots and nested returned settings cannot mutate another context or package inputs',()=>{
  const input=role('a'),a=S.createStateContext(input),b=S.createStateContext(input);
  try{
    input.persona.defaultPersona='changed';input.appearanceRules.defaults.outfit='changed';input.appearance.composition.poses['a-pose'].expressionEyes.foreign={};
    const original=a.defaults(now);original.settings.outfitSubstates={'a-coat':{'a-pose':'original'}};
    const copy=a.validateSettings({},original.settings);copy.outfitSubstates['a-coat']['a-pose']='default';
    assert.equal(original.settings.outfitSubstates['a-coat']['a-pose'],'original');
    const untouched=a.validateSettings(null,original.settings);untouched.outfitSubstates['a-coat']['a-pose']='default';
    assert.equal(original.settings.outfitSubstates['a-coat']['a-pose'],'original');
    assert.equal(a.defaults(now).ai.persona,'a default');assert.equal(b.defaults(now).settings.outfit,'a-coat');
    assert.equal(b.validateSettings({expressionEyes:'foreign'}).expressionEyes,'');
    original.personaSource.value='changed';assert.equal(b.defaults(now).personaSource.value,'a default');
  }finally{a.dispose();b.dispose();}
});
test('persona upgrades follow only the selected role baseline and preserve custom and foreign text',()=>{
  const a=S.createStateContext(role('a')),b=S.createStateContext(role('b'));
  try{
    const old={ai:{persona:'a old'},personaSource:{characterId:'test.a',value:'a old'}};
    assert.equal(a.normalize(old,now).ai.persona,'a default');assert.equal(b.normalize(old,now).ai.persona,'a old');
    for(const value of ['custom','']){
      const result=a.normalize({...old,ai:{persona:value}},now);
      assert.equal(result.ai.persona,value);assert.equal(result.personaSource.characterId,'test.a');
    }
  }finally{a.dispose();b.dispose();}
});
test('settings restrict substates and fallback poses to the selected body mappings',()=>{
  const input=role('a'),poses=input.appearance.composition.poses;
  poses['a-seated']={...structuredClone(poses['a-pose']),bodies:{'a-coat':{default:'body'},'a-private':{default:'body'}}};
  delete poses['a-pose'].bodies['a-spare'];poses['a-seated'].bodies['a-spare']={default:'body'};
  input.appearanceRules.poseNames['a-seated']='seated';input.appearanceRules.outfitNames['a-private']='private';input.appearanceRules.restrictedOutfits=['a-private'];
  const context=S.createStateContext(input);
  try{
    const settings=context.normalize({settings:{outfit:'a-spare',pose:'a-pose',outfitSubstates:{'a-spare':{'a-pose':'original','a-seated':'default'},'foreign':{'a-pose':'original'}}}},now).settings;
    assert.equal(settings.outfit,'a-spare');assert.equal(settings.pose,'a-seated');assert.deepEqual(settings.outfitSubstates,{'a-spare':{'a-seated':'default'}});
    assert.equal(context.normalize({settings:{outfit:'a-private',adultMode:false}},now).settings.outfit,'a-coat');
    assert.equal(context.normalize({settings:{outfit:'a-private',adultMode:true}},now).settings.outfit,'a-private');
    input.appearanceRules.resetOutfitOnStart=true;
    const saved=context.defaults(now);saved.settings=settings;assert.equal(context.startSession(saved).settings.outfit,'a-spare','later package mutation must not change the captured reset policy');
  }finally{context.dispose();}
});
for(const [adapter,reset,shouldReset] of [['layered-v1',true,true],['layered-v1',false,false],['layered-v1',undefined,false],['bunji-v1',undefined,true],['bunji-v1',false,false],['bunji-v1',true,true]]){
  test(`session outfit reset: ${adapter}, ${String(reset)}`,()=>{
    const input=role('a',{adapter});input.appearanceRules.resetOutfitOnStart=reset;
    const context=S.createStateContext(input);
    try{
      const state=context.defaults(now);Object.assign(state.settings,{outfit:'a-spare',mode:'custom',expression:'amused',outfitSubstates:{'a-spare':{'a-pose':'default'}}});
      context.startSession(state);
      assert.equal(state.settings.outfit,shouldReset?'a-coat':'a-spare');assert.equal(state.settings.mode,shouldReset?'original':'custom');assert.equal(state.settings.expression,shouldReset?'auto':'amused');
      assert.equal(state.settings.outfitSubstates['a-spare']['a-pose'],shouldReset?'original':'default');
    }finally{context.dispose();}
  });
}
test('selected role load, backup and corrupt recovery keep the same defaults and saved settings',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'platform-state-context-')),file=path.join(dir,'state.json');
  const a=S.createStateContext(role('a')),b=S.createStateContext(role('b'));
  const active=Packs.active;Packs.active=()=>{throw Error('unexpected active lookup');};
  try{
    assert.equal(b.load(file,now).settings.outfit,'b-coat');
    const state=a.defaults(now);state.settings=a.validateSettings({outfit:'a-spare',expressionEyes:'a-eye',expressionMouth:'a-mouth'},state.settings);
    a.save(file,state);assert.equal(a.load(file,now).settings.outfit,'a-spare');assert.equal(a.load(file,now).settings.expressionEyes,'a-eye');
    assert.equal(b.load(file,now).settings.outfit,'b-coat');assert.equal(b.load(file,now).settings.expressionEyes,'');
    a.save(file,state);fs.writeFileSync(file,'{bad');
    const backup=a.load(file,now);assert.equal(backup.settings.outfit,'a-spare');assert.match(backup.recoveryNotice,/备份/);
    assert.equal(fs.readFileSync(file+'.corrupt-'+now,'utf8'),'{bad');assert.equal(fs.readFileSync(file,'utf8'),'{bad');
    fs.writeFileSync(file+'.bak','{bad too');const restored=b.load(file,now);
    assert.equal(restored.settings.outfit,'b-coat');assert.equal(restored.ai.persona,'b default');assert.equal(restored.personaSource.characterId,'test.b');assert.match(restored.recoveryNotice,/初始状态/);
  }finally{Packs.active=active;a.dispose();b.dispose();fs.rmSync(dir,{recursive:true,force:true});}
});
test('owned state context disposal is idempotent and does not invalidate another role',()=>{
  const a=S.createStateContext(role('a')),b=S.createStateContext(role('b'));
  try{a.dispose();a.dispose();assert.throws(()=>a.defaults(),/已释放/);assert.throws(()=>a.normalize({}),/已释放/);assert.equal(b.defaults(now).settings.outfit,'b-coat');}
  finally{b.dispose();}
});
