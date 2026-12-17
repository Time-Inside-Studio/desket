// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module');
const S=require('../../dist/runtime/state.cjs'),{createDaily}=require('../../dist/runtime/daily-factory.cjs');
const now=new Date(2026,10,8,12).getTime();
function fixture(id,delay=1000){
  const canon={companionStory:input=>({unlockedGroups:[id],relationshipBranch:id,drunk:input?.drunk===true}),
    annotateLocal:(line,context)=>({...line,canon:{role:id,sourceIds:[...(line.sourceIds||[])],scene:context?.scene}})};
  const behavior={actions:{hello:[{text:id+' hello'}]},home:[{id:id+'-home',tag:'general',text:id+' home',sourceIds:[id]}],
    daily:{actions:{drink:[[id+' drink','amused']],bath:[[id+' bath','neutral']]},cooldowns:{drink:delay},evidence:{drink:[id+'-drink'],bath:[id+'-bath']},bathSteps:[id+' bath step']}};
  const daily=createDaily({behavior,canon});
  const dialogue={action:(_state,key)=>({text:id+' '+key}),context:(_state,key,base)=>({...base,text:id+' '+key}),part:(_state,part)=>({text:id+' touch',part,scene:id+'-scene'})};
  const options={characterId:'test.'+id,adapter:'layered-v1',persona:{defaultPersona:id,legacyPersona:id+' old'},
    appearance:{composition:{poses:{standing:{bodies:{base:{default:'body'}},expressionEyes:{},expressionMouths:{}}}}},
    appearanceRules:{defaults:{outfit:'base',pose:'standing'},poseNames:{standing:'standing'},outfitNames:{base:'base'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]},
    services:{canon,daily,dialogue}};
  return {options,behavior,canon,daily};
}
test('cold State and Daily imports plus explicit paths never load legacy role services',()=>{
  const forbidden=new Set(['./character-pack.cjs','./canon.cjs','./dialogue.cjs','./daily.cjs']);
  function isolated(file){
    const full=path.resolve(__dirname,'../../dist/runtime',file),localRequire=createRequire(full),loaded=[];
    const module={exports:{}};
    vm.runInNewContext(fs.readFileSync(full,'utf8'),{module,structuredClone,require:id=>{
      assert.equal(forbidden.has(id),false,'implicit service import: '+id);loaded.push(id);return localRequire(id);
    }});
    return {api:module.exports,loaded};
  }
  const {api}=isolated('state.cjs'),dailyModule=isolated('daily.cjs');
  assert.equal(typeof dailyModule.api.createDaily,'function');
  const f=fixture('a'),context=api.createStateContext(f.options);
  try{
    const state=context.normalize({interactions:{drink:now-5}},now);state.settings.autoSleep=false;
    assert.equal(state.story.relationshipBranch,'a');assert.equal(state.interactions.drink,now-5);
    assert.equal(context.interact(state,'hello',now).text,'a familiar');
    assert.equal(context.partInteract(state,'crown',now).text,'a touch');
  }finally{context.dispose();}
});
test('A/B state services keep story normalization, daily cooldowns and annotations independent',()=>{
  const fa=fixture('a',1000),fb=fixture('b',3000),a=S.createStateContext(fa.options),b=S.createStateContext(fb.options);
  try{
    const sa=a.defaults(now),sb=b.defaults(now);sa.settings.autoSleep=sb.settings.autoSleep=false;
    assert.equal(sa.story.relationshipBranch,'a');assert.equal(sb.story.relationshipBranch,'b');
    assert.equal(a.interact(sa,'drink',now).text,'a drink');assert.equal(b.interact(sb,'drink',now).text,'b drink');
    const na=a.normalize(sa,now+1500),nb=b.normalize(sb,now+1500);
    const ra=a.interact(na,'drink',now+1500),rb=b.interact(nb,'drink',now+1500);
    assert.equal(ra.applied,true);assert.equal(rb.applied,false);assert.equal(ra.canon.role,'a');assert.equal(rb.canon.role,'b');
    assert.equal(a.partInteract(na,'crown',now+1500).canon.role,'a');assert.equal(b.partInteract(nb,'crown',now+1500).canon.role,'b');
    assert.equal(a.partInteract(na,'crown',now+1501).text,'a touch');
    assert.equal(a.partInteract(na,'crown',now+1502).text,'a repeat');
    fa.options.services.canon=fb.canon;
    assert.equal(a.defaults(now).story.relationshipBranch,'a','replacing the service bag must not rebind a running context');
    a.dispose();assert.equal(b.interact(nb,'hello',now+1503).canon.role,'b');
  }finally{a.dispose();b.dispose();}
});
test('Daily snapshots package inputs and copies returned home/evidence metadata',()=>{
  const f=fixture('a'),other=createDaily({behavior:f.behavior,canon:f.canon}),state={settings:{},dialogueCursor:{},hunger:80,energy:80,cleanliness:80};
  f.behavior.daily.actions.drink[0][0]='mutated';f.behavior.daily.evidence.drink.push('mutated');f.behavior.home[0].sourceIds.push('mutated');
  const drink=f.daily.reaction(state,'drink');assert.equal(drink.text,'a drink');assert.deepEqual(drink.sourceIds,['a-drink']);
  drink.sourceIds.push('changed');assert.deepEqual(f.daily.reaction(state,'drink').sourceIds,['a-drink']);
  const home=f.daily.chooseHome(state,'',()=>0,now);home.sourceIds.push('changed');assert.deepEqual(f.daily.chooseHome(state,'',()=>0,now).sourceIds,['a']);
  f.daily.actions.drink[0][0]='only this context';assert.equal(other.reaction(state,'drink').text,'a drink');
  f.daily.cooldowns.drink=99;assert.equal(other.cooldowns.drink,1000);
  assert.equal(other.bathLine(state,0).text,'a bath step');assert.equal(other.bathLine(state,0).canon.scene,'bath');
});
test('explicit invalid or partial service sets fail instead of falling back to active',()=>{
  for(const services of [null,{}, {canon:{}}, {...fixture('a').options.services,daily:{reaction(){},cooldowns:[]}}]){
    assert.throws(()=>S.createStateContext({...fixture('a').options,services}),/状态服务无效/);
  }
});
test('explicit load and backup recovery use selected story and cooldown schemas while legacy reads are blocked',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'state-services-')),file=path.join(dir,'state.json');
  const fa=fixture('a'),fb=fixture('b');delete fb.daily.cooldowns.drink;fb.daily.cooldowns.massage=1200;
  const a=S.createStateContext(fa.options),b=S.createStateContext(fb.options),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;
  Packs.active=()=>{throw Error('unexpected legacy service read');};
  try{
    const state=a.defaults(now);state.interactions={drink:now-50,massage:now-50};a.save(file,state);a.save(file,state);
    assert.equal(a.load(file,now).interactions.drink,now-50);assert.equal(a.load(file,now).interactions.massage,undefined);
    const other=b.load(file,now);assert.equal(other.story.relationshipBranch,'b');assert.equal(other.interactions.drink,undefined);assert.equal(other.interactions.massage,now-50);
    fs.writeFileSync(file,'{bad');const recovered=a.load(file,now);assert.equal(recovered.story.relationshipBranch,'a');assert.match(recovered.recoveryNotice,/备份/);
    fs.writeFileSync(file+'.bak','{bad');assert.equal(b.load(file,now).story.relationshipBranch,'b');
  }finally{Packs.active=active;a.dispose();b.dispose();fs.rmSync(dir,{recursive:true,force:true});}
});
