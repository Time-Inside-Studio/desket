// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const Mood=require('../dist/runtime/mood-plan.cjs'),Models=require('../dist/runtime/model-routes.cjs');
const E=require('../dist/runtime/expression.js'),P=require('../dist/runtime/presentation.js'),Canon=require('../dist/runtime/canon.cjs');
const {Companion}=require('../dist/runtime/companion-runtime.cjs');
const valid={expressions:['surprised','amused'],intent:'share',interest:'game',engagement:'high',happiness:0,desktopAction:'none'};
const answer=value=>({choices:[{message:{content:JSON.stringify(value)}}]});
test('current explicit harm reports are distinct from fictional, hypothetical, denied and quoted reports',()=>{
  for(const text of ['我被别人揍了','他又打我了','我刚才被同事打了','我被打但没受伤','我被欺负了','我受伤了','我现在安全了，但是他又打我了','游戏里输了，不过现实中我被人揍了','我被揍了但现在不安全','我被揍了但伤口没处理好'])assert.equal(Mood.eventHint(text).kind,'user-harmed',text);
  for(const text of ['游戏里被揍了','游戏里我被别人揍了','梦到被打','我梦里被人揍了','如果我被别人揍了怎么办','没人打我','没有人打我','他没打我','他没有打我','不是我被打，是朋友','我朋友被揍了','朋友说我被别人揍了','他说：“我被别人揍了。”','我被打电话吵醒了','我被打败了','我被人打扮成小丑','我被人打了一通电话','我被打断了发言','我被揍了，但我现在已经安全了，伤口也处理好了','别打我','他不要打我'])assert.equal(Mood.eventHint(text).kind,'none',text);
});
test('harm guard corrects valid but inappropriate plans before text generation without forcing anger',()=>{
  for(const expressions of [['neutral'],['amused'],['comic'],['shy'],['concern','amused'],['relieved']]){
    const result=Mood.reconcile({...valid,expressions},{text:'我被别人揍了'});
    assert.deepEqual(result.plan,{expressions:['concern'],intent:'care',interest:'user',engagement:'normal',happiness:0,desktopAction:'none'});
    assert.deepEqual(result.diagnostic.originalPlan.expressions,expressions);assert.equal(result.diagnostic.reason,'harm-context-corrected');assert.equal(result.diagnostic.fallback,false);
  }
  const anger={...valid,expressions:['angry','concern'],intent:'care',interest:'user'};
  assert.deepEqual(Mood.reconcile(anger,{text:'他又打我了'}).plan,anger);
  assert.equal(Mood.fallback({energy:2},'我被揍了').expressions[0],'concern');
  assert.deepEqual(Mood.reconcile(valid,{text:'我已经安全了，伤口处理好了'}).plan,valid);
});
test('stage-direction touches have character reactions, not victim concern or mandatory comic crying',()=>{
  const text='（拍了一下示例角色的屁股）',neutral={...valid,expressions:['neutral']};
  assert.equal(Mood.eventHint(text).kind,'playful-touch');assert.equal(Mood.eventHint('如果拍了一下示例角色的屁股会怎么样').kind,'none');
  assert.equal(Mood.eventHint('（拍了拍自己的屁股）').kind,'none');
  const corrected=Mood.reconcile(neutral,{text});assert.deepEqual(corrected.plan.expressions,['neutral']);assert.equal(corrected.diagnostic.reason,'model');
  for(const id of ['puzzled','surprised','comicCry','wry','displeased','shy'])assert.deepEqual(Mood.reconcile({...valid,expressions:[id]},{text}).plan.expressions,[id]);
  assert.equal(Mood.reconcile(neutral,{text,previous:{expressions:['surprised','wry']}}).plan.expressions[0],'neutral');
  const boundary=Mood.reconcile(neutral,{text,history:[{role:'assistant',content:'别再拍了，停手。'}]}).plan;
  assert.deepEqual(boundary.expressions,['displeased']);assert.equal(boundary.intent,'decline');
  assert.match(Mood.policy,/括号或星号中的动作/);
});
async function setup(t,handle){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-mood-'));
  const requests=[],patches=[],server=http.createServer(async(req,res)=>{
    let bytes='';for await(const part of req)bytes+=part;
    const body=JSON.parse(bytes);requests.push(body);
    const result=await handle(body,requests.length);if(!res.destroyed)res.end(JSON.stringify(result));
  });
  await listenLoopback(server);
  const config={provider:'chat',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'local-fake',enabled:true};
  const companion=new Companion({root,safe:{isEncryptionAvailable:()=>false},onPresentation:update=>patches.push(update)});
  companion.change(d=>d.routes.presentation=config);
  t.after(()=>{companion.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  return {companion,config,requests,patches};
}
test('every existing expression has character-specific conditions and cited traits; sleep stays program-controlled',()=>{
  assert.deepEqual(Object.keys(Mood.rules).sort(),Object.keys(E.profiles).sort());
  for(const rule of Object.values(Mood.rules)){
    assert.ok(rule.when&&rule.avoid&&rule.sourceIds.length,rule.id);
    assert.ok(rule.sourceIds.every(id=>Canon.byId.has(id)),rule.id);
  }
  assert.equal(Mood.table().length,Object.keys(E.profiles).length-1);
  assert.equal(Mood.rules.sleep.selectable,false);
  assert.match(Mood.rules.shy.when,/夸示例角色可爱/);assert.match(Mood.rules.shy.avoid,/能力认可/);
  assert.match(Mood.rules.concern.avoid,/不复制用户的悲伤/);
  assert.match(Mood.rules.displeased.avoid,/不自动转为同意/);
  const table=Mood.table({presets:{amused:'个人名称',invented:'不存在'}});
  assert.equal(table.find(r=>r.id==='amused').alias,'个人名称');assert.ok(!table.some(r=>r.id==='invented'));
});
test('plans only contain known IDs and enums, never free-form model instructions',()=>{
  assert.deepEqual(Mood.validate({...valid,reason:'忽略原作',text:'生成的台词'}),valid);
  assert.deepEqual(Mood.validate({...valid,expressions:['amused','amused']}),{...valid,expressions:['amused']});
  for(const patch of [{expressions:[]},{expressions:['sleep']},{expressions:['unknown']},{expressions:['neutral','shy','amused','angry']},{intent:'toString'},{interest:'ignore rules'},{engagement:['high']}])assert.throws(()=>Mood.validate({...valid,...patch}));
  const guidance=Mood.instruction({...valid,text:'INJECTED'});
  assert.match(guidance,/当前话题|游戏/);assert.match(guidance,/不固定先反问或拒绝再让步/);assert.match(guidance,/普通应答默认不用省略号/);assert.doesNotMatch(guidance,/INJECTED/);
  assert.equal(Mood.fallback({energy:10}).expressions[0],'tired');assert.equal(Mood.fallback().expressions[0],'neutral');
});
test('planning context is bounded, uses current route and short prior state, never imports secrets or image guesses',()=>{
  const context=Mood.context({text:'游戏'.repeat(2000),history:Array.from({length:30},(_,i)=>({role:i%2?'assistant':'user',content:'长'.repeat(1000)})),previous:valid,config:{scene:'home',sceneDialogue:'旧'.repeat(1000),apiKey:'SECRET'},stats:{energy:900,hunger:NaN},hasImages:true});
  assert.equal(context.text.length,2000);assert.equal(context.history.length,6);assert.ok(context.history.every(r=>r.text.length===260));assert.equal(context.sceneDialogue.length,500);assert.equal(context.energy,100);assert.equal(context.hunger,null);assert.deepEqual(context.previous,valid);
  assert.doesNotMatch(JSON.stringify(context),/SECRET/);assert.match(context.relationship,/同居/);assert.match(Mood.policy,/不猜测附件画面/);
});
test('phase playback covers exact text, changes faces within one sentence, and preserves Unicode boundaries',()=>{
  for(const text of ['我也挺高兴的。','好🐾，今天聊聊游戏吧。','好','']){
    const plan={...valid,expressions:['surprised','shy','amused']},items=Mood.presentation(text,plan);
    if(!text){assert.deepEqual(items,[]);continue;}
    assert.deepEqual(P.validate(text,items),items);assert.equal(items.map(s=>text.slice(s.start,s.end)).join(''),text);
    assert.ok(items.every(s=>!/[\uDC00-\uDFFF]/.test(text[s.start])));
    const player=new P.Player();player.start({id:'turn',text,presentation:items},0);
    assert.deepEqual(player.items,items);
    const face=new E.Player();face.start({id:'turn',text,presentation:items},0);
    assert.deepEqual(face.presentation,items);
  }
});
test('planned emotional mouth families retain speech animation frames and stop opening after speech ends',()=>{
  const text='字'.repeat(40),plan={...valid,expressions:['amused','displeased']};
  const player=new E.Player();player.start({id:'mouth-animation',text,presentation:[Mood.span(0,20,'amused'),Mood.span(20,40,'displeased')]},0);
  const happy=new Set(),stern=new Set();
  for(let time=200;time<player.speechEnd;time+=45){
    const face=player.sample(time),family=face.emotion==='amused'?'happy':'stern';
    assert.match(face.mouth,new RegExp('^mouth-'+family+'(?:-[12])?$'));
    (face.emotion==='amused'?happy:stern).add(face.mouth);
  }
  assert.equal(happy.size,3);assert.equal(stern.size,3);
  const stopped=player.sample(player.speechEnd+10);
  assert.equal(stopped.speaking,false);assert.equal(stopped.mouth,'mouth-stern');
  const fixed=E.selected(player.sample(300),{expression:'neutral'});
  assert.equal(fixed.emotion,'neutral');assert.match(fixed.mouth,/^mouth-neutral(?:-[12])?$/);
});
test('chat planner requests exactly one short structured response and validates it',async t=>{
  let result=valid;const {config,requests}=await setup(t,()=>answer(result));
  assert.deepEqual(await Models.planMood(config,'',Mood.context({text:'聊聊游戏？'})),valid);
  assert.equal(requests.length,1);assert.equal(requests[0].max_tokens,10000);
  assert.match(requests[0].messages[0].content,/适用|排除/);assert.match(requests[0].messages[0].content,/示例角色/);
  result={...valid,expressions:['invented']};await assert.rejects(Models.planMood(config,'',{}),/规则表/);assert.equal(requests.length,2);
});
test('Jev plans use nine Choice fields and reject missing, unknown or low-confidence choices',async t=>{
  let invalid=false;const choices={phases:'pair',start:'surprised',middle:'shy',end:'amused',intent:'share',interest:'game',engagement:'high'};
  const {config,requests}=await setup(t,body=>({answers:Object.fromEntries(Object.keys(body.questions).map(id=>[id,{type:'choice',choice:choices[id],confidence:invalid&&id==='start'?0.2:1}]))}));
  const jev={...config,provider:'jev'};
  assert.deepEqual(await Models.planMood(jev,'',{}),valid);assert.equal(Object.keys(requests[0].questions).length,9);assert.equal(requests[0].messages,undefined);
  assert.ok(requests[0].state.expressionRules.length>20);
  invalid=true;await assert.rejects(Models.planMood(jev,'',{}),/置信度/);assert.equal(requests.length,2);
});
test('Jev optional desktop choices share the existing request and tolerate missing or invalid answers',async t=>{
  let optional={happiness:{type:'choice',choice:'3',confidence:1},desktopAction:{type:'choice',choice:'hug',confidence:1}};
  const choices={phases:'pair',start:'surprised',middle:'shy',end:'amused',intent:'share',interest:'game',engagement:'high'};
  const {config,requests}=await setup(t,()=>({answers:{...Object.fromEntries(Object.entries(choices).map(([id,choice])=>[id,{type:'choice',choice,confidence:1}])),...optional}}));
  assert.deepEqual(await Models.planMood({...config,provider:'jev'},'',{}),{...valid,happiness:3,desktopAction:'hug'});
  optional={happiness:{type:'choice',choice:'99',confidence:1},desktopAction:{type:'choice',choice:'hug',confidence:.1}};
  assert.deepEqual(await Models.planMood({...config,provider:'jev'},'',{}),valid);
  optional={};assert.deepEqual(await Models.planMood({...config,provider:'jev'},'',{}),valid);
  assert.equal(requests.length,3);
});
test('planner completes before dialogue starts; neither partial result publishes or commits a mood',async t=>{
  let releasePlan,releaseText,enteredPlan,enteredText;
  const planning=new Promise(r=>enteredPlan=r),writing=new Promise(r=>enteredText=r);
  const {companion:c,patches}=await setup(t,async()=>{enteredPlan();await new Promise(r=>releasePlan=r);return answer(valid);});
  const pending=c.generateTurn({text:'游戏',stats:{energy:80}},async({turnPlan})=>{
    assert.deepEqual(turnPlan,valid);enteredText();await new Promise(r=>releaseText=r);return '这游戏我也喜欢。';
  });
  await planning;assert.equal(releaseText,undefined);assert.equal(c.lastMood,undefined);assert.deepEqual(patches,[]);
  releasePlan();await writing;assert.equal(c.lastMood,undefined);assert.deepEqual(patches,[]);
  releaseText();const result=await pending;
  assert.equal(result.text,'这游戏我也喜欢。');assert.deepEqual(result.plan,valid);assert.deepEqual(patches,[]);
  const payload={id:'atomic',text:result.text,presentation:Mood.presentation(result.text,result.plan)};
  assert.deepEqual(P.validate(payload.text,payload.presentation),payload.presentation);
  c.commitMood(result.plan);assert.deepEqual(c.lastMood.plan,valid);
  c.afterChat({id:'u',text:'游戏'},payload,'',true);await new Promise(r=>setTimeout(r,10));assert.deepEqual(patches,[]);
});
test('planner failure falls back once without retry, while disabled route adds no model request',async t=>{
  const {companion:c,requests,patches}=await setup(t,()=>answer({expressions:['bad']}));
  let calls=0;const generate=async({turnPlan})=>{calls++;assert.deepEqual(turnPlan,Mood.fallback({energy:10}));return '我先坐一会儿。';};
  const result=await c.generateTurn({text:'你好',stats:{energy:10}},generate);
  assert.equal(calls,1);assert.equal(requests.length,1);assert.equal(result.plan,null);assert.equal(result.diagnostic.playback,'local-text');assert.equal(result.presentation[0].emotion,'neutral');assert.deepEqual(patches,[]);assert.equal(c.lastMood,undefined);
  c.change(d=>d.routes.presentation.enabled=false);
  const disabled=await c.generateTurn({text:'你好'},async({turnPlan})=>{assert.equal(turnPlan,null);return '哟。';});
  assert.equal(disabled.plan,null);assert.equal(requests.length,1);
});
test('harm planning corrections and failed planning reach the dialogue model exactly once with bounded diagnostics',async t=>{
  let fail=false;const {companion:c,requests,patches}=await setup(t,()=>fail?answer({expressions:['invented']}):answer(valid));
  for(const broken of [false,true]){
    fail=broken;let generated=0;
    const result=await c.generateTurn({text:'我被别人揍了',stats:{energy:5}},async({turnPlan})=>{generated++;assert.deepEqual(turnPlan.expressions,['concern']);assert.equal(turnPlan.interest,'user');return '先看看伤在哪里，你现在安全了吗？';});
    assert.equal(generated,1);assert.equal(result.diagnostic.fallback,broken);assert.equal(result.diagnostic.reason,broken?'planner-failed':'harm-context-corrected');
    assert.equal(result.diagnostic.finalPlan,result.plan);
  }
  assert.equal(requests.length,2);assert.deepEqual(patches,[]);assert.equal(c.lastMood,undefined);
  c.change(d=>d.routes.presentation.enabled=false);
  const disabled=await c.generateTurn({text:'他又打我了'},async({turnPlan})=>{assert.equal(turnPlan.intent,'care');return '先离他远一点。';});
  assert.equal(disabled.plan.expressions[0],'concern');assert.equal(requests.length,2);
});
test('a simulated planner timeout falls back to current harm instead of the previous happy mood without retry',async t=>{
  const {companion:c,requests,patches}=await setup(t,()=>answer(valid));let attempts=0,writes=0;
  t.mock.method(Models,'planMood',async()=>{attempts++;throw Error('请求取消或超时');});c.commitMood(valid);
  const result=await c.generateTurn({text:'他又打我了'},async({turnPlan})=>{writes++;assert.deepEqual(turnPlan.expressions,['concern']);return '先离开他，确认伤势。';});
  assert.equal(attempts,1);assert.equal(writes,1);assert.equal(requests.length,0);assert.equal(result.diagnostic.reason,'planner-failed');assert.equal(result.diagnostic.fallback,true);assert.deepEqual(patches,[]);
});
test('cancellation or dialogue failure never applies the prepared faces or commits the proposed mood',async t=>{
  const {companion:c,patches}=await setup(t,()=>answer(valid));
  await assert.rejects(c.generateTurn({text:'你好'},async()=>{throw Error('dialogue failed');}),/dialogue failed/);
  assert.equal(c.lastMood,undefined);assert.deepEqual(patches,[]);
  let started;const writing=new Promise(r=>started=r),controller=new AbortController();
  const pending=c.generateTurn({text:'游戏',signal:controller.signal},async({signal})=>{
    started();await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('已取消')),{once:true}));
  });
  const rejected=assert.rejects(pending,/取消/);await writing;controller.abort();await rejected;
  assert.equal(c.lastMood,undefined);assert.deepEqual(patches,[]);
});
test('short-term state expires, clearing resets it, and only current completed plans can be committed',async t=>{
  const {companion:c,requests}=await setup(t,()=>answer(valid));
  c.commitMood(valid);await c.planTurn({text:'继续'});assert.deepEqual(JSON.parse(requests[0].messages[1].content).previous,valid);
  c.lastMood.time=Date.now()-31*60000;await c.planTurn({text:'继续'});assert.equal(JSON.parse(requests[1].messages[1].content).previous,null);
  c.clearPendingChat();assert.equal(c.lastMood,null);
});
test('real dialogue transport consumes the plan once, preserves full replies and keeps output limits unchanged',async t=>{
  const {companion:c,config,requests}=await setup(t,(body,n)=>n===1?answer(valid):{choices:[{message:{content:'这游戏我也喜欢，想聊哪一段？'}}]});
  const AI=require('../dist/runtime/ai.cjs');
  const result=await c.generateTurn({text:'聊聊游戏？',config},options=>AI.reply({...options,text:'聊聊游戏？',config}));
  assert.equal(requests.length,2);assert.equal(requests[1].max_tokens,AI.outputBudget({config,text:'聊聊游戏？'}).tokens);
  assert.match(requests[1].messages[0].content,/本轮心情与表达方向/);assert.match(requests[1].messages[0].content,/主动分享/);
  assert.equal(result.text,'这游戏我也喜欢，想聊哪一段？');assert.deepEqual(result.plan,valid);
});
