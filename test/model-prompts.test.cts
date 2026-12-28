const {listenLoopback}=require('../tools/loopback-port.cts');
const {test,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const Prompts=require('../dist/runtime/model-prompts.js'),Content=require('../dist/runtime/model-content.cjs');
const {Companion,createFixtureAI,createFixtureMood,createFixtureState,pack,canon}=require('./fixtures/companion.cts');
const mood=createFixtureMood(),AI=createFixtureAI(mood),State=createFixtureState(),baseModels=require('../dist/runtime/model-routes.cjs');
const Models={...baseModels,...baseModels.createMoodRoutes({mood})},{Store}=require('../dist/runtime/companion-store.cjs');
const presentation=require('../dist/runtime/plugins/presentation-runtime.cjs').createPresentationRuntime(),role=presentation.create({pack});
const interaction=require('../dist/runtime/interaction.js').createInteraction({rules:pack.read('interactionRules')});
const dialogue=require('../dist/runtime/dialogue-factory.cjs').createDialogue({pack,canon,composition:role.composition,interaction});
const Touch=require('../dist/runtime/touch-library-factory.cjs').createTouchLibrary({pack,canon,dialogue,composition:role.composition,interaction,substates:role.substates,presets:role.presets});
const Rules=require('../dist/runtime/prompt-rules.cjs').createPromptRules({mood,characterState:role.attach(State).characterState});
after(()=>{State.dispose();interaction.dispose();role.dispose();presentation.close();});
const envelope=(content,finish_reason='stop')=>({choices:[{finish_reason,message:{content,reasoning_content:'PRIVATE_REASONING'}}]});
const plan={expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal',happiness:0,desktopAction:'none'};
async function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-prompts-')),calls=[];
  let response=envelope('嗯，我在。');
  const server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;calls.push(JSON.parse(raw));res.end(JSON.stringify(response));});
  await listenLoopback(server);
  const config={baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'deepseek-test',provider:'chat',enabled:true,maxOutputTokens:1024};
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});
  t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  return {root,c,calls,config,respond(value){response=value;}};
}
test('prompts validate at the boundary and legacy configs retain independent defaults and preferences',async t=>{
  const {root,c,calls}=await setup(t);
  for(const value of [null,12,{},[],true,'x'.repeat(3001)])assert.throws(()=>Prompts.validate(value),/3000/);
  assert.equal(Prompts.validate('  偏好  '),'偏好');assert.equal(Prompts.validate('x'.repeat(3000)).length,3000);
  assert.equal(Prompts.resolve('memory','  '),Prompts.presets.memory.general);
  const old=State.defaults();delete old.ai.prompt;old.ai.persona='已有说话方式';old.ai.notes='已有笔记';old.ai.model='已有模型';
  const migrated=State.normalize(old);assert.equal(migrated.ai.prompt,'');assert.equal(migrated.ai.persona,old.ai.persona);assert.equal(migrated.ai.notes,old.ai.notes);
  assert.equal(State.normalize({...old,ai:{...old.ai,prompt:'x'.repeat(3001)}}).ai.prompt,'');
  assert.equal(State.normalize({...old,ai:{...old.ai,prompt:'x'.repeat(3000)}}).ai.prompt.length,3000);
  const legacy=c.store.data;delete legacy.routes.presentation.prompt;delete legacy.routes.memory.prompt;
  fs.writeFileSync(c.store.file,JSON.stringify(legacy));const loaded=new Store(c.store.file);assert.equal(loaded.fatal,false);assert.equal(loaded.data.routes.memory.prompt,'');
  for(const role of ['presentation','memory']){
    await c.command('route:save',{role,prompt:role+'偏好'});
    await c.command('route:save',{role,model:role+'新模型'});
    assert.equal(c.view().routes[role].prompt,role+'偏好');
    for(const prompt of [null,1,'x'.repeat(3001)])await assert.rejects(c.command('route:save',{role,prompt}),/3000/);
  }
  const restarted=new Companion({root,safe:{isEncryptionAvailable:()=>false}});t.after(()=>restarted.stop());
  assert.equal(restarted.view().routes.presentation.prompt,'presentation偏好');assert.equal(restarted.view().routes.memory.prompt,'memory偏好');assert.equal(calls.length,0);
});
test('each request carries only its own preference followed by immutable rules, with unchanged budgets',async t=>{
  const {config,calls,respond}=await setup(t);
  await AI.replyTurn({config:{...config,prompt:'DIALOGUE_ONLY'},text:'你好'});
  assert.match(calls[0].messages[0].content,/DIALOGUE_ONLY[\s\S]*以下固定规则[\s\S]*原作/);
  assert.match(calls[0].messages.find(m=>m.role==='user').content,/你好/);assert.equal(calls[0].max_tokens,1024);
  respond(envelope(JSON.stringify(plan)));
  await Models.planMood({...config,prompt:'PRESENTATION_ONLY'},'',{});
  assert.match(calls[1].messages[0].content,/PRESENTATION_ONLY[\s\S]*心情JSON/);assert.equal(calls[1].max_tokens,1024);
  respond(envelope('{"memories":[]}'));
  assert.deepEqual(await Models.extract({...config,prompt:'MEMORY_ONLY'},'',[{id:'one',text:'你好'}]),[]);
  assert.match(calls[2].messages[0].content,/MEMORY_ONLY[\s\S]*sourceId[\s\S]*逐字证据/);assert.equal(calls[2].max_tokens,2400);
  assert.doesNotMatch(JSON.stringify(calls[1]),/DIALOGUE_ONLY|MEMORY_ONLY/);assert.doesNotMatch(JSON.stringify(calls[2]),/DIALOGUE_ONLY|PRESENTATION_ONLY/);
  const jev=Models.moodBody({...config,provider:'jev',prompt:Prompts.presets.presentation.deepseek},{});
  assert.match(jev.state.rules,/直接输出本次协议要求[\s\S]*以下固定规则/);assert.ok(jev.questions.start.criteria.neutral);assert.equal(jev.max_tokens,undefined);
  const legacyJev=Models.jevBody('你好。','',undefined,'JEV_PREFERENCE');assert.match(legacyJev.state.rules,/JEV_PREFERENCE/);assert.ok(legacyJev.questions.emotion_0);
  for(const role of Object.keys(Prompts.titles))assert.doesNotMatch(Rules.describe(role,{config:{provider:'chat',prompt:'PRIVATE_DRAFT'}}),/PRIVATE_DRAFT|玩家行为偏好：/);
  assert.match(Rules.describe('presentation',{config:{provider:'jev'}}),/Choice问题/);
});
test('all three DeepSeek presets support text parts and completed think wrappers without exposing analysis',async t=>{
  const {config,calls,respond}=await setup(t);
  const wrap=text=>[{type:'text',text:'<THINK>PRIVATE_THOUGHT</THINK>'},{type:'output_text',text}];
  respond(envelope(wrap('{"segments":[{"text":"嗯，我在。","emotion":"neutral"}]}')));
  const turn=await AI.replyTurn({config:{...config,prompt:Prompts.presets.dialogue.deepseek},text:'你好'});assert.equal(turn.text,'嗯，我在。');
  respond(envelope(wrap(JSON.stringify(plan))));assert.deepEqual(await Models.planMood({...config,prompt:Prompts.presets.presentation.deepseek},'',{}),plan);
  respond(envelope(wrap('{"memories":[{"text":"用户喜欢温水","sourceId":"one","quote":"喜欢温水"}]}')));
  const memory=await Models.extract({...config,prompt:Prompts.presets.memory.deepseek},'',[{id:'one',text:'我喜欢温水'}]);assert.equal(memory[0].text,'用户喜欢温水');
  assert.doesNotMatch(JSON.stringify({turn,memory}),/PRIVATE_/);assert.equal(calls.length,3);
});
test('empty, reasoning-only, unfinished and invalid envelopes fail once; failed memory retains its queue',async t=>{
  const {config,c,calls,respond}=await setup(t);
  const bad=[envelope(''),envelope('  '),envelope(null),envelope('<think>PRIVATE_ONLY</think>'),envelope('<think>PRIVATE_UNFINISHED'),envelope('','length'),envelope([{type:'image_url',image_url:{url:'PRIVATE_IMAGE'}}])];
  for(const data of bad){
    respond(data);let before=calls.length;
    await assert.rejects(AI.replyTurn({config,text:'你好'}),e=>!e.message.includes('PRIVATE_'));assert.equal(calls.length,before+1);
    before=calls.length;await assert.rejects(Models.planMood(config,'',{}));assert.equal(calls.length,before+1);
    before=calls.length;await assert.rejects(Models.extract(config,'',[{id:'one',text:'你好'}]));assert.equal(calls.length,before+1);
  }
  for(const content of ['{"segments":[','{"segments":[]}','{"segments":[{"text":"","emotion":"neutral"}]}']){
    respond(envelope(content,'length'));const before=calls.length;await assert.rejects(AI.replyTurn({config,text:'你好'}));assert.equal(calls.length,before+1);
  }
  await c.command('route:save',{role:'memory',...config,prompt:'记忆偏好'});
  await c.command('memory:settings',{allowOnline:true});
  c.change(d=>d.pending.push({id:'one',text:'我喜欢温水',time:Date.now()}));
  respond(envelope('<think>PRIVATE_ONLY</think>'));await assert.rejects(c.extract());assert.equal(c.store.data.pending.length,1);assert.equal(c.store.data.pending[0].issue,'reasoning-only');assert.equal(c.store.data.memoryPaused,false);assert.equal(c.store.data.memories.length,0);
  respond(envelope('{"memories":[]}'));await c.command('memory:retry');assert.equal(c.store.data.pending.length,0);assert.equal(c.store.data.memoryPaused,false);
  respond(envelope('[SKIP]'));assert.equal(await AI.reply({config:{...config,allowSkip:true},text:'主动关心'}),'');
});
test('MEM-04: memory prompts require complete verbatim quotes preserving subject, polarity, condition, time, hearsay and correction',()=>{
  for(const text of [Prompts.presets.memory.general,Prompts.presets.memory.deepseek,Prompts.memoryRules]){
    assert.match(text,/完整/);
    assert.match(text,/主体/);
    assert.match(text,/极性/);
    assert.match(text,/条件/);
    assert.match(text,/时间/);
    assert.match(text,/转述/);
    assert.match(text,/更正/);
    assert.match(text,/\{"memories":\[\]\}/);
  }
});
test('MEM-06: memory prompts define contextRefs rules, guard preferences/proposals and explain relative dates by message time',()=>{
  for(const text of [Prompts.presets.memory.general,Prompts.presets.memory.deepseek,Prompts.memoryRules]){
    assert.match(text,/context/);
    assert.match(text,/已发生事件/);
    assert.match(text,/偏好/);
    assert.match(text,/日期/);
  }
  assert.match(Prompts.memoryRules,/contextRefs/);
  assert.match(Prompts.memoryRules,/不得把 context 的 id 选作 sourceId/);
});
test('content diagnostics omit reasoning and changing the dialogue preference invalidates library context',()=>{
  for(const value of [envelope('<think>PRIVATE</think>'),envelope('<think>PRIVATE'),envelope(null)])assert.doesNotMatch(JSON.stringify(Content.diagnostic(Content.inspect(value))),/PRIVATE/);
  const stats=State.defaults();const before=Touch.contextFor(stats,stats.settings.pose,{prompt:'简短'},'');const after=Touch.contextFor(stats,stats.settings.pose,{prompt:'详细'},'');assert.notEqual(before.profile,after.profile);
  assert.deepEqual(Models.jsonContent(envelope('<think>PRIVATE</think>```json\n{"memories":[]}\n```')),{memories:[]});
  assert.throws(()=>Models.jsonContent(envelope('说明：{"memories":[]}')),/约定 JSON/);
});
