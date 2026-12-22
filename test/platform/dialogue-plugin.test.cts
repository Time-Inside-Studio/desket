// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../../tools/loopback-port.cts');
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
const {createDialogueHandle}=require('../../dist/runtime/platform/dialogue-service.cjs');
const {createDialogueRuntime}=require('../../dist/runtime/plugins/dialogue-runtime.cjs');
const UI=require('../../dist/runtime/platform/ui-contributions.cjs');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function aiOptions(id='alpha'){
  return {pack:{manifest:{characterId:'test.'+id,runtime:{adapter:'layered-v1'}},read:()=>({roleInstruction:id+' persona',evidenceInstruction:id+' evidence',responseInstruction:id+' style'})},
    canon:{normalizeContext:x=>x,buildContext:()=>({summary:id,evidence:'synthetic evidence',sourceIds:[id]}),validateResponse:()=>({ok:true}),fallback:()=>({text:'本地回应'})},
    touchDialogue:{buildPrompt:()=>id+' touch'},mood:{instruction:()=>id+' mood',table:()=>[{id:'neutral'}],span:(start,end,emotion)=>({start,end,emotion,sweat:'none',tail:'calm'}),structuredInstruction:'use segments'}};
}
async function fixture(t){
  let data={},revision=0;const repo={core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=next;revision++;}};
  const host=new PluginHost({repository:repo,plugins:[require('../../dist/runtime/plugins/dialogue.cjs')]});await host.ready;
  let invalidations=0;const ports={quitting:false,onInvalidate:()=>invalidations++};
  const h=createDialogueHandle(()=>host.get('character.dialogue','dialogue'),{aiOptions:aiOptions(),ports:()=>ports});
  t.after(async()=>{await h.dispose();await host.dispose();});
  return {host,h,ports,invalidations:()=>invalidations,toggle:enabled=>host.toggle('business.dialogue',enabled,repo.core().revision)};
}
async function provider(t){
  const calls=[];let respond=()=>({status:200,text:JSON.stringify({choices:[{message:{content:'收到。'},finish_reason:'stop'}]})});
  const server=http.createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;const call={url:req.url,authorization:req.headers.authorization,body:JSON.parse(raw)};calls.push(call);const result=await respond(call);if(res.destroyed)return;res.writeHead(result.status,{'Content-Type':'application/json'});res.end(result.text);});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  return {calls,set:fn=>respond=fn,config:{baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'synthetic-model',maxOutputTokens:19}};
}
const reply=(h,config,extra={})=>h.ai.reply({config,text:'你好',stats:{settings:{},story:{}},...extra});
test('production plugin contributes real role dialogue and both removable model settings',async t=>{
  const {host,h,toggle}=await fixture(t);assert.equal(host.view().items[0].status,'running');assert.deepEqual(host.ui().items.map(x=>x.block),['chat','presentationModel']);assert.ok(h.owner);
  const before=host.ui();await toggle(false);assert.equal(h.enabled,false);assert.equal(h.owner,null);assert.deepEqual(host.ui().items,[]);
  for(const purpose of ['chat','presentation'])for(const command of ['model-test','models-list','vision-test'])assert.doesNotThrow(()=>UI.guard(host.ui(),command,{purpose}));
  await toggle(true);assert.throws(()=>UI.guard(host.ui(),'model-test',{purpose:'chat',uiRevision:before.revision}),/入口已改变/);
});
test('plugin disable aborts but drains noncooperative work and denies old owners after reenable',async t=>{
  const {h,toggle,invalidations}=await fixture(t),ready=deferred(),done=deferred();let signal;
  const owner=h.owner,pending=h.run(s=>{signal=s;ready.resolve();return done.promise;});const rejected=assert.rejects(pending,/停用|取消/);await ready.promise;
  let stopped=false;const stop=toggle(false).then(()=>stopped=true);await new Promise(r=>setImmediate(r));assert.equal(signal.aborted,true);assert.equal(stopped,false);assert.equal(h.enabled,false);
  done.resolve('迟到结果');await rejected;await stop;assert.equal(invalidations(),1);await assert.rejects(h.run(()=> 'denied'),/停用/);
  await toggle(true);assert.notEqual(h.owner,owner);assert.equal(await h.run(()=> 'fresh'),'fresh');
});
test('configuration invalidation revokes old results without replacing the shared plugin owner',async t=>{
  const {h}=await fixture(t),done=deferred();let signal;const owner=h.owner,pending=h.run(s=>{signal=s;return done.promise;}),rejected=assert.rejects(pending,/取消/);
  h.invalidate();assert.equal(signal.aborted,true);done.resolve('stale');await rejected;assert.equal(h.owner,owner);assert.equal(await h.run(()=> 'new configuration'),'new configuration');
});
test('independent roles share transport without sharing persona or cancellation epoch',async t=>{
  const runtime=createDialogueRuntime(),a=createDialogueHandle(()=>runtime,{aiOptions:aiOptions('a'),ports:()=>({})}),b=createDialogueHandle(()=>runtime,{aiOptions:aiOptions('b'),ports:()=>({})});
  t.after(async()=>{await a.dispose();await b.dispose();await runtime.close();});
  const p=await provider(t);
  await Promise.all([reply(a,p.config),reply(b,p.config)]);assert.equal(p.calls.length,2);for(const id of ['a','b'])assert.ok(p.calls.some(c=>JSON.stringify(c.body).includes(id+' persona')));
  const d=deferred(),pending=a.run(()=>d.promise),rejected=assert.rejects(pending);a.invalidate();assert.equal(await b.run(()=> 'b active'),'b active');d.resolve();await rejected;
});
test('real loopback requests keep selected model, key and budget and do not change input config',async t=>{
  const {h}=await fixture(t),p=await provider(t),before=structuredClone(p.config);
  assert.equal(await reply(h,p.config,{key:'synthetic-key'}),'收到。');assert.equal(p.calls.length,1);assert.equal(p.calls[0].body.model,'synthetic-model');assert.equal(p.calls[0].body.max_tokens,19);assert.equal(p.calls[0].authorization,'Bearer synthetic-key');assert.deepEqual(p.config,before);assert.notEqual(p.calls[0].body.stream,true);
});
test('HTTP and malformed-content failures never retry or expose private response bodies',async t=>{
  const {h}=await fixture(t),p=await provider(t);
  for(const status of [401,429,500]){p.set(()=>({status,text:'synthetic-private-body'}));const before=p.calls.length;await assert.rejects(reply(h,p.config),e=>!e.message.includes('synthetic-private-body'));assert.equal(p.calls.length,before+1);}
  for(const text of ['not-json',JSON.stringify({choices:[{message:{content:''}}]})]){p.set(()=>({status:200,text}));const before=p.calls.length;await assert.rejects(reply(h,p.config));assert.equal(p.calls.length,before+1);}
});
test('saved-purpose timeout bounds the actual network request once',async t=>{
  const {h}=await fixture(t),p=await provider(t),ready=deferred(),done=deferred();p.set(async()=>{ready.resolve();return done.promise;});
  const pending=reply(h,p.config,{timeoutMs:60}),rejected=assert.rejects(pending,/超时/);await ready.promise;await rejected;assert.equal(p.calls.length,1);done.resolve({status:200,text:'{}'});
});
test('plugin-owned offline diagnostics drain, while a stopped role cannot recreate a session',async t=>{
  const {h,toggle}=await fixture(t),done=deferred();let signal;const pending=h.probe(s=>{signal=s;return done.promise;}),rejected=assert.rejects(pending,/取消|停用/);
  const stop=toggle(false);await new Promise(r=>setImmediate(r));assert.equal(signal.aborted,true);done.resolve('late probe');await rejected;await stop;
  await toggle(true);await h.dispose();assert.equal(h.enabled,false);await assert.rejects(h.run(()=> 'no recreation'),/停用/);
});
test('revoked settings preserve the independent memory, image and QQ purposes',()=>{
  const ui={revision:1,items:[{id:'memory',kind:'settings',scope:'role',section:'models',block:'memory'}]};
  const p=UI.guard(ui,'role-save',{section:'models',patch:{models:{qq:{}}}});assert.deepEqual(p.modelPurposes,['qq']);
  for(const purpose of ['chat','presentation'])assert.throws(()=>UI.guard(ui,'role-save',{section:'models',patch:{models:{[purpose]:{}}}}),/设置 → AI 聊天/);
});
test('configuration changes cancel an owned diagnostic and suppress its late result',async t=>{
  const {h}=await fixture(t),done=deferred();let signal;
  const task=h.probe(s=>{signal=s;return done.promise;}),rejected=assert.rejects(task,/取消|停用/);
  h.invalidate();assert.equal(signal.aborted,true);done.resolve('stale diagnostic');await rejected;
});
test('failed role cleanup remains withdrawn and retryable without a new live owner',async t=>{
  const {h,ports,toggle,host}=await fixture(t);const owner=h.owner;ports.onInvalidate=()=>{throw Error('disk failure');};
  await assert.rejects(toggle(false),/释放|清理/);assert.equal(h.enabled,false);assert.equal(host.view().items[0].status,'stop-failed');assert.deepEqual(host.ui().items,[]);
  ports.onInvalidate=()=>{};await toggle(false);await toggle(true);assert.notEqual(h.owner,owner);
});
