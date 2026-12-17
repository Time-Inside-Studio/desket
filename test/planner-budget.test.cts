// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {Companion,createFixtureMood,createFixtureAI}=require('./fixtures/companion.cts'),Mood=createFixtureMood();
const baseModels=require('../dist/runtime/model-routes.cjs'),Models={...baseModels,...baseModels.createMoodRoutes({mood:Mood})},Limits=require('../dist/runtime/generation-limits.cjs');

const {Store,defaults}=require('../dist/runtime/companion-store.cjs');

const plan={expressions:['shy','wry'],intent:'respond',interest:'user',engagement:'normal',happiness:0,desktopAction:'none'};
async function setup(t,handler){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-plan-budget-')),calls=[];
  const server=http.createServer(async(req,res)=>{let text='';for await(const part of req)text+=part;const body=JSON.parse(text);calls.push(body);await handler(body,res);});
  await listenLoopback(server);
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});
  t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  return {root,c,calls,config:{provider:'chat',enabled:true,model:'mock-planner',baseUrl:`http://127.0.0.1:${server.address().port}/v1`}};
}
function response(res,content=JSON.stringify(plan),finish='stop',usage){res.end(JSON.stringify({choices:[{finish_reason:finish,message:{content}}],usage}));}
test('planning settings accept custom integers, migrate old files and persist independent route limits',async t=>{
  const {root,c,config,calls}=await setup(t,(_b,res)=>response(res));
  const old=defaults();delete old.routes.presentation.maxOutputTokens;delete old.routes.presentation.timeoutMs;
  fs.writeFileSync(path.join(root,'old.json'),JSON.stringify(old));const migrated=new Store(path.join(root,'old.json'));
  assert.equal(migrated.fatal,false);assert.equal(migrated.data.routes.presentation.maxOutputTokens,10000);assert.equal(migrated.data.routes.presentation.timeoutMs,12000);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'old.json'))).routes.presentation.maxOutputTokens,undefined,'load does not rewrite a user save');
  await c.command('route:save',{role:'presentation',...config,maxOutputTokens:1536,timeoutMs:17500});
  const reloaded=new Store(c.store.file);assert.equal(reloaded.data.routes.presentation.maxOutputTokens,1536);assert.equal(reloaded.data.routes.presentation.timeoutMs,17500);
  await c.command('route:save',{role:'presentation',model:'changed'});assert.equal(c.view().routes.presentation.maxOutputTokens,1536);
  for(const maxOutputTokens of [0,-1,Number.MAX_SAFE_INTEGER+1,256.5,'1024',null])await assert.rejects(c.command('route:save',{role:'presentation',maxOutputTokens}));
  for(const timeoutMs of [0,999,600001,1500.5,'12000',null])await assert.rejects(c.command('route:save',{role:'presentation',timeoutMs}));
  assert.equal(Limits.planningTimeout(600000),600000);
  assert.equal(c.view().routes.presentation.maxOutputTokens,1536);assert.equal(calls.length,0);
  await c.command('route:save',{role:'presentation',maxOutputTokens:65536});
  assert.equal(new Store(c.store.file).data.routes.presentation.maxOutputTokens,65536);
  for(const n of [1,64,128,256,1536,32769,65536,100000])assert.equal(Limits.planningLimit(n),n);
});
test('planning prompt is shorter and retains rule conditions, dependencies and current context',()=>{
  const context=Mood.context({text:'示例角色，你好可爱。',previous:plan});
  const body=Models.moodBody({provider:'chat',model:'mock'},context);
  const table=Mood.table(),compact=table.map(({id,when,avoid,dependencies})=>({id,when,avoid,...(dependencies.length?{dependencies}:{})}));

  assert.ok(JSON.stringify(compact).length<JSON.stringify(table).length*.85);
  assert.ok(body.messages[0].content.includes(JSON.stringify(compact)));
  assert.ok(body.messages[0].content.includes(Mood.planningPolicy));

  for(const rule of Mood.table()){assert.ok(body.messages[0].content.includes(rule.when));assert.ok(body.messages[0].content.includes(rule.avoid));}
  for(const term of ['self-fatigue','actual-activity','resolved-concern','明确边界'])assert.ok(body.messages[0].content.includes(term),term);

  assert.deepEqual(JSON.parse(body.messages[1].content),context);assert.equal(body.max_tokens,10000);
  assert.ok(Models.moodBody({provider:'chat',model:'mock'},context,{presets:{shy:'自定义害羞提示'}}).messages[0].content.includes('自定义害羞提示'));
  const jev=Models.moodBody({provider:'jev',model:'mock',maxOutputTokens:4096},context);assert.equal(jev.max_tokens,undefined);assert.equal(Object.keys(jev.questions).length,9);
});
test('adequate planning budget preserves shyness with exactly two calls; exhaustion never retries',async t=>{
  let mode='normal';const {c,config,calls}=await setup(t,(body,res)=>{
    if(body.model==='dialogue')return response(res,'坐吧，我听着。');
    const exhausted=body.max_tokens<=256||mode==='exhausted';
    response(res,exhausted?'':JSON.stringify(plan),exhausted?'length':mode==='complete-at-limit'?'length':'stop',{completion_tokens:exhausted?body.max_tokens:340,completion_tokens_details:{reasoning_tokens:200}});
  });
  await c.command('route:save',{role:'presentation',...config});
  const AI=createFixtureAI(Mood);

  const turn=()=>c.generateTurn({text:'示例角色，你好可爱。',stats:{energy:80}},args=>AI.replyTurn({...args,config:{...config,model:'dialogue',maxOutputTokens:1536},key:'',text:'示例角色，你好可爱。'}));
  for(const variant of ['normal','complete-at-limit']){
    mode=variant;const before=calls.length,r=await turn();assert.equal(calls.length,before+2);assert.equal(calls[before].max_tokens,10000);assert.equal(r.presentation[0].emotion,'shy');
    assert.equal(r.diagnostic.response.maxOutputTokens,10000);assert.equal(r.diagnostic.response.outputTokens,340);assert.equal(r.diagnostic.response.reasoningTokens,200);
    if(variant==='complete-at-limit')assert.equal(r.diagnostic.response.warning,'length-with-valid-plan');
  }
  mode='exhausted';const before=calls.length,r=await turn();assert.equal(calls.length,before+2);assert.equal(r.diagnostic.response.error,'truncated');assert.equal(r.plan,null);assert.equal(r.text,'坐吧，我听着。');
  mode='normal';await c.command('route:save',{role:'presentation',maxOutputTokens:2304});const custom=await turn();assert.equal(calls.at(-2).max_tokens,2304);assert.equal(custom.presentation[0].emotion,'shy');
});
test('default planner accepts a response arriving after the old five-second deadline',async t=>{
  const {config,calls}=await setup(t,async(_body,res)=>{await new Promise(r=>setTimeout(r,5150));response(res);});
  assert.deepEqual(await Models.planMood(config,'',Mood.context({text:'你好可爱'})),plan);assert.equal(calls.length,1);
});
test('configured deadline and explicit cancellation stop the sole planning attempt',async t=>{
  let arrived;const {config,calls}=await setup(t,async()=>{arrived?.();});
  await assert.rejects(Models.planMood({...config,timeoutMs:1000},'',{}),/超时/);assert.equal(calls.length,1);
  const controller=new AbortController(),ready=new Promise(r=>arrived=r);
  const pending=Models.planMood(config,'',{},controller.signal),rejected=assert.rejects(pending,/取消/);await ready;controller.abort();await rejected;assert.equal(calls.length,2);
});
