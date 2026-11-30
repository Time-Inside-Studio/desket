// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {createRoutineRuntime}=require('../../dist/runtime/plugins/routine-runtime.cjs'),{createRoutineHandle}=require('../../dist/runtime/platform/routine-service.cjs');
const {createStateContext}=require('../../dist/runtime/state.cjs'),{PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
function context(sleepPolicy){return createStateContext({characterId:'test.routine',adapter:'layered-v1',appearance:{composition:{assets:{},poses:{standing:{bodies:{coat:{default:'body'}},expressionEyes:{},expressionMouths:{}}}}},appearanceRules:{defaults:{outfit:'coat',pose:'standing'},outfitNames:{coat:'coat'},poseNames:{standing:'standing'},headNames:{none:'none'},waistNames:{none:'none'}},persona:{defaultPersona:'test'},services:{canon:{companionStory:()=>({}),annotateLocal:x=>x},dialogue:{action:(_s,id)=>({text:id}),context:(_s,id)=>({text:id}),part(){}},daily:{reaction(){},cooldowns:{}}},sleepPolicy});}
function repo(){let data={plugins:{}},revision=0;return {core:()=>({data:structuredClone(data),revision}),writeCore(next,r){assert.equal(revision,r);data=next;revision++;}};}
test('routine hot stop and restore change automatic sleep inside State without changing manual overrides or preferences',async()=>{
  const host=new PluginHost({repository:repo(),plugins:[require('../../dist/runtime/plugins/routine.cjs')]});await host.ready;
  const handle=createRoutineHandle(()=>host.get('character.routine','routine')),s=context(handle.automaticSleep),now=new Date(2026,10,9,23).getTime(),state=s.defaults(now);
  state.settings.sleepStart=22;state.settings.sleepEnd=7;state.settings.careMode='standard';const before=structuredClone(state.settings);
  handle.behavior.random=()=>0;assert.equal(s.sleeping(state,now),true);assert.equal(handle.behavior.step(now,{free:true}), 'walk');
  await host.toggle('base.routine',false,host.view().revision);assert.equal(s.sleeping(state,now),false);assert.equal(handle.behavior.step(now,{free:true}),'fixed');assert.deepEqual(state.settings,before);
  s.interact(state,'rest',now);assert.equal(s.sleeping(state,now),true);s.interact(state,'schedule',now);assert.equal(s.sleeping(state,now),false);
  state.energy=30;s.advance(state,now+3600000);assert.equal(state.energy,28.8);
  await host.toggle('base.routine',true,host.view().revision);assert.equal(s.sleeping(state,now),true);state.energy=30;state.lastUpdated=now;s.advance(state,now+3600000);assert.equal(state.energy,42);
  assert.equal(handle.orientation.choose(now,{pose:'standing',free:false}),'standing');assert.deepEqual(state.settings,before);
  s.dispose();handle.dispose();await host.dispose();
});
test('routine owns independent activity and proactive clocks; disposal silences old references',()=>{
  const runtime=createRoutineRuntime(),a=runtime.create({random:()=>0,now:0}),b=runtime.create({random:()=>.9,now:0});
  assert.equal(a.behavior.step(1,{free:true}),'walk');assert.equal(b.behavior.step(1,{free:true}),'idle');assert.notEqual(a.behavior,b.behavior);
  const input={now:20*60000,lastInteraction:0,state:{settings:{proactive:true,careMode:'light'},hunger:30,energy:80},blocked:false,dialogue:{context:(_s,id)=>({text:id})}};
  assert.deepEqual(a.proactive(input),{text:'hungry',proactive:true});assert.equal(a.proactive(input),null);assert.equal(b.proactive({...input,blocked:true}),null);assert.deepEqual(b.proactive(input),{text:'hungry',proactive:true});
  runtime.close();assert.equal(runtime.view().contexts,0);assert.equal(a.behavior.step(2000000,{free:true}),'fixed');assert.equal(a.proactive({...input,now:40*60000}),null);assert.throws(()=>runtime.create(),/已停止/);
});
test('stable handles use a new provider after reenable and cannot restart after character disposal',()=>{
  let provider=null,creates=0;const handle=createRoutineHandle(()=>provider);assert.equal(handle.behavior.step(0,{free:true}),'fixed');
  const make=()=>{const runtime=createRoutineRuntime();return {runtime,create(){creates++;return runtime.create({random:()=>0,now:0});},automaticSleep:runtime.automaticSleep};};
  provider=make();assert.equal(handle.behavior.step(0,{free:true}),'walk');const old=provider;old.runtime.close();provider=null;assert.equal(handle.behavior.step(0,{free:true}),'fixed');
  provider=make();assert.equal(handle.behavior.step(0,{free:true}),'walk');assert.equal(creates,2);handle.dispose();assert.equal(provider.runtime.view().contexts,0);assert.equal(handle.behavior.step(0,{free:true}),'fixed');assert.equal(creates,2);provider.runtime.close();
});
test('automatic sleep supports overnight, daytime and equal boundaries; invalid policies fail before running',()=>{
  const {automaticSleep}=require('../../dist/runtime/plugins/routine-policy.cjs'),state={settings:{autoSleep:true,sleepStart:22,sleepEnd:7}},at=hour=>new Date(2026,10,9,hour).getTime();
  for(const [hour,expected] of [[21,false],[22,true],[0,true],[6,true],[7,false]])assert.equal(automaticSleep(state,at(hour)),expected);
  state.settings.sleepStart=7;state.settings.sleepEnd=9;assert.equal(automaticSleep(state,at(7)),true);assert.equal(automaticSleep(state,at(9)),false);state.settings.sleepEnd=7;assert.equal(automaticSleep(state,at(7)),false);
  assert.throws(()=>context(false),/策略无效/);
});
