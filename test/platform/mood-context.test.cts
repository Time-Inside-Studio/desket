// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {createMood}=require('../../dist/runtime/mood-plan-factory.cjs'),{createCanon}=require('../../dist/runtime/canon-factory.cjs');
const E=require('../../dist/runtime/expression.js'),Models=require('../../dist/runtime/model-routes.cjs'),{Companion}=require('../../dist/runtime/companion-runtime.cjs');
const plan={expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal',happiness:0,desktopAction:'none'};
function fixture(id){
  const definitions=Object.fromEntries(Object.keys(E.profiles).map(key=>[key,[id+' when '+key,id+' avoid',id+'-trait']]));
  const data={behavior:{mood:{definitions,style:id+' style',policy:id+' policy',planningPolicy:id+' planning',humorPolicy:id+' humor'}},relationship:{groups:[],branch:'none',instruction:id+' relationship',sceneInstruction:id+' scene',interactionInstruction:id+' priority'},profile:{identity:{summary:id+' summary'},styleRules:[{id:id+'-trait',text:id+' personality',sourceIds:[id+'-source']}],worldview:[{id:'game',fact:id+' worldview'}]},persona:{roleInstruction:id+' role'},dialogue:{lines:[]},appearanceRules:{defaults:{outfit:id+'-coat'}},canonRules:{outfitScene:{},gates:{},sceneTerms:{}},facts:{facts:[]}};
  const pack={manifest:{characterId:'test.'+id,identity:{actor:id+' actor'},runtime:{adapter:'layered-v1'}},read:key=>data[key]};
  return {pack,data,canon:createCanon({pack})};
}
function mood(id){const f=fixture(id);return {...f,api:createMood(f)};}
async function provider(t){
  const requests=[];let respond=body=>body.questions?{answers:Object.fromEntries(Object.entries(body.questions).map(([id])=>[id,{type:'choice',choice:{phases:'single',start:'neutral',intent:'respond',interest:'topic',engagement:'normal',happiness:'0',desktopAction:'none'}[id]||'neutral',confidence:.9}]))}:{choices:[{message:{content:JSON.stringify(plan)}}]};
  const server=http.createServer(async(req,res)=>{res.setHeader('Connection','close');let raw='';for await(const bytes of req)raw+=bytes;const body=JSON.parse(raw);requests.push(body);const value=await respond(body);if(!res.destroyed)res.end(JSON.stringify(value));});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  return {requests,config:{provider:'chat',enabled:true,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-plan',maxOutputTokens:1024},setRespond:fn=>respond=fn};
}
test('cold Mood wrapper and explicit factory never resolve the active role or old Canon/Relationship',()=>{
  function isolated(name){const file=path.resolve(__dirname,'../../dist/runtime',name),module={exports:{}},local=createRequire(file);vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,structuredClone,require:id=>{assert.ok(!['./character-pack.cjs','./canon.cjs','./relationship.cjs'].includes(id),'implicit '+id);return id==='./mood-plan-factory.cjs'?isolated(id.slice(2)):local(id);}});return module.exports;}
  const f=fixture('a'),api=isolated('mood-plan.cjs').createMood(f);assert.match(api.context({text:'hello'}).canon,/a summary/);assert.match(api.instruction(plan),/a style/);
});
test('A/B personality relationship policy tables and source IDs remain selected',()=>{
  const a=mood('a').api,b=mood('b').api;
  for(const [id,api]of [['a',a],['b',b]]){const c=api.context({text:'hello',stats:{energy:25},config:{scene:'home'}});assert.match(c.canon,new RegExp(id+' personality'));assert.equal(c.relationship,id+' relationship');assert.equal(c.sceneRule,id+' scene');assert.match(api.policy,new RegExp(id+' priority'));assert.match(api.planningPolicy,new RegExp(id+' planning'));assert.deepEqual(api.rules.concern.sourceIds,[id+'-source']);assert.equal(api.table().find(row=>row.id==='neutral').when,id+' when neutral');}
  assert.notEqual(a.instruction(plan),b.instruction(plan));assert.equal(a.validate(plan).intent,'respond');
});
test('interaction and activity hints follow each selected role name and its localized aliases',()=>{
  const a=fixture('a'),b=fixture('b');a.pack.manifest.name='甲角色';a.pack.manifest.presentation={localized:{en:{name:'A.*'},'zh-TW':{name:'A角色'},'zh-HK':{name:'Alex'}}};b.pack.manifest.name='乙角色';
  const first=createMood(a),second=createMood(b);
  assert.equal(first.eventHint('（用力扯甲角色的尾巴）').kind,'boundary-touch');
  assert.equal(second.eventHint('（用力扯甲角色的尾巴）').kind,'none');
  assert.equal(first.eventHint('（用力扯A.*的尾巴）').kind,'boundary-touch');
  assert.equal(first.eventHint('（用力扯a角色的尾巴）').kind,'boundary-touch');
  assert.equal(first.eventHint('（用力扯Axx的尾巴）').kind,'none');
  assert.equal(first.eventHint('游戏里（用力扯甲角色的尾巴）').kind,'none');
  assert.equal(first.eventHint('（用力扯你的尾巴）').kind,'boundary-touch');
  const breathless=(api,text='甲角色刚跑完')=>api.checkPresentation('喘气',[api.span(0,2,'breathless')],{text,stats:{energy:80}}).presentation[0].emotion;
  assert.equal(breathless(first),'breathless');assert.equal(breathless(second),'neutral');
  assert.equal(breathless(first,'Alex刚跑完'),'breathless');assert.equal(breathless(first,'Alexandria刚跑完'),'neutral');
  assert.equal(breathless(first,'甲角色的朋友刚跑完'),'neutral');assert.equal(breathless(first,'你同事刚跑完'),'neutral');
  const fatigue=text=>first.checkPresentation('累了',[first.span(0,2,'tired')],{text,stats:{energy:80}}).presentation[0].emotion;
  assert.equal(fatigue('甲角色看起来很累'),'tired');assert.equal(fatigue('甲角色的朋友很累'),'neutral');
  const result=first.complete('可以继续。',plan,null,{text:'甲角色正在开车，（摸甲角色的头）'});
  assert.match(result.text,/别再/);
  a.pack.manifest.name='改名';assert.equal(first.eventHint('（用力扯甲角色的尾巴）').kind,'boundary-touch');assert.equal(first.eventHint('（用力扯改名的尾巴）').kind,'none');
});
test('explicit structured decoder uses selected rules without resolving legacy Mood',()=>{
  const file=path.resolve(__dirname,'../../dist/runtime/dialogue-result.cjs'),module={exports:{}},local=createRequire(file);
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,require:id=>id==='./mood-plan.cjs'?new Proxy({},{get(){throw Error('legacy Mood read');}}):local(id)});
  const selected=mood('a').api;selected.rules.neutral.selectable=false;
  const result=module.exports.decode(JSON.stringify({segments:[{text:'你好。',emotion:'neutral'}]}),{mood:selected});assert.equal(result.diagnostic.reason,'structured');assert.equal(result.presentation[0].emotion,'neutral');
});
test('package profile public rules guards and method results do not mutate private behavior',()=>{
  const f=mood('a'),api=f.api,before=api.context({text:'hello'});
  f.data.behavior.mood.style='changed';f.data.relationship.instruction='changed';f.canon.profile.identity.summary='changed';f.pack.read=()=>{throw Error('late read');};
  api.rules.breathless.dependencies.length=0;api.rules.concern.sourceIds.push('changed');api.guardRules.length=0;api.dependencyChecks['actual-activity']=()=>true;
  const table=api.table();table.find(row=>row.id==='breathless').dependencies.length=0;assert.match(api.instruction(plan),/a style/);assert.deepEqual(api.context({text:'hello'}),before);
  const checked=api.checkPresentation('你好。',[api.span(0,3,'breathless')],{text:'hello'});assert.equal(checked.presentation[0].emotion,'neutral');assert.deepEqual(api.table().find(row=>row.id==='breathless').dependencies,['actual-activity']);
  const result=api.complete('你好。',plan,null,{text:'hello'});assert.equal(result.plan,result.diagnostic.finalPlan);result.plan.expressions[0]='angry';assert.equal(plan.expressions[0],'neutral');assert.equal(api.complete('你好。',plan,null,{text:'hello'}).plan.expressions[0],'neutral');
});
test('both real HTTP planner protocols use the bound A/B tables and policies',async t=>{
  const p=await provider(t),a=mood('a').api,b=mood('b').api,ra=Models.createMoodRoutes({mood:a}),rb=Models.createMoodRoutes({mood:b});
  for(const provider of ['chat','jev']){
    const before=p.requests.length,results=await Promise.all([ra.planMood({...p.config,provider},'',a.context({text:'hello a'})),rb.planMood({...p.config,provider},'',b.context({text:'hello b'}))]);assert.deepEqual(results,[plan,plan]);
    for(const id of ['a','b']){const body=p.requests.slice(before).find(row=>JSON.stringify(row).includes(id+' summary')),text=JSON.stringify(body);assert.ok(text.includes(id+' when neutral'));assert.ok(text.includes(id+(provider==='jev'?' policy':' planning')));assert.ok(!text.includes((id==='a'?'b':'a')+' summary'));if(provider==='chat')assert.equal(body.max_tokens,1024);else assert.equal(body.messages,undefined);}
  }
  assert.equal(p.requests.length,4);assert.throws(()=>ra.moodContent({choices:[{message:{content:JSON.stringify({...plan,expressions:['invalid']})}}]}),/规则表/);
});
test('explicit A/B Companions share their own planner through generation and mood commit',async t=>{
  const p=await provider(t),root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-mood-companion-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const a=mood('a').api,b=mood('b').api,ca=new Companion({root:path.join(root,'a'),mood:a}),cb=new Companion({root:path.join(root,'b'),mood:b});t.after(async()=>{ca.stop();cb.stop();await Promise.all([ca.drain(),cb.drain()]);});
  for(const c of [ca,cb])c.change(d=>d.routes.presentation={...p.config});
  const [first,second]=await Promise.all([ca.generateTurn({text:'hello a'},async({turnPlan})=>{assert.deepEqual(turnPlan,plan);return '你好。';}),cb.generateTurn({text:'hello b'},async()=> '你好。')]);assert.equal(first.text,'你好。');assert.equal(second.text,'你好。');assert.equal(p.requests.length,2);
  ca.commitMood({...plan,expressions:['amused']});cb.commitMood(plan);assert.deepEqual(ca.lastMood.plan.expressions,['amused']);assert.deepEqual(cb.lastMood.plan.expressions,['neutral']);assert.equal(ca.mood,a);assert.equal(cb.mood,b);
});
test('cancelled explicit A planning never publishes while B can complete independently',async t=>{
  const p=await provider(t),root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-mood-cancel-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const ca=new Companion({root:path.join(root,'a'),mood:mood('a').api}),cb=new Companion({root:path.join(root,'b'),mood:mood('b').api});t.after(async()=>{ca.stop();cb.stop();await Promise.all([ca.drain(),cb.drain()]);});for(const c of [ca,cb])c.change(d=>d.routes.presentation={...p.config});
  let entered,release;const ready=new Promise(resolve=>entered=resolve);p.setRespond(body=>JSON.stringify(body).includes('hold a')?new Promise(resolve=>{release=resolve;entered();}):{choices:[{message:{content:JSON.stringify(plan)}}]});
  let generated=0;const pending=ca.generateTurn({text:'hold a'},async()=>{generated++;return '迟到';});const rejected=assert.rejects(pending,/取消/);await ready;ca.stop();await rejected;const result=await cb.generateTurn({text:'hello b'},async()=> '你好。');release({choices:[{message:{content:JSON.stringify(plan)}}]});assert.equal(generated,0);assert.equal(result.text,'你好。');assert.equal(ca.lastMood,undefined);assert.equal(p.requests.length,2);
});
test('explicit missing Mood dependencies fail before using compatibility services',()=>{
  const f=fixture('a');assert.throws(()=>createMood({pack:f.pack}),/缺少/);assert.throws(()=>Models.createMoodRoutes({mood:{}}),/缺少/);assert.throws(()=>new Companion({root:'unused',mood:{}}),/缺少/);f.data.behavior.mood={definitions:{}};assert.throws(()=>createMood(f),/Missing character expression/);
});
