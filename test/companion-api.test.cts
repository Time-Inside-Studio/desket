// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const Models=require('../dist/runtime/model-routes.cjs'),{Companion}=require('./fixtures/companion.cts');
async function setup(t,handler){
  const calls=[],server=http.createServer(async(req,res)=>{
    let text='';for await(const chunk of req)text+=chunk;
    const call={url:req.url,method:req.method,auth:req.headers.authorization,body:text?JSON.parse(text):null};calls.push(call);
    try{const data=await handler(call,res);if(!res.writableEnded)res.end(JSON.stringify(data));}catch{res.statusCode=500;res.end('{}');}
  });
  await listenLoopback(server);
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-route-api-'));
  t.after(()=>{server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  return {baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',calls,c:new Companion({root,safe:{isEncryptionAvailable:()=>false}})};
}
test('both routes discover with saved keys before selecting models, without generating or saving drafts',async t=>{
  const {c,baseUrl,calls}=await setup(t,()=>({data:[{id:'jev-latest'},{id:'text-small'},{id:'text-small'},{id:'bad\nmodel'}]}));
  for(const role of ['presentation','memory']){
    await c.command('route:save',{role,provider:role==='presentation'?'jev':'chat',baseUrl,model:'',enabled:false,apiKey:role+'-fake-key'});
    const before=JSON.stringify(c.store.data.routes);
    const r=await c.command('route:models',{role,model:'',enabled:true,apiKey:''});
    assert.deepEqual(r.models,['jev-latest','text-small']);assert.equal(r.baseUrl,baseUrl);
    assert.equal(JSON.stringify(c.store.data.routes),before);assert.doesNotMatch(JSON.stringify(r),/fake-key/);
  }
  assert.deepEqual(calls.map(r=>[r.url,r.method,r.auth,r.body]),[
    ['/v1/models','GET','Bearer presentation-fake-key',null],['/v1/models','GET','Bearer memory-fake-key',null]
  ]);
  assert.deepEqual(c.store.data.memories,[]);assert.deepEqual(c.store.data.pending,[]);
});
test('Jev discovery derives the versioned model endpoint, including a full SystemOne URL',async t=>{
  const {baseUrl,calls}=await setup(t,()=>({data:[{id:'jev-latest'}]}));
  for(const base of [baseUrl,baseUrl.replace(/\/v1$/,''),baseUrl+'/systemone'])await Models.listModels({provider:'jev',baseUrl:base},'fake');
  assert.ok(calls.every(c=>c.url==='/v1/models'&&c.method==='GET'));
});
test('unsupported Jev lists remain errors, auth errors are not retried and no response body leaks',async t=>{
  let status=404;const {c,baseUrl,calls}=await setup(t,(_call,res)=>{res.statusCode=status;res.end('private-provider-payload');});
  await assert.rejects(c.command('route:models',{role:'presentation',provider:'jev',baseUrl}),/手动填写/);
  status=401;await assert.rejects(c.command('route:models',{role:'presentation',provider:'jev',baseUrl}),e=>/未授权/.test(e.message)&&!e.message.includes('private'));
  assert.equal(calls.length,2);
});
test('discovery rejects cross-origin saved credentials and Jev memory without network requests',async t=>{
  const {c,baseUrl,calls}=await setup(t,()=>({data:[{id:'x'}]}));
  await c.command('route:save',{role:'presentation',provider:'jev',baseUrl,apiKey:'saved-fake-key'});
  await assert.rejects(c.command('route:models',{role:'presentation',baseUrl:'https://other.test/v1'}),/重新输入/);
  await assert.rejects(c.command('route:models',{role:'memory',provider:'jev',baseUrl}),/文本生成/);
  await assert.rejects(c.command('route:models',{role:'invalid',baseUrl}),/分区/);
  await assert.rejects(c.command('route:models',{role:'memory',baseUrl:''}),/填写接口地址/);
  assert.equal(calls.length,0);
});
test('model listing cancellation and saving discard late results; concurrent calls are rejected',async t=>{
  let arrived;const {c,baseUrl}=await setup(t,async()=>{arrived();await new Promise(r=>setTimeout(r,100));return {data:[{id:'stale'}]};});
  for(const action of ['cancel','save']){
    const received=new Promise(r=>arrived=r),pending=c.command('route:models',{role:'memory',baseUrl});
    const rejected=assert.rejects(pending,/取消/);await received;
    await assert.rejects(c.command('route:models',{role:'memory',baseUrl}),/正在请求/);
    await c.command('route:'+action,{role:'memory',baseUrl,model:'kept-model',enabled:false});await rejected;
  }
  assert.equal(c.store.data.routes.memory.model,'kept-model');
});
test('both route tests validate their real protocol using synthetic inputs, without saving settings or memories',async t=>{
  const {c,baseUrl,calls}=await setup(t,call=>{
    if(call.url.endsWith('/systemone'))return {answers:Object.fromEntries(Object.keys(call.body.questions).map(k=>[k,{type:'choice',choice:{phases:'single',start:'amused',middle:'amused',end:'amused',intent:'respond',interest:'topic',engagement:'normal'}[k],confidence:1}]))};
    const row=JSON.parse(call.body.messages[1].content).messages[0];
    return {choices:[{message:{content:JSON.stringify({memories:[{text:'用户喜欢温水',sourceId:row.id,quote:'喜欢喝温水'}]})}}]};
  });
  await c.command('memory:save',{text:'用户已有的记忆'});const before=JSON.stringify({routes:c.store.data.routes,memories:c.store.data.memories,pending:c.store.data.pending});
  for(const role of ['presentation','memory']){
    const result=await c.command('route:test',{role,provider:role==='presentation'?'jev':'chat',baseUrl,model:role==='presentation'?'jev-latest':'text-small',apiKey:'draft-fake-key',enabled:false});
    assert.ok(result.latencyMs>=0);assert.deepEqual(Object.keys(result),['latencyMs']);
  }
  assert.equal(calls[0].url,'/v1/systemone');assert.equal(Object.keys(calls[0].body.questions).length,9);
  assert.equal(calls[1].url,'/v1/chat/completions');assert.equal(calls[1].body.max_tokens,2400);
  assert.equal(JSON.stringify({routes:c.store.data.routes,memories:c.store.data.memories,pending:c.store.data.pending}),before);
});
test('generation test errors remain actionable without revealing provider payloads',async t=>{
  let status=401;const {c,baseUrl}=await setup(t,(_call,res)=>{res.statusCode=status;res.end('private-provider-payload');});
  for(const [code,message] of [[401,/密钥/],[403,/权限/],[429,/额度/],[404,/路径或模型/]]){
    status=code;await assert.rejects(c.command('route:test',{role:'memory',baseUrl,model:'x'}),e=>message.test(e.message)&&!e.message.includes('private'));
  }
});

test('memory route test rejects truncated and unattributable protocol responses',async t=>{
  let mode='truncated';
  const {c,baseUrl}=await setup(t,()=>{
    if(mode==='truncated')return {choices:[{finish_reason:'length',message:{content:JSON.stringify({memories:[]})}}]};
    return {choices:[{message:{content:JSON.stringify({memories:[{sourceId:'unknown',text:'假',quote:'温水'}]})}}]};
  });
  await assert.rejects(c.command('route:test',{role:'memory',baseUrl,model:'x'}),e=>e.code==='truncated');
  mode='unknown';
  await assert.rejects(c.command('route:test',{role:'memory',baseUrl,model:'x'}),e=>e.code==='invalid-source');
});
