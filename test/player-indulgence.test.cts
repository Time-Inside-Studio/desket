// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const Mood=require('../dist/runtime/mood-plan.cjs'),Canon=require('../dist/runtime/canon.cjs'),AI=require('../dist/runtime/ai.cjs');
const Relationship=require('../dist/runtime/relationship.cjs'),Models=require('../dist/runtime/model-routes.cjs');
const {Companion}=require('../dist/runtime/companion-runtime.cjs');
const {CharacterSession}=require('../dist/runtime/character-state.cjs'),State=require('../dist/runtime/state.cjs'),presets=require('../dist/runtime/resource-presets.cjs');
const accepting={expressions:['wry'],intent:'accept',interest:'user',engagement:'normal'};
function finish(text,options={},plan=accepting){
  const pre=Mood.reconcile(plan,options);
  return Mood.complete(text,pre.plan,pre.diagnostic,options,{presentation:[Mood.span(0,text.length,'wry')]});
}
test('soft protests and sensitive touches preserve whole-turn acceptance and expressions',()=>{
  for(const prior of ['别闹。','别摸。','别碰，你这手又闲不住了。','别再拍了，停手。']){
    for(const text of ['别闹，给你就是了。','真拿你没办法，来吧。','别摸了。算了，让你摸。']){
      const options={text:'（摸示例角色的手）',history:[{role:'assistant',content:prior}]};
      const result=finish(text,options);
      assert.equal(result.text,text);assert.equal(result.plan.intent,'accept');assert.equal(result.presentation[0].emotion,'wry');
      assert.notEqual(result.diagnostic.fallbackLevel,'text');
    }
  }
  for(const text of ['（摸示例角色的裆部）','（反复摸示例角色的耳朵）']){
    // Unrecognized wording is left to the model, never turned into a forced refusal.
    const pre=Mood.reconcile(accepting,{text});assert.equal(pre.plan.intent,'accept');
    assert.equal(finish('别闹，给你就是了。',{text}).text,'别闹，给你就是了。');
  }
});
test('actual force, danger and serious stops still override a cheerful model result',()=>{
  for(const options of [
    {text:'（用力扯示例角色的尾巴）'},
    {text:'（摸示例角色的手），你正在开车'},
    {text:'（拍示例角色的屁股）',history:[{role:'assistant',content:'弄疼我了，停手。'}]}
  ]){
    const result=finish('真拿你没办法，来吧。',options);
    // Current force and danger cannot be waived by a generated acceptance.
    assert.match(result.text,/手拿开/);assert.equal(result.plan,null);
    assert.equal(Mood.reconcile(accepting,options).plan.intent,'decline');
  }
  for(const text of ['别摸了，到此为止。','别碰我，我不愿意。','给你摸手。别碰伤口，真的疼。','停手，明天再给你摸。','停手，不让你摸。']){
    const result=finish(text,{text:'（摸示例角色的手）'});assert.equal(result.text,text);assert.equal(result.presentation[0].emotion,'displeased');
  }
  const prior=[{role:'assistant',content:'正在开车，停手。'}];
  for(const text of ['现在已经在家里了，（摸示例角色的手）','现在工地休息，（摸示例角色的手）']){
    assert.equal(Mood.reconcile(accepting,{text,history:prior}).plan.intent,'accept');
  }
  assert.equal(Mood.reconcile(accepting,{text:'如果已经在家里，（摸示例角色的手）',history:prior}).plan.intent,'accept');
  assert.equal(Mood.reconcile(accepting,{text:'（摸示例角色的手）',history:[{role:'assistant',content:'游戏这关不行。'}]}).plan.intent,'accept');
  assert.equal(Mood.reconcile(accepting,{text:'现在已经在家，（摸示例角色的手）',history:[{role:'assistant',content:'弄疼我了，停手。'}]}).plan.intent,'decline');
});
test('chat, touch and both planner providers share the construction-break adaptation',()=>{
  const Touch=require('../dist/runtime/touch-dialogue.cjs'),Library=require('../dist/runtime/touch-library.cjs');
  const state=State.defaults(),config={scene:'工地休息'};
  const prompts=[Canon.profileSummary({text:'工地休息，脱裤子'}),Touch.buildPrompt({part:'hand',count:20,scene:config.scene}),Library.batchPrompt(Library.contextFor(state,'standing',config,'work'),[{part:'hand',count:1}]),Models.moodBody({provider:'chat',model:'mock'},Mood.context({text:'在工地休息',config})).messages[0].content,Models.moodBody({provider:'jev',model:'mock'},Mood.context({text:'在工地休息',config})).state.rules];
  for(const text of prompts){assert.match(text,/工地休息/);assert.match(text,/尴尬推辞可以接让步/);assert.match(text,/威胁/);}
  assert.match(Relationship.sceneInstruction,/工地休息不等于正在作业/);
});
test('a continuous teasing and clothing exchange retains local appearance events without extra requests',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-indulgence-')),calls=[];
  let step=0,failPlanner=false;
  const texts=['现在在工地休息，可以换件衣服吗？','求求你啦，现在换','【实际行动】\n（脱下他的上衣）','【实际行动】\n（坚持给他脱掉）','已经在家里了'];
  const lines=['想看就直说，我换就是了。','真拿你没办法，来吧。','你还真动手啊。行，我配合你。','别闹，给你就是了。','知道了，来吧。'];
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const part of req)raw+=part;
    const body=JSON.parse(raw);calls.push(body);
    const response=body.model==='planner'?(failPlanner?{expressions:['invalid']}:{...accepting,appearance:{signal:'neutral',basis:step<2?'instruction':'action',wear:'shirtless',timing:'after-action'}}):{segments:[{text:lines[step],emotion:'wry'}],appearanceSegment:0};
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(response)},finish_reason:'stop'}]}));
  });
  await listenLoopback(server);
  const baseUrl=`http://127.0.0.1:${server.address().port}/v1`,c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});
  t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  await c.command('route:save',{role:'presentation',enabled:true,provider:'chat',model:'planner',baseUrl});
  const settings={...State.defaults().settings,outfit:'work',adultMode:true},session=new CharacterSession(settings,'break','standing','desktop');
  const history=[{role:'assistant',content:'再这样我可不客气了，不想弄得难看。'}],saved=JSON.stringify(history);
  for(step=0;step<texts.length;step++){
    failPlanner=step===4;
    const text=texts[step],stats={settings:session.settings,energy:80},before=calls.length;
    const result=await c.generateTurn({text,history,stats,appearanceContext:session.context(presets),prepareAppearance:a=>session.prepare('turn-'+step,a,{...session.versions},presets)},({turnPlan,appearancePlan,signal})=>AI.replyTurn({text,history,stats,turnPlan,signal,config:{baseUrl,model:'dialogue',scene:step===4?'家中':'工地休息',appearancePlan}}));
    assert.equal(calls.length,before+2);assert.equal(result.text,lines[step]);assert.equal(result.presentation[0].emotion,'wry');
    assert.match(calls[before].messages[0].content,/尴尬推辞可以接让步/);
    assert.match(calls[before+1].messages.map(m=>m.content).join('\n'),/工地休息/);
    if(step===0){assert.ok(result.appearanceEvent);assert.equal(result.appearanceEvent.settings.outfit,'work');assert.equal(result.appearanceEvent.location,'break');assert.ok(session.validateEvent(result.appearanceEvent,presets));assert.ok(session.commit(result.appearanceEvent.id,result.appearanceEvent.revision));assert.equal(require('../dist/runtime/composition.js').wearing(presets,session.settings),'shirtless');}
    if(failPlanner){assert.equal(result.diagnostic.reason,'planner-failed');assert.equal(result.appearanceEvent,null);}
    history.push({role:'user',content:text},{role:'assistant',content:result.text});
  }
  assert.equal(JSON.stringify(history.slice(0,1)),saved);assert.equal(history.length,11);
});
