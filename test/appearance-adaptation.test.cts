// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {CharacterPack}=require('../dist/runtime/character-pack.cjs');
const {Recovery}=require('../dist/runtime/appearance-recovery.cjs');
const {Client}=require('../dist/runtime/appearance-playback.js');
function role(root){
  const pack=new CharacterPack(root),rules=pack.read('appearanceRules');
  const C=require('../dist/runtime/composition.js').createComposition({expression:require('../dist/runtime/expression.js'),rules});
  const edits=require('../dist/runtime/resource-presets-factory.cjs').createPresets(pack);
  const states=require('../dist/runtime/substate-catalog-factory.cjs').createSubstateCatalog({pack,composition:C});
  const canon=require('../dist/runtime/canon-factory.cjs').createCanon({pack}),interaction=require('../dist/runtime/interaction.js').createInteraction({rules:pack.read('interactionRules')});
  const dialogue=require('../dist/runtime/dialogue-factory.cjs').createDialogue({pack,canon,composition:C,interaction}),daily=require('../dist/runtime/daily-factory.cjs').createDaily({behavior:pack.read('behavior'),canon});
  const S=require('../dist/runtime/state.cjs').createStateContext({characterId:pack.manifest.characterId,adapter:pack.manifest.runtime.adapter,appearance:pack.read('appearance'),persona:pack.read('persona'),appearanceRules:rules,services:{canon,dialogue,daily}});

  const api=require('../dist/runtime/character-state-factory.cjs').createCharacterState({pack,state:S,composition:C,substates:states,presets:edits});
  return {pack,rules,C,edits,states,S,api,session:()=>new api.CharacterSession({...S.defaults().settings,adultMode:true,autoSleep:false},'home','standing','desktop'),close(){C.dispose();S.dispose();interaction.dispose();}};

}
const roots=[['示例角色',path.join(__dirname,'../assets')],['示例角色B',path.join(__dirname,'../../角色包/示例角色B-1.2.0')],['示例角色C',path.join(__dirname,'../../角色包/示例角色C-1.1.0')]];
for(const [name,root]of roots)test(name+': real package capability, precedence, complete recovery and cold state contracts',{skip:!fs.existsSync(path.join(root,'character-pack.json'))},()=>{

 const r=role(root);try{
  const s=r.session(),cap=r.api.capabilities;
  assert.equal(cap.check(s.settings).status,'executable');
  assert.ok(r.states.actions(name+'脱掉上衣',r.states.available(r.edits,s.settings),r.states.current(r.edits,s.settings)?.traits).some(a=>a.wear==='shirtless'));
  if(name==='示例角色B')assert.ok(r.states.actions('斗次脱掉上衣',r.states.available(r.edits,s.settings)).length);
  if(name==='示例角色')assert.equal(r.states.actions('示例角色B脱掉上衣',r.states.available(r.edits,s.settings)).length,0);
  const blocked=r.session();blocked.settings.adultMode=false;assert.equal(blocked.manual({outfit:'zenra'},r.edits),false);assert.equal(blocked.lastPreparation.reason,'restricted');
  assert.equal(cap.check({...s.settings,pose:'back-standing',outfit:'suit'}).reason,'unsupported-pose');
  assert.equal(s.manual({pose:'back-standing',outfit:'suit'},r.edits),false);
  assert.equal(s.settings.pose,'standing');
  const event=s.prepareManual('old',{outfit:'casual'},r.edits);assert.ok(event);
  s.sync({...r.S.defaults().settings,adultMode:true,autoSleep:false},r.edits);assert.equal(s.validateEvent(event,r.edits),true,'broadcast must not invalidate first generic role selection');
  s.manual({headwear:'none'},r.edits);assert.equal(s.validateEvent(event,r.edits),false);assert.equal(s.commit(event.id,event.revision),false);
  s.manual({lock:'outfit'},r.edits);assert.equal(s.prepareTurn('locked',{basis:'instruction',signal:'neutral',outfit:'casual'},{...s.versions},r.edits),null);
  assert.notEqual(s.manual({outfit:'casual'},r.edits),false);assert.equal(s.locks.outfit,true);
  s.manual({unlock:'outfit'},r.edits);const accepted=s.prepareTurn('new',{basis:'instruction',signal:'neutral',outfit:'work'},{...s.versions},r.edits);assert.ok(accepted);
  s.manual({lock:'body'},r.edits);assert.equal(s.validateEvent(accepted,r.edits),false);
  s.settings.sceneAutoBody=false;assert.ok(s.prepareManual('manual-disabled-auto',{outfit:'work'},r.edits));
  const selectedBody=r.session();selectedBody.settings.sceneAutoBody=false;
  const row=r.states.available(r.edits,selectedBody.settings).find(r=>r.traits.arousal==='aroused'&&r.traits.wear==='full'&&!r.traits.shoes&&r.traits.surface==='dry'&&r.traits.opening==='closed');assert.ok(row);
  assert.notEqual(selectedBody.manual({outfitSubstates:{work:{standing:row.id}}},r.edits),false);selectedBody.sync({...selectedBody.settings,sceneAutoBody:false},r.edits);assert.equal(selectedBody.body.arousal,'aroused','auto-off preserves manual body');
  const scene=new r.api.CharacterSession({...r.S.defaults().settings,adultMode:true},'home','sitting','scene');
  assert.notEqual(scene.manual({headwear:'none'},r.edits),false);
  const restored=scene.exit();assert.equal(restored.pose,'standing');assert.equal(restored.headwear,'none');
  const scene2=new r.api.CharacterSession({...r.S.defaults().settings,adultMode:true},'home','sitting','scene');
  scene2.manual({pose:'back-sitting'},r.edits);scene2.manual({lock:'pose'},r.edits);
  assert.equal(scene2.exit().pose,'back-sitting');assert.equal(scene2.locks.pose,true);
  assert.ok(!JSON.stringify(s.settings).includes('transition'));assert.ok(!Object.keys(s).includes('recovery'));
  if(name!=='示例角色'){
   assert.equal(cap.bath().mode,'portrait');assert.equal(cap.bath().head,r.pack.manifest.presentation.avatar);assert.deepEqual(cap.bath().audio,{});
   assert.ok(!r.api.instruction.includes('work工作服、casual私服、shirt衬衫'));
   if(name==='示例角色B')assert.equal(cap.pair('standing','shirt').status,'unsupported');
   if(name==='示例角色C')assert.equal(cap.pair('standing','swim').status,'unsupported');
   assert.equal(cap.check({...s.settings,shoes:true,outfitSubstates:{work:{standing:'original'}},outfit:'work'}).reason,'unsupported-shoes');
  }
 }finally{r.close();}
});
test('capabilities distinguish unsupported mappings from declared broken assets',()=>{
 const r=role(path.join(__dirname,'../docs/package-examples/character/payload'));try{

  const pack={manifest:r.pack.manifest,read:k=>r.pack.read(k),file:()=>{throw Error('missing');}};
  const cap=require('../dist/runtime/appearance-capabilities.cjs').createCapabilities({pack,composition:r.C,substates:r.states,edits:r.edits});
  assert.equal(cap.check(r.session().settings).status,'broken');assert.equal(cap.pair('sitting','base').status,'unsupported');

 }finally{r.close();}
});
test('temporary recovery owns fields, protects new choices and validates coupled recipes',()=>{
 let state={pose:'back',outfit:'work',headwear:'helmet'},identity='A';
 const recovery=new Recovery({identity:()=>identity,read:()=>state,write:next=>state=next,validate:s=>!(s.pose==='back'&&s.outfit==='suit')});
 const scene=recovery.begin('scene',{pose:'sitting'});assert.ok(scene.ok);
 state.headwear='towel';recovery.touch(['headwear']);assert.equal(recovery.stable().pose,'back');
 assert.ok(recovery.end(scene.id).ok);assert.deepEqual(state,{pose:'back',outfit:'work',headwear:'towel'});
 const next=recovery.begin('scene',{pose:'sitting'});state.outfit='suit';recovery.touch(['outfit']);
 assert.equal(recovery.end(next.id).ok,false);assert.equal(state.pose,'sitting');assert.equal(state.outfit,'suit');
 assert.equal(recovery.end(next.id).reason,'stale-session');
 const stale=recovery.begin('bath',{});identity='B';assert.equal(recovery.end(stale.id).reason,'stale-session');
});
test('a new epoch runs after cancelled busy playback, while same-plan failure still stops later steps',async()=>{
 let state={sceneState:{id:'role',epoch:0,revision:0}},resolveLoad,commits=0;
 const old={id:'old',sessionId:'role',epoch:0,revision:0,offset:0};
 const client=new Client({surface:'scene',getState:()=>state,isActive:()=>true,load:e=>e.id==='old'?new Promise(r=>resolveLoad=r):Promise.resolve({}),discard:async()=>({ok:true}),commit:async()=>{commits++;state.sceneState.revision++;return {ok:true};}});
 const previous=client.advance({appearanceEvents:[old]},0);await Promise.resolve();
 state={sceneState:{id:'role',epoch:1,revision:0}};client.update(state);
 const event={...old,id:'new',epoch:1};const current=client.advance({appearanceEvents:[event]},0);resolveLoad({});
 assert.equal(await previous,false);assert.equal(await current,true);assert.equal(commits,1);
});

test('old packages without bath rules receive generic steps and exactly-once care support',()=>{
 const behavior={actions:{hello:['你好']},home:[{id:'home',tag:'general',text:'你好'}]};
 const daily=require('../dist/runtime/daily-factory.cjs').createDaily({behavior,canon:{annotateLocal:line=>line}});
 assert.equal(daily.bathSteps.length,4);assert.equal(daily.cooldowns.bath,600000);assert.ok(daily.bathLine({settings:{}},2).text);assert.ok(daily.reaction({settings:{}},'bath').text);
 assert.equal(behavior.daily,undefined);
});
