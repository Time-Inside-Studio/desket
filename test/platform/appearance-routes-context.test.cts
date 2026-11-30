// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {createCharacterState}=require('../../dist/runtime/character-state-factory.cjs'),{createMood}=require('../../dist/runtime/mood-plan-factory.cjs');
const {createStateContext}=require('../../dist/runtime/state.cjs'),{createSubstateCatalog}=require('../../dist/runtime/substate-catalog-factory.cjs'),{createComposition}=require('../../dist/runtime/composition.js');
const Models=require('../../dist/runtime/model-routes.cjs'),{Companion}=require('../../dist/runtime/companion-runtime.cjs');
const plan={expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal',happiness:0,desktopAction:'none'};
const chat=value=>({choices:[{message:{content:JSON.stringify(value)}}]});
function fixture(id){
  const outfit=id+'-coat',spare=id+'-spare',pose=id+'-pose',other=id+'-seated';
  const rules={defaults:{outfit,pose},outfitNames:{[outfit]:id+' coat',[spare]:id+' spare'},poseNames:{[pose]:id+' pose',[other]:id+' seated'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]};
  const appearance={composition:{assets:{body:{file:'normal.png'},hot:{file:'aroused.png'}},poses:Object.fromEntries([pose,other].map(p=>[p,{bodies:{[outfit]:{default:'body'},[spare]:{default:'body'}},headwear:{},waist:{},eyes:{},mouths:{},expressionEyes:{},expressionMouths:{}}]))}};
  const sources={assets:[{id:'body',source:'身体.png',category:'body'},{id:'hot',source:'勃起.png',category:'body',pose,outfit}]};
  const project={states:[{layers:[{slot:'body',frames:['hot']}]}]},scope=pose+':'+outfit;
  const presets={entries:{[scope+':'+id+'-hot']:project},substates:{[scope]:[{id:id+'-hot',name:'勃起',restricted:true}]}};
  const pack={read:key=>({appearance,behavior:{mood:{planningPolicy:id+' planning'}},relationship:{instruction:id+' relationship',sceneInstruction:id+' scene'}})[key],catalog:()=>sources,file:()=>__filename};
  const composition=createComposition({rules});
  const state=createStateContext({characterId:'test.'+id,adapter:'layered-v1',appearance,appearanceRules:rules,persona:{defaultPersona:id},services:{canon:{companionStory:()=>({}),annotateLocal:x=>x},dialogue:{action(){},context(){},part(){}},daily:{reaction(){},cooldowns:{}}}});
  const substates=createSubstateCatalog({pack,composition}),options={pack,state,composition,substates,presets},api=createCharacterState(options);
  const settings={...state.defaults().settings,adultMode:true};
  return {id,outfit,spare,pose,other,rules,appearance,sources,settings,options,api,mood:createMood({pack,canon:{profile:{identity:{summary:id+' summary'},styleRules:[],worldview:[]},buildContext:()=>({})}}),session:surface=>new api.CharacterSession(settings,'home',pose,surface),dispose(){state.dispose();composition.dispose();}};
}

function context(f,s=f.session()){return {text:'hello '+f.id,appearanceContext:s.context(f.options.presets)};}
function target(id){return {signal:'neutral',basis:'instruction',outfit:id+'-spare',pose:id+'-seated',timing:'after-action',meaning:{actor:'character',mode:'request',operation:'change'}};}
function response(body){
  const ctx=body.questions?body.state.context:JSON.parse(body.messages.at(-1).content),id=ctx.appearanceContext.outfit.split('-')[0];
  if(!body.questions)return chat({...plan,appearance:target(id)});
  const values={phases:'single',start:'neutral',middle:'neutral',end:'neutral',intent:'respond',interest:'topic',engagement:'normal',happiness:'0',desktopAction:'none',bodySignal:'neutral',bodyBasis:'instruction',bodyOutfit:id+'-spare',bodyPose:id+'-seated',bodyTiming:'after-action',bodyActor:'character',bodyMode:'request',bodyOperation:'change'};
  return {answers:Object.fromEntries(Object.keys(body.questions).map(k=>[k,{type:'choice',choice:values[k]||'keep',confidence:.99}]))};
}
async function provider(t){
  const requests=[];let respond=response;
  const server=http.createServer(async(req,res)=>{res.setHeader('Connection','close');let raw='';for await(const bytes of req)raw+=bytes;const body=JSON.parse(raw);requests.push(body);const result=await respond(body);if(!res.destroyed)res.end(JSON.stringify(result));});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  return {requests,config:{provider:'chat',enabled:true,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'appearance-planner',maxOutputTokens:1024,timeoutMs:12000},setRespond:fn=>respond=fn};
}
function routes(f,models=Models){return models.createMoodRoutes({mood:f.mood,characterState:f.api});}
function companion(t,f,p){const root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-appearance-route-')),c=new Companion({root,mood:f.mood,characterState:f.api});t.after(async()=>{c.stop();await c.drain();fs.rmSync(root,{recursive:true,force:true});});c.change(d=>d.routes.presentation={...p.config});return c;}
test('explicit route body and decoders never read legacy CharacterSession or Composition even when cold',async t=>{
  const p=await provider(t);
  const file=path.resolve(__dirname,'../../dist/runtime/model-routes.cjs'),module={exports:{}},local=createRequire(file);
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,URL,AbortSignal,require:id=>{assert.ok(!['./character-state.cjs','./composition.js'].includes(id),'legacy '+id);return local(id);}});
  const f=fixture('a');try{
    const r=routes(f,module.exports);for(const provider of ['chat','jev'])assert.ok(r.moodBody({provider},context(f)));
    assert.equal(r.moodContent(chat({...plan,appearance:target('a')}),undefined,true).appearance.outfit,f.spare);
    assert.equal(r.moodContent(chat({...plan,appearance:null}),undefined,true).appearance,null);
    assert.equal(r.moodContent(chat(plan),undefined,false).appearance,undefined);
    for(const provider of ['chat','jev'])assert.deepEqual((await r.planMood({...p.config,provider},'',context(f))).appearance,target('a'));
  }finally{f.dispose();}
});
for(const protocol of ['chat','jev'])test(protocol+': real HTTP A/B appearance choices and decoding stay bound without active',async t=>{
  const p=await provider(t),a=fixture('a'),b=fixture('b'),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;let reads=0;Packs.active=()=>{reads++;throw Error('unexpected active');};
  try{
    const results=await Promise.all([routes(a).planMood({...p.config,provider:protocol},'',context(a)),routes(b).planMood({...p.config,provider:protocol},'',context(b))]);
    for(const [i,f]of [a,b].entries()){
      assert.deepEqual(results[i].appearance,target(f.id));const body=p.requests.find(row=>JSON.stringify(row).includes('hello '+f.id));
      if(protocol==='jev'){assert.deepEqual(body.questions.bodyPose.criteria,{keep:'保持，不变',[f.pose]:f.id+' pose',[f.other]:f.id+' seated'});assert.equal(body.questions.bodyOutfit.criteria[f.spare],f.id+' spare');assert.equal(body.questions.bodyOutfit.criteria[(f.id==='a'?'b':'a')+'-coat'],undefined);assert.equal(body.max_tokens,undefined);}
      else{assert.equal(body.max_tokens,1024);assert.match(body.messages[0].content,/appearance对象/);}
    }
    assert.equal(p.requests.length,2);assert.equal(reads,0);
  }finally{Packs.active=active;a.dispose();b.dispose();}
});
test('foreign malformed and low-confidence appearance stays held while valid mood and refusal survive',async t=>{
  const p=await provider(t),f=fixture('a');try{
    const r=routes(f);let diagnostic;
    const invalid=r.moodContent(chat({...plan,appearance:target('b')}),d=>diagnostic=d,true);assert.equal(invalid.intent,'respond');assert.equal(invalid.appearance,undefined);assert.equal(diagnostic.appearanceStatus,'invalid');
    const refused=r.moodContent(chat({...plan,intent:'decline',appearance:target('a')}),undefined,true);assert.equal(refused.appearance.basis,'noncurrent');
    for(const change of [v=>v.answers.bodyPose.choice='b-seated',v=>v.answers.bodySignal.confidence=.2]){
      p.setRespond(body=>{const value=response(body);change(value);return value;});const held=await r.planMood({...p.config,provider:'jev'},'',context(f));assert.equal(held.appearance,null);assert.deepEqual(held.expressions,['neutral']);
    }
    const ctx=context(f);ctx.appearanceContext.candidates['b-coat']={};ctx.appearanceContext.outfitNames[f.outfit]='foreign label';
    const body=r.moodBody({provider:'jev'},ctx);assert.equal(body.questions.bodyOutfit.criteria['b-coat'],undefined);assert.equal(body.questions.bodyOutfit.criteria[f.outfit],'a coat');
    const names=f.api.poseNames;names[f.pose]='changed';const later=r.moodBody({provider:'jev'},context(f));assert.equal(later.questions.bodyPose.criteria[f.pose],'a pose');
  }finally{f.dispose();}
});
test('explicit Companions plan and stage A/B events without committing until their own session accepts',async t=>{
  const p=await provider(t),a=fixture('a'),b=fixture('b');t.after(()=>{a.dispose();b.dispose();});
  const ca=companion(t,a,p),cb=companion(t,b,p),sa=a.session(),sb=b.session();
  async function run(c,f,s){let prepared=0;const result=await c.generateTurn({...context(f,s),prepareAppearance:action=>{prepared++;return s.prepareTurn('turn',action,{...s.versions},f.options.presets);},getAppearanceDiagnostic:()=>s.lastPreparation},async({turnPlan,appearancePlan})=>{assert.equal(turnPlan.appearance.outfit,f.spare);assert.equal(appearancePlan.outfit,f.spare);assert.equal(s.settings.outfit,f.outfit);return '你好。';});assert.equal(prepared,1);return result;}
  const [ra,rb]=await Promise.all([run(ca,a,sa),run(cb,b,sb)]);assert.equal(sa.settings.outfit,a.outfit);assert.equal(sb.settings.outfit,b.outfit);
  assert.equal(sb.validateEvent(ra.appearanceEvent,b.options.presets),false);sa.invalidate();assert.equal(sa.commit(ra.appearanceEvent.id,ra.appearanceEvent.revision),false);
  assert.equal(sb.validatePlan(rb.appearanceEvent.events,b.options.presets),true);for(const event of rb.appearanceEvent.events)assert.equal(sb.commit(event.id,event.revision),true);assert.equal(sb.settings.outfit,b.spare);assert.equal(sb.settings.pose,b.other);
  ca.commitMood(ra.plan);cb.commitMood(rb.plan);assert.deepEqual(cb.lastMood.plan.expressions,['neutral']);assert.equal(sa.settings.outfit,a.outfit);
});
test('cancelled A HTTP planning cannot stage late appearance while B finishes and commits',async t=>{
  const p=await provider(t),a=fixture('a'),b=fixture('b');t.after(()=>{a.dispose();b.dispose();});
  const ca=companion(t,a,p),cb=companion(t,b,p),sa=a.session(),sb=b.session();let entered,release,generated=0;
  const ready=new Promise(resolve=>entered=resolve);p.setRespond(body=>{if(JSON.stringify(body).includes('hello a'))return new Promise(resolve=>{release=()=>resolve(response(body));entered();});return response(body);});
  const abort=new AbortController();const pending=ca.generateTurn({...context(a,sa),signal:abort.signal,prepareAppearance:action=>sa.prepareTurn('a',action,{...sa.versions},a.options.presets)},async()=>{generated++;return '迟到';});
  const rejected=assert.rejects(pending,/取消|abort/i);await ready;abort.abort();await rejected;
  const result=await cb.generateTurn({...context(b,sb),prepareAppearance:action=>sb.prepareTurn('b',action,{...sb.versions},b.options.presets)},async()=> '你好。');release();
  assert.equal(generated,0);assert.equal(sa.pending.size,0);assert.equal(sa.settings.outfit,a.outfit);for(const e of result.appearanceEvent.events)assert.equal(sb.commit(e.id,e.revision),true);assert.equal(sb.settings.outfit,b.spare);
});
test('explicit planner failure falls back locally and malformed appearance keeps a valid selected mood',async t=>{
  const p=await provider(t),f=fixture('a');t.after(()=>f.dispose());const c=companion(t,f,p);let diagnostic;
  p.setRespond(()=>chat({expressions:['missing']}));
  const fallback=await c.planTurn({...context(f),stats:{energy:5},onMoodDiagnostic:value=>diagnostic=value});assert.ok(fallback);assert.equal(diagnostic.reason,'planner-failed');assert.equal(diagnostic.fallback,true);
  p.setRespond(()=>chat({...plan,appearance:target('b')}));
  const held=await c.planTurn({...context(f),onMoodDiagnostic:value=>diagnostic=value});assert.equal(held.appearance,null);assert.equal(diagnostic.reason,'model');assert.equal(diagnostic.response.appearanceStatus,'invalid');assert.deepEqual(held.expressions,['neutral']);assert.equal(p.requests.length,2);
});
test('invalid explicit appearance services fail early and non-appearance requests retain their schema',()=>{
  const f=fixture('a');try{
    for(const characterState of [null,{}, {...f.api,decode:null},{...f.api,poseNames:null},{...f.api,instruction:''}]){
      assert.throws(()=>Models.createMoodRoutes({mood:f.mood,characterState}),/缺少/);assert.throws(()=>new Companion({root:'unused',mood:f.mood,characterState}),/缺少/);
    }
    const r=routes(f),chatBody=r.moodBody({provider:'chat'},{}),jevBody=r.moodBody({provider:'jev'},{});assert.doesNotMatch(chatBody.messages[0].content,/appearance对象/);assert.equal(Object.keys(jevBody.questions).length,9);
  }finally{f.dispose();}
});
