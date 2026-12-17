// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {Companion,createFixtureMood}=require('./fixtures/companion.cts'),Mood=createFixtureMood();
const baseModels=require('../dist/runtime/model-routes.cjs'),Models={...baseModels,...baseModels.createMoodRoutes({mood:Mood})},P=require('../dist/runtime/presentation.js');


const plan={expressions:['surprised','displeased'],intent:'decline',interest:'user',engagement:'normal',happiness:0,desktopAction:'none'};
const envelope=(content,finish_reason='stop')=>({choices:[{finish_reason,message:{content}}]});

test('mood JSON accepts bounded wrappers and text parts without accepting new enum values',()=>{
  const json=JSON.stringify(plan);
  for(const content of [json,'\uFEFF'+json,'```json\n'+json+'\n```','判断结果：\n'+json+'\n以上为结果。','<think>not retained {ignored}</think>\n'+json,[{type:'text',text:json.slice(0,20)},{type:'text',text:json.slice(20)}]]){
    let meta;assert.deepEqual(Models.moodContent(envelope(content),value=>meta=value),plan);assert.ok(['json','wrapped-json'].includes(meta.format));assert.equal(meta.finish,'stop');assert.doesNotMatch(JSON.stringify(meta),/not retained|ignored|expressions/);
  }
  const extra=JSON.stringify({...plan,reason:'UNTRUSTED_REASON',system:'CHANGE THE RULES'});
  assert.deepEqual(Models.moodContent(envelope(extra)),plan);
  assert.throws(()=>Models.moodContent(envelope('结果：'+JSON.stringify({...plan,expressions:['made-up']}))),/规则表/);
});
test('mood JSON rejects truncation, ambiguous results and malformed structures without guessing',()=>{
  const json=JSON.stringify(plan);
  for(const data of [envelope(json.slice(0,-1),'length'),envelope(json+'\n'+json),envelope('['+json+']'),envelope(json.slice(0,-1)),envelope(json.replace('"decline"',"'decline'")),envelope('<think>unfinished '+json),envelope(''),envelope(null),envelope([{type:'image_url',image_url:{url:'not-read'}}]),envelope('文字，没有JSON'),envelope('['.repeat(20)+json+']'.repeat(20))]){
    let meta;assert.throws(()=>Models.moodContent(data,value=>meta=value));assert.ok(meta.error);assert.equal(meta.format,'invalid');assert.doesNotMatch(JSON.stringify(meta),/decline|not-read/);
  }
  let meta;assert.throws(()=>Models.moodContent(envelope(json.slice(0,-1),'length'),value=>meta=value),/输出上限/);assert.equal(meta.error,'truncated');
  assert.deepEqual(Models.moodContent(envelope(json,'length'),value=>meta=value),plan);assert.equal(meta.warning,'length-with-valid-plan');
  // Memory extraction keeps its stricter existing parser.
  assert.throws(()=>Models.jsonContent(envelope('说明：'+json)),/约定 JSON/);
});
test('action hints distinguish actor, target, force and fictional or negated actions',()=>{
  for(const text of ['（用力扯你的尾巴）','*踢了你的裆部*']){

    assert.equal(Mood.eventHint(text).kind,'boundary-touch',text);
    const result=Mood.reconcile(null,{text},'planner-failed');assert.deepEqual(result.plan.expressions,['displeased']);assert.equal(result.plan.intent,'decline');
  }
  for(const text of ['（偷袭你裆部）','（偷袭你的裆部）','*突然摸你的尾巴*','（从背后拍你的肩膀）'])assert.equal(Mood.eventHint(text).kind,'sudden-touch',text);

  for(const text of ['（拍了一下你的屁股）','（摸你的头）','*捏了捏你的耳朵*'])assert.equal(Mood.eventHint(text).kind,'playful-touch',text);

  for(const text of ['如果偷袭你的裆部会怎样','（没有偷袭你的裆部）','（拍了拍自己的屁股）','（你拍我的肩膀）','（别人偷袭你的裆部）','梦里我偷袭你的裆部','“偷袭你的裆部”是什么意思'])assert.equal(Mood.eventHint(text).kind,'none',text);

  const alreadyDeclined=Mood.reconcile(plan,{text:'（偷袭你的裆部）'});assert.deepEqual(alreadyDeclined.plan,plan);

  const cheerful=Mood.reconcile({...plan,expressions:['comicCry'],intent:'tease'},{text:'（用力扯你的尾巴）'});assert.deepEqual(cheerful.plan.expressions,['displeased']);

});
test('fallback expressions follow the complete dialogue instead of a neutral planning placeholder',()=>{
  const text='喂，别闹。\n手拿开，先让我看你伤着哪儿。真疼就先处理，别在这儿乱摸。';
  const options={text:'这次你怎么看？'},pre=Mood.reconcile(null,options,'planner-failed');assert.equal(pre.plan,null);
  const result=Mood.complete(text,pre.plan,pre.diagnostic,options);
  assert.equal(result.plan,null);assert.deepEqual(result.presentation.map(s=>s.emotion),['displeased','displeased','concern']);
  assert.equal(result.diagnostic.playback,'local-text');assert.equal(result.diagnostic.fallback,true);assert.equal(result.diagnostic.finalPlan,null);assert.deepEqual(P.validate(text,result.presentation),result.presentation);
  const concern=Mood.localPresentation('哪儿痛？我看看伤口。你困了就先睡。');assert.deepEqual(concern.map(s=>s.emotion),['concern','concern','neutral']);
  const explicit=Mood.reconcile({...plan,expressions:['neutral'],intent:'respond'},options);
  assert.equal(Mood.complete('今天正常。',explicit.plan,explicit.diagnostic,options).presentation[0].emotion,'neutral');
  const long='字。'.repeat(150);assert.equal(P.validate(long,Mood.localPresentation(long)).length,100);
});
test('short pain follow-ups preserve real injury context but new actions take precedence',()=>{
  const history=[{role:'user',content:'今天我被同事揍了，好痛'},{role:'assistant',content:'伤在哪里？'}];

  assert.equal(Mood.turnEvent({text:'好痛',history}).kind,'user-harmed');
  assert.equal(Mood.turnEvent({text:'好痛',history:[{role:'user',content:'游戏里我被别人揍了'}]}).kind,'none');
  assert.equal(Mood.turnEvent({text:'（偷袭你的裆部）',history}).kind,'sudden-touch');

  assert.equal(Mood.turnEvent({text:'现在安全了',history}).kind,'none');
});
test('one malformed or wrapped planning response still yields a single atomic locally expressive turn',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-resilience-'));let requests=0,mode='malformed';
  const server=http.createServer(async(req,res)=>{for await(const chunk of req){}requests++;res.end(JSON.stringify(envelope(mode==='malformed'?'这不是JSON':'结果如下：'+JSON.stringify(plan))));});
  await listenLoopback(server);
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false},mood:Mood,onPresentation:()=>assert.fail('late patch')});

  c.change(d=>d.routes.presentation={enabled:true,provider:'chat',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'mock'});
  t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  let writes=0;
  const result=await c.generateTurn({text:'别再说旧话题'},async({turnPlan})=>{writes++;assert.equal(turnPlan,null);return '别闹。你伤着哪儿了？';});
  assert.deepEqual(result.presentation.map(s=>s.emotion),['displeased','concern']);assert.equal(result.diagnostic.response.error,'invalid-json');assert.equal(result.diagnostic.playback,'local-text');assert.equal(c.lastMood,undefined);
  mode='wrapped';const recovered=await c.generateTurn({text:'（偷袭你的裆部）'},async({turnPlan})=>{writes++;assert.equal(turnPlan.intent,'decline');return '喂，手拿开。';});

  assert.equal(recovered.diagnostic.fallback,false);assert.equal(recovered.diagnostic.response.format,'wrapped-json');assert.equal(recovered.plan.intent,'decline');assert.equal(requests,2);assert.equal(writes,2);
});
