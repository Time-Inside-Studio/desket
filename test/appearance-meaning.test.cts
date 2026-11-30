// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {CharacterSession,decode}=require('../dist/runtime/character-state.cjs');
const {Companion}=require('../dist/runtime/companion-runtime.cjs'),Models=require('../dist/runtime/model-routes.cjs');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js'),presets=require('../dist/runtime/resource-presets.cjs');
const base={expressions:['neutral'],intent:'accept',interest:'topic',engagement:'normal'};
const session=()=>new CharacterSession({...S.defaults().settings,outfit:'work',pose:'standing',adultMode:true},'home');
const meaning=(operation,extra={})=>({actor:'character',mode:'request',operation,...extra});
const action=(operation,extra={})=>({signal:'neutral',basis:'instruction',timing:'after-action',meaning:meaning(operation),...extra});
function prepare(s,a,input='',dialogue=''){return s.prepareTurn('turn',a,{...s.versions},presets,s.epoch,input,dialogue);}
function commit(s,p){assert.ok(p);assert.ok(s.validatePlan(p.events,presets));for(const e of p.events)assert.ok(s.commit(e.id,e.revision));}

test('semantic upper garment requests normalize without changing clothing family, pose or location',()=>{
  const s=session();commit(s,prepare(s,action('remove-upper'),'','上面那件先拿掉吧'));
  assert.equal(C.wearing(presets,s.settings),'shirtless');assert.equal(s.settings.outfit,'work');assert.equal(s.settings.pose,'standing');assert.equal(s.location,'home');
  commit(s,prepare(s,action('restore-upper'),'','给他披回去'));assert.equal(C.wearing(presets,s.settings),'full');
  assert.equal(prepare(s,action('remove-upper',{outfit:'zenra'})),null);assert.equal(s.lastPreparation.reason,'conflicting-traits');
  assert.throws(()=>decode(action('remove-upper',{wear:'full'})));
});
test('semantic other actors, negation, plans and unclear objects cannot mutate a session',()=>{
  for(const m of [meaning('remove-upper',{actor:'user'}),meaning('change',{actor:'other'}),meaning('remove-upper',{mode:'noncurrent'}),meaning('remove-upper',{actor:'unclear'}),meaning('change',{mode:'unclear'}),meaning('none')]){
    const s=session(),before=s.view();assert.equal(prepare(s,action(m.operation,{meaning:m,wear:'shirtless'})),null);assert.deepEqual(s.view(),before);assert.equal(s.pending.size,0);
  }
});
test('a semantic interpretation can reject an apparent local action on the wrong actor',()=>{
  const s=session(),before=s.view();assert.equal(prepare(s,action('remove-upper',{meaning:meaning('remove-upper',{actor:'user'})}),'脱下上衣'),null);assert.deepEqual(s.view(),before);
});
test('natural trousers wording remains unsupported even if the model supplies a substitute',()=>{
  for(const op of ['remove-pants','restore-pants']){
    const s=session(),before=s.view();assert.equal(prepare(s,action(op,{outfit:'zenra'}),'','下边那件也拿掉'),null);
    assert.equal(s.lastPreparation.reason,'unsupported-clothing');assert.ok(s.lastPreparation.recognized);assert.deepEqual(s.view(),before);
  }
});
test('the full semantic sequence survives a partial local match, and failures roll it all back',()=>{
  const s=session(),steps=[action('remove-upper',{meaning:meaning('remove-upper',{mode:'action'})}),action('restore-upper')];
  const p=prepare(s,{signal:'neutral',basis:'action',steps},'脱下上衣，然后给他披回去');
  assert.equal(p.events.length,2);assert.deepEqual(p.events.map(e=>e.wear),['shirtless','full']);commit(s,p);assert.equal(C.wearing(presets,s.settings),'full');
  const before=s.view();assert.equal(prepare(s,{signal:'neutral',basis:'action',steps:[action('remove-upper'),action('remove-pants'),action('remove-pants')]},'脱下上衣，然后脱掉裤子，接着继续脱裤子'),null);assert.deepEqual(s.view(),before);assert.equal(s.pending.size,0);
  assert.equal(prepare(s,action('remove-upper'),Array(17).fill('脱下上衣').join('；')),null);assert.equal(s.lastPreparation.reason,'too-many-actions');assert.deepEqual(s.view(),before);
});
test('negated steps do not suppress a separate current step, and noncurrent roots cannot execute children',()=>{
  const s=session(),held=action('change',{meaning:meaning('change',{mode:'noncurrent'}),opening:'open'});
  commit(s,prepare(s,{signal:'neutral',basis:'action',steps:[held,action('remove-upper')]}));assert.equal(C.wearing(presets,s.settings),'shirtless');
  assert.equal(prepare(s,{signal:'neutral',basis:'noncurrent',steps:[action('restore-upper')]}),null);assert.equal(s.lastPreparation.reason,'noncurrent');
  assert.equal(prepare(s,{signal:'neutral',basis:'noncurrent',steps:[action('restore-upper')]},'脱下上衣'),null);assert.equal(s.lastPreparation.reason,'noncurrent');
});
test('refused and deferred semantic requests stay inert, while completed actions are independent',()=>{
  for(const intent of ['decline','defer']){
    const content=appearance=>({choices:[{message:{content:JSON.stringify({...base,intent,appearance})},finish_reason:'stop'}]});
    const s=session(),plan=Models.moodContent(content(action('remove-upper')),()=>{},true);
    assert.equal(prepare(s,plan.appearance),null);assert.equal(s.lastPreparation.reason,'noncurrent');
    const actual=Models.moodContent(content(action('remove-upper',{meaning:meaning('remove-upper',{mode:'action'})})),()=>{},true);
    commit(s,prepare(s,actual.appearance));assert.equal(C.wearing(presets,s.settings),'shirtless');
  }
});
test('semantic changes retain locks, permissions and atomic validation',()=>{
  const s=session();s.manual({outfit:'work'},presets);s.manual({lock:'outfit'},presets);const before=s.view();
  assert.equal(prepare(s,action('remove-upper')),null);assert.equal(s.lastPreparation.reason,'locked-outfit');assert.ok(s.lastPreparation.recognized);assert.deepEqual(s.view(),before);
  s.manual({unlock:'all'},presets);s.settings.adultMode=false;
  assert.equal(prepare(s,action('change',{outfit:'zenra'})),null);assert.equal(s.lastPreparation.reason,'restricted');
  assert.throws(()=>decode(action('change',{meaning:{actor:'character',mode:'request',operation:'invented'}})));
});

