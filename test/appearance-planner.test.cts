// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const Models=require('../dist/runtime/model-routes.cjs'),{Companion}=require('../dist/runtime/companion-runtime.cjs');
const {CharacterSession}=require('../dist/runtime/character-state.cjs'),S=require('../dist/runtime/state.cjs'),presets=require('../dist/runtime/resource-presets.cjs');
const decode=require('../dist/runtime/dialogue-result.cjs').decode;
const base={expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal',happiness:0,desktopAction:'none'};
const appearance={signal:'explicit',basis:'present',timing:'start'};
function reply(content){return {choices:[{message:{content:JSON.stringify(content)},finish_reason:'stop'}]};}
test('chat planner preserves optional body results, rejects them independently, and strips them without a local context',()=>{
  assert.deepEqual(Models.moodContent(reply({...base,appearance}),()=>{},true).appearance,appearance);
  const errors=[];assert.deepEqual(Models.moodContent(reply({...base,appearance:{signal:'invalid'}}),v=>errors.push(v),true),base);assert.equal(errors[0].appearanceError,'invalid-appearance');
  assert.deepEqual(Models.moodContent(reply({...base,appearance})),base);
});
test('legacy omitted decisions stay compatible and diagnostics distinguish them from an explicit hold',()=>{
  const diagnostics=[];
  assert.deepEqual(Models.moodContent(reply(base),d=>diagnostics.push(d),true),base);
  assert.equal(diagnostics[0].appearanceStatus,'missing');
  assert.deepEqual(Models.moodContent(reply({...base,appearance:null}),d=>diagnostics.push(d),true),{...base,appearance:null});
  assert.equal(diagnostics[1].appearanceStatus,'hold');
});
test('a requested shirt removal travels from the shared planner to dialogue and commits at the bound action',async t=>{
  const {replyTurn}=require('../dist/runtime/ai.cjs'),root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-clothing-')),calls=[];let mode='change';
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);calls.push(body);
    const result=body.model==='planner'?{...base,intent:mode==='change'?'accept':'defer',...(mode==='legacy'?{}:{appearance:mode==='change'?{signal:'neutral',basis:'instruction',wear:'shirtless',timing:'after-action'}:null})}:{segments:[{text:'真拿你没办法。',emotion:'wry'},{text:'好了，上衣脱了。',emotion:'neutral'}],appearanceSegment:1};
    res.end(JSON.stringify(reply(result)));
  });
  await listenLoopback(server);const baseUrl=`http://127.0.0.1:${server.address().port}/v1`;
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  await c.command('route:save',{role:'presentation',enabled:true,provider:'chat',model:'planner',baseUrl});
  for(const surface of ['scene','desktop']){
    const settings={...S.defaults().settings,outfit:'work',pose:'standing',adultMode:true},s=new CharacterSession(settings,'home','standing',surface);
    const history=[{role:'user',content:'你可以脱掉上衣吗'},{role:'assistant',content:'等收拾完再说。'}],text='现在就脱',stats={settings,energy:80};
    const run=()=>c.generateTurn({text,history,stats,appearanceContext:s.context(presets),prepareAppearance:a=>s.prepare('clothes',a,{...s.versions},presets)},({appearancePlan,turnPlan,signal})=>replyTurn({text,history,stats,turnPlan,signal,config:{model:'dialogue',baseUrl,appearancePlan}}));
    mode='change';const before=calls.length,result=await run();assert.equal(calls.length,before+2);
    const context=JSON.parse(calls[before].messages[1].content);assert.equal(context.appearanceContext.outfitNames.work,'工作服');assert.equal(context.appearanceContext.outfitNames.hanra,undefined);assert.ok(context.appearanceContext.wearCandidates.work.standing.includes('shirtless'));assert.equal(context.history[0].text,'你可以脱掉上衣吗');
    assert.equal(result.appearanceEvent.settings.outfit,'work');assert.equal(result.appearanceEvent.body.arousal,'normal');assert.equal(result.appearanceEvent.offset,'真拿你没办法。'.length);
    assert.equal(s.settings.outfit,'work');assert.ok(s.validateEvent(result.appearanceEvent,presets));assert.ok(s.commit('clothes',result.appearanceEvent.revision));assert.equal(s.settings.outfit,'work');assert.equal(require('../dist/runtime/composition.js').wearing(presets,s.settings),'shirtless');assert.equal(s.location,'home');
    for(mode of ['hold','legacy']){
      const before=calls.length,held=await run();assert.equal(calls.length,before+2);assert.equal(held.appearanceEvent,null);
      const instruction=calls.at(-1).messages.find(m=>m.content.includes('本地已批准的表现计划'))?.content;
      assert.match(instruction,/"changed":false/);assert.match(instruction,/不得声称正在或已经完成未批准/);
    }
  }
});
test('dialogue cannot choose a body state; it can only bind a valid, untruncated segment',()=>{
  const segments=[{text:'先坐吧。',emotion:'neutral'},{text:'衣服换好了。',emotion:'neutral'}];
  const r=decode(JSON.stringify({segments,scene:appearance,appearance,appearanceSegment:1}));assert.equal(r.appearanceOffset,4);assert.equal(r.appearance,undefined);assert.equal(r.scene,undefined);
  assert.equal(decode(JSON.stringify({segments,appearanceSegment:8})).appearanceOffset,null);
  assert.equal(decode('坐吧。').text,'坐吧。');assert.equal(decode(JSON.stringify({segments})).appearanceOffset,null);
});
test('one planner request serves expressions and states; disabled/failing planners and remote contexts never change state',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-unified-')),calls=[];let mode='ok';
  const server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);calls.push(body);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(reply(mode==='invalid'?{expressions:['invalid']}:mode==='body-invalid'?{...base,appearance:{signal:'invalid'}}:{...base,appearance})));});
  await listenLoopback(server);
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  const settings={...S.defaults().settings,outfit:'casual',adultMode:true},session=new CharacterSession(settings,'home');
  await c.command('route:save',{role:'presentation',enabled:true,provider:'chat',model:'planner',baseUrl:`http://127.0.0.1:${server.address().port}/v1`});
  let dialogueCalls=0,approved;
  async function run(local=true){
    return c.generateTurn({text:'今天有什么安排？',stats:{settings,energy:80},...(local?{appearanceContext:session.context(presets),prepareAppearance:a=>session.prepare('turn',a,{...session.versions},presets)}:{})},async({appearancePlan})=>{dialogueCalls++;approved=appearancePlan;return {text:'先坐吧。',presentation:null};});
  }
  const result=await run();assert.equal(calls.length,1);assert.equal(dialogueCalls,1);assert.equal(approved.body.arousal,'aroused');assert.ok(result.appearanceEvent);assert.equal(session.body.arousal,'normal');assert.match(calls[0].messages[0].content,/appearance/);
  const remote=await run(false);assert.equal(remote.appearanceEvent,null);assert.equal(approved,null);assert.doesNotMatch(calls.at(-1).messages[0].content,/appearance对象/);
  mode='body-invalid';const invalid=await run();assert.equal(invalid.appearanceEvent,null);assert.ok(invalid.plan);assert.equal(invalid.text,'先坐吧。');
  mode='invalid';assert.equal((await run()).appearanceEvent,null);
  await c.command('route:save',{role:'presentation',enabled:false});const count=calls.length;assert.equal((await run()).appearanceEvent,null);assert.equal(calls.length,count);
});
test('Jev uses the existing request and confidence validation without weakening legacy expression-only results',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-jev-body-')),calls=[];let low=false;
  const server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);calls.push(body);
    const values={phases:'single',start:'neutral',middle:'neutral',end:'neutral',intent:'respond',interest:'topic',engagement:'normal',bodySignal:'explicit',bodyBasis:'present',bodyTiming:'start'};
    const answers=Object.fromEntries(Object.keys(body.questions).map(k=>[k,{type:'choice',choice:values[k]||'keep',confidence:low&&k==='bodySignal'?.2:.99}]));res.end(JSON.stringify({answers}));});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  const config={provider:'jev',enabled:true,model:'mock',baseUrl:`http://127.0.0.1:${server.address().port}/v1`};
  const session=new CharacterSession({...S.defaults().settings,adultMode:true},'home'),context={appearanceContext:session.context(presets)};
  assert.equal((await Models.planMood(config,'',context)).appearance.signal,'explicit');assert.equal(calls.length,1);assert.ok(calls[0].questions.bodySignal);assert.equal(calls[0].questions.bodyOutfit.criteria.hanra,undefined);assert.ok(calls[0].questions.bodyWear.criteria.shirtless);assert.equal(calls[0].max_tokens,undefined);
  low=true;const r=await Models.planMood(config,'',context);assert.equal(r.appearance,null);assert.deepEqual(r.expressions,['neutral']);
  assert.deepEqual(await Models.planMood(config,'',{}),base);assert.equal(Object.keys(calls.at(-1).questions).length,9);
});

