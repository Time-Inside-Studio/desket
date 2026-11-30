// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {createAppearanceDialogue}=require('../../dist/runtime/appearance-dialogue.cjs'),{createComposition}=require('../../dist/runtime/composition.js'),{createSubstateCatalog}=require('../../dist/runtime/substate-catalog-factory.cjs'),{createMood}=require('../../dist/runtime/mood-plan-factory.cjs');
const {Companion}=require('../../dist/runtime/companion-runtime.cjs');
function appearance(id){
  const rules={defaults:{outfit:'coat',pose:'standing'},outfitNames:{coat:id+' coat'},poseNames:{standing:id+' standing',sitting:id+' sitting'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]};
  const pose={bodies:{coat:{default:'body'}},headwear:{},waist:{},eyes:{},mouths:{},expressionEyes:{},expressionMouths:{}};
  const art={composition:{assets:{body:{file:id+'.png'}},poses:{standing:pose,sitting:structuredClone(pose)}}};
  const pack={read:()=>art,catalog:()=>({assets:[{id:'body',source:id==='a'?'湿身.png':'身体.png',category:'body'}]}),file:()=>__filename};
  const composition=createComposition({rules}),substates=createSubstateCatalog({pack,composition}),edits={entries:{},substates:{}};
  const view={settings:{outfit:'coat',pose:'standing',headwear:'none',waist:'none',shoes:false,outfitSubstates:{},adultMode:false},location:'home',locks:{}};
  return {composition,substates,edits,view,api:createAppearanceDialogue({composition,substates}),dispose:()=>composition.dispose()};
}
function mood(id){return createMood({pack:{read:key=>({behavior:{mood:{}},relationship:{instruction:id+' relationship'}})[key]},canon:{profile:{identity:{summary:id},styleRules:[],worldview:[]},buildContext:()=>({})}});}
function companion(t,id,substates,Class=Companion){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-appearance-feedback-')),c=new Class({root,mood:mood(id),substates});
  t.after(async()=>{c.stop();await c.drain();fs.rmSync(root,{recursive:true,force:true});});return c;
}
function options(automatic,text='切换状态'){return {text,appearanceContext:{automatic,outfit:'coat',pose:'standing',wear:'full',location:'home',body:{arousal:'normal',surface:'dry'},locks:{},candidates:{coat:{standing:[]}},substateCandidates:[]}};}
test('cold manual wrapper and explicit factory never import legacy Composition or substate modules',()=>{
  const file=require.resolve('../../dist/runtime/appearance-dialogue.cjs'),module={exports:{}};
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,require:id=>{throw Error('legacy '+id);}});
  assert.equal(typeof module.exports.reply,'function');const a=appearance('a');try{const api=module.exports.createAppearanceDialogue(a);assert.match(api.reply(a.view,a.view,{resetBody:true},a.edits).text,/湿/);}finally{a.dispose();}
});
test('manual feedback uses A/B selected asset traits without active or legacy services',()=>{
  const a=appearance('a'),b=appearance('b'),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;let reads=0;Packs.active=()=>{reads++;throw Error('unexpected active');};
  try{
    const first=a.api.reply(a.view,a.view,{resetBody:true},a.edits),second=b.api.reply(b.view,b.view,{resetBody:true},b.edits);assert.match(first.text,/湿/);assert.match(second.text,/恢复平常/);
    assert.deepEqual({source:first.source,kind:first.kind,emotion:first.emotion},{source:'appearance-manual',kind:'local',emotion:'neutral'});first.text='changed';assert.match(a.api.reply(a.view,a.view,{pause:true},a.edits).text,/湿/);assert.equal(reads,0);
  }finally{Packs.active=active;a.dispose();b.dispose();}
});
test('manual response describes committed fields and locks without modifying views or issuing no-op text',()=>{
  const f=appearance('b');try{
    const before=structuredClone(f.view),after=structuredClone(before);after.settings.pose='sitting';after.settings.shoes=true;after.location='festival';const saved=structuredClone([before,after]);
    const result=f.api.reply(before,after,{pose:'sitting'},f.edits);assert.match(result.text,/坐/);assert.match(result.text,/祭典/);assert.match(result.text,/鞋穿/);assert.deepEqual([before,after],saved);
    assert.equal(f.api.reply(before,before,{pose:'sitting'},f.edits),null);const locked={...before,locks:{body:true}};assert.match(f.api.reply(before,locked,{lock:'body'},f.edits).text,/保持/);assert.match(f.api.reply(locked,before,{unlock:'all'},f.edits).text,/放松/);
  }finally{f.dispose();}
});
for(const automatic of [false,true])test((automatic?'planner-failed':'automatic-disabled')+': explicit A/B recognition controls held notices and local fallback independently',async t=>{
  const calls={a:[],b:[]},a=companion(t,'a',{visualRequest:text=>{calls.a.push(text);return true;}}),b=companion(t,'b',{visualRequest:text=>{calls.b.push(text);return false;}});
  if(automatic)for(const c of [a,b]){c.change(d=>d.routes.presentation={provider:'chat',enabled:true,baseUrl:'http://127.0.0.1:1/v1',model:'never-called'});c.moodRoutes.planMood=async()=>{throw Error('controlled-planning-failure');};}
  let generatedA=0,generatedB=0;const input=options(automatic,automatic?'聊天':'切换状态');if(automatic)input.currentInput={action:'切换状态'};
  const [ra,rb]=await Promise.all([a.generateTurn(input,async()=>{generatedA++;return 'A 正常回应';}),b.generateTurn(input,async()=>{generatedB++;return 'B 正常回应';})]);
  for(const r of [ra,rb]){assert.equal(r.appearanceOutcome.reason,automatic?'planner-failed':'automatic-disabled');assert.equal(r.appearanceEvent,null);assert.equal(r.appearanceOutcome.status,'held');}
  assert.equal(ra.appearanceOutcome.recognized,true);assert.match(ra.appearanceNotice,/外观提示/);assert.match(ra.text,/没完成/);assert.equal(generatedA,0);
  assert.equal(rb.appearanceOutcome.recognized,false);assert.equal(rb.appearanceNotice,'');assert.equal(rb.text,'B 正常回应');assert.equal(generatedB,1);assert.deepEqual(calls,{a:['切换状态'],b:['切换状态']});
});
test('explicit Companion diagnostics never require the compatibility substate module',async t=>{
  const file=require.resolve('../../dist/runtime/companion-runtime.cjs'),module={exports:{}},local=createRequire(file);vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,AbortController,AbortSignal,require:id=>{assert.notEqual(id,'./substate-catalog.cjs');return local(id);}});
  const c=companion(t,'a',{visualRequest:()=>true},module.exports.Companion);const result=await c.generateTurn(options(false),async()=>{throw Error('unexpected generation');});assert.equal(result.appearanceOutcome.recognized,true);
  c.change(d=>d.routes.presentation={provider:'chat',enabled:true,baseUrl:'http://127.0.0.1:1/v1',model:'never-called'});c.moodRoutes.planMood=async()=>{throw Error('controlled-planning-failure');};assert.equal((await c.generateTurn(options(true),async()=>{throw Error('unexpected generation');})).appearanceOutcome.reason,'planner-failed');
});
test('cancelled A generation cannot return late feedback while B still reports its own recognized action',async t=>{
  const a=companion(t,'a',{visualRequest:()=>false}),b=companion(t,'b',{visualRequest:()=>true});let release,entered;const ready=new Promise(resolve=>entered=resolve),abort=new AbortController();
  const pending=a.generateTurn({...options(false),signal:abort.signal},async()=>{entered();return new Promise(resolve=>release=resolve);});const rejected=assert.rejects(pending,/取消/);await ready;abort.abort();release('迟到反馈');await rejected;
  const result=await b.generateTurn(options(false),async()=>{throw Error('unexpected generation');});assert.equal(result.appearanceOutcome.recognized,true);assert.match(result.appearanceNotice,/自动外观变化已关闭/);assert.equal(a.lastMood,undefined);
});
test('invalid explicit feedback dependencies reject before opening any user store',()=>{
  const f=appearance('a');try{for(const overrides of [{composition:null},{substates:null},{composition:{}},{substates:{}}])assert.throws(()=>createAppearanceDialogue({...f,...overrides}),/缺少/);for(const substates of [null,{}, {visualRequest:1}])assert.throws(()=>new Companion({root:'unused',mood:mood('a'),substates}),/缺少/);}finally{f.dispose();}
});