test('one existing planner call carries natural semantics through preflight and truthful dialogue',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-meaning-')),calls=[];let target=action('remove-upper');
  const server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;calls.push(JSON.parse(raw));res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({...base,appearance:target})},finish_reason:'stop'}]}));});
  await listenLoopback(server);
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});
  t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  await c.command('route:save',{role:'presentation',enabled:true,provider:'chat',model:'planner',baseUrl:`http://127.0.0.1:${server.address().port}/v1`});
  async function turn(text,s=session()){
    let preflight=false,dialogues=0;
    const result=await c.generateTurn({text,stats:{settings:s.settings},appearanceContext:s.context(presets),prepareAppearance:a=>prepare(s,a,'',text),getAppearanceDiagnostic:()=>s.lastPreparation,preflightAppearance:async()=>{preflight=true;return true;}},async({appearancePlan})=>{dialogues++;assert.ok(preflight);assert.equal(appearancePlan.wear,'shirtless');return {text:'好了。'};});
    return {result,s,dialogues};
  }
  const ok=await turn('上面那件先拿掉吧');assert.equal(calls.length,1);assert.equal(ok.dialogues,1);commit(ok.s,ok.result.appearanceEvent);
  assert.match(calls[0].messages[0].content,/meaning/);assert.equal(JSON.parse(calls[0].messages[1].content).text,'上面那件先拿掉吧');
  target=action('remove-pants',{outfit:'zenra'});const held=await turn('下边那件也拿掉');assert.equal(calls.length,2);assert.equal(held.dialogues,0);assert.equal(held.result.appearanceEvent,null);assert.match(held.result.appearanceNotice,/没有单独/);
  target=action('remove-upper');const locked=session();locked.manual({outfit:'work'},presets);locked.manual({lock:'outfit'},presets);const blocked=await turn('上面那件先拿掉吧',locked);assert.equal(blocked.dialogues,0);assert.match(blocked.result.appearanceNotice,/已锁定/);
});
test('Jev understands semantic choices in the same request, rejecting partial or low confidence meanings independently',async t=>{
  let mode='ok',calls=0;
  const server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);calls++;
    const values={phases:'single',start:'neutral',middle:'neutral',end:'neutral',intent:'accept',interest:'topic',engagement:'normal',bodySignal:'neutral',bodyBasis:'instruction',bodyTiming:'after-action',bodyActor:'character',bodyMode:'request',bodyOperation:'remove-upper'};
    const answers=Object.fromEntries(Object.keys(body.questions).map(k=>[k,{type:'choice',choice:values[k]||'keep',confidence:mode==='low'&&k==='bodyActor'?.2:mode==='medium-target'&&['bodyWear','bodySubstate','bodyOpening'].includes(k)?.55:.99}]));
    if(mode==='partial')delete answers.bodyMode;
    res.end(JSON.stringify({answers}));
  });
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  const config={provider:'jev',model:'mock',baseUrl:`http://127.0.0.1:${server.address().port}/v1`},context={text:'把外套脱了吧',appearanceContext:session().context(presets)};
  const ok=await Models.planMood(config,'',context);assert.equal(ok.appearance.wear,'shirtless');assert.equal(calls,1);
  mode='medium-target';assert.equal((await Models.planMood(config,'',context)).appearance.wear,'shirtless');
  for(mode of ['low','partial']){const result=await Models.planMood(config,'',context);assert.equal(result.appearance,null);assert.deepEqual(result.expressions,['neutral']);}
});