test('explicit local substates work with the planner disabled, preflight before dialogue, and bind ordered expressions without extra requests',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-local-substate-')),c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});
  t.after(()=>{c.stop();fs.rmSync(root,{recursive:true,force:true});});
  await c.command('route:save',{role:'presentation',enabled:false});
  const session=new CharacterSession({...S.defaults().settings,outfit:'work',pose:'standing',adultMode:true,shoes:false},'home');
  let preloaded=false,calls=0;
  const options={text:'动作',stats:{settings:session.settings},appearanceContext:session.context(presets),
    prepareAppearance:a=>session.prepareTurn('local',a,{...session.versions},presets,session.epoch,'拉下他的裤链；拉上他的裤链'),
    preflightAppearance:async events=>{assert.equal(events.length,2);preloaded=true;return true;}};
  const result=await c.generateTurn(options,async({appearancePlan})=>{
    calls++;assert.ok(preloaded);assert.deepEqual(appearancePlan.events.map(e=>e.substate.traits.opening),['open','closed']);
    return decode(JSON.stringify({segments:[{text:'开好了。',emotion:'surprised'},{text:'合好了。',emotion:'neutral'}],appearanceSegments:[0,1]}));
  });
  assert.equal(calls,1);assert.deepEqual(result.appearanceEvent.events.map(e=>e.offset),[0,4]);
  assert.deepEqual(result.presentation.map(p=>p.emotion),['surprised','neutral']);assert.ok(session.validatePlan(result.appearanceEvent.events,presets));assert.equal(session.revision,0);
  const held=await c.generateTurn({...options,preflightAppearance:async()=>false,discardAppearance:()=>session.pending.clear()},async({appearancePlan})=>{
    assert.equal(appearancePlan.changed,false);assert.equal(appearancePlan.substate.traits.opening,'closed');return {text:'先保持原样。'};
  });assert.equal(held.appearanceEvent,null);assert.equal(session.pending.size,0);
});

test('appearance segment bindings preserve full-text grapheme offsets and reject split glyphs or truncated segments',()=>{
  const segments=[{text:'🐾先看，',emotion:'neutral'},{text:'现在完成。',emotion:'amused'}];
  const result=decode(JSON.stringify({segments,appearanceSegments:[0,1,9]}));assert.deepEqual(result.appearanceOffsets,[0,5,null]);
  assert.deepEqual(require('../dist/runtime/sentence-output.js').split(result.text,result.appearanceOffsets).map(s=>s.text),['🐾先看，','现在完成。']);
  const split=decode(JSON.stringify({segments:[{text:'e',emotion:'neutral'},{text:'\u0301好了。',emotion:'neutral'}],appearanceSegments:[1]}));assert.deepEqual(split.appearanceOffsets,[null]);
});
