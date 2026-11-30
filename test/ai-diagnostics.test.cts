// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const P=require('../dist/runtime/ai-diagnostics.cjs');
async function mock(t,handler){
  const server=http.createServer(handler);await listenLoopback(server);
  t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  return `http://127.0.0.1:${server.address().port}`;
}
test('vision probe uploads a random image-only challenge and never treats HTTP success as visual understanding',async t=>{
  let mode='pass',received,count=0;
  const base=await mock(t,(req,res)=>{let text='';req.on('data',b=>text+=b);req.on('end',()=>{
    count++;received=JSON.parse(text);const content=received.messages[0].content,url=content.find(x=>x.type==='image_url').image_url.url;
    const png=Buffer.from(url.split(',')[1],'base64'),length=png.readUInt32BE(33),raw=require('node:zlib').inflateSync(png.subarray(41,41+length));
    const names={'255,0,0':'红色','0,0,255':'蓝色','255,255,0':'黄色','0,180,0':'绿色'},answer=names[[...raw.subarray(1,4)].join(',')]+'，'+names[[...raw.subarray(97,100)].join(',')];
    if(mode==='auth'){res.writeHead(401);res.end('PRIVATE_PROVIDER_PAYLOAD');return;}
    if(mode==='reasoning-only'||received.max_tokens<1024){res.end(JSON.stringify({choices:[{finish_reason:'length',message:{content:null,reasoning_content:'PRIVATE_REASONING'}}]}));return;}
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:mode==='pass'?answer:'OK',reasoning_content:'PRIVATE_REASONING'}}]}));
  });});
  const result=await P.testVision({baseUrl:base+'/v1',model:'m'});assert.equal(result.vision,'supported');assert.equal(received.max_tokens,2048);assert.equal(received.messages[0].content.length,2);assert.doesNotMatch(JSON.stringify(result),/base64|answer|content|PRIVATE/);assert.equal(count,1);
  mode='reasoning-only';const before=count;await assert.rejects(P.testVision({baseUrl:base+'/v1',model:'m'}),error=>error.code==='truncated'&&/未自动重试/.test(error.message)&&!/PRIVATE/.test(error.message));assert.equal(count,before+1);
  mode='text-only';await assert.rejects(P.testVision({baseUrl:base+'/v1',model:'m'}),/能力仍未确认/);
  mode='auth';await assert.rejects(P.testVision({baseUrl:base+'/v1',model:'m'}),error=>/未授权/.test(error.message)&&!/PRIVATE/.test(error.message));
});
test('diagnostics reuse only same-origin saved keys, prefer drafts and never mutate saved settings',()=>{
  const saved={baseUrl:'https://example.test/v1',model:'saved'},copy={...saved};
  assert.equal(P.prepare({baseUrl:saved.baseUrl,apiKey:''},saved,'saved-key').key,'saved-key');
  assert.equal(P.prepare({baseUrl:'https://other.test',apiKey:'new-key'},saved,'saved-key').key,'new-key');
  assert.throws(()=>P.prepare({baseUrl:'https://other.test',apiKey:''},saved,'saved-key'),/域名已更换/);
  assert.throws(()=>P.prepare({baseUrl:'https://example.test',apiKey:'bad\nkey'}),/密钥格式/);
  assert.throws(()=>P.prepare({baseUrl:'http://remote.test'}),/HTTPS/);
  assert.deepEqual(saved,copy);
  for(const url of ['https://example.test/v1/','https://example.test/v1/models','https://example.test/v1/chat/completions'])assert.equal(P.baseOf(url),'https://example.test/v1');
});
test('model listing authenticates, de-duplicates, validates IDs, and detects bare-root /v1',async t=>{
  const paths=[];let auth;
  const base=await mock(t,(req,res)=>{paths.push(req.url);auth=req.headers.authorization;if(req.url==='/models'){res.writeHead(404);res.end();}else res.end(JSON.stringify({data:[{id:'z'},{id:'a'},{id:'z'},{id:''},{id:12},{id:'bad\nname'}]}));});
  const result=await P.listModels({baseUrl:base,key:'test-only'});
  assert.deepEqual(result,{models:['a','z'],baseUrl:base+'/v1'});assert.deepEqual(paths,['/models','/v1/models']);assert.equal(auth,'Bearer test-only');
});
test('connection test allows reasoning headroom, returns timing but not content or credentials',async t=>{
  let received,auth;
  const base=await mock(t,(req,res)=>{let text='';req.on('data',c=>text+=c);req.on('end',()=>{received=JSON.parse(text);auth=req.headers.authorization;res.end(JSON.stringify({choices:[{message:{content:'test-only-secret echoed by provider'}}]}));});});
  const result=await P.testConnection({baseUrl:base+'/v1',model:'draft-model',key:'test-only-secret'});
  assert.equal(result.model,'draft-model');assert.ok(result.latencyMs>=0);assert.equal(auth,'Bearer test-only-secret');assert.equal(received.max_tokens,2048);assert.equal(received.stream,false);assert.equal(received.messages.length,1);assert.equal(received.model,'draft-model');assert.doesNotMatch(JSON.stringify(result),/test-only-secret|content/);
  await assert.rejects(P.testConnection({baseUrl:base,model:''}),/模型名称/);
});
test('HTTP failures are safe, never leak provider bodies and do not retry auth errors',async t=>{
  let count=0,status=401;
  const base=await mock(t,(_req,res)=>{count++;res.writeHead(status);res.end('provider secret diagnostics');});
  await assert.rejects(P.listModels({baseUrl:base}),error=>/未授权/.test(error.message)&&!error.message.includes('secret'));assert.equal(count,1);
  status=429;await assert.rejects(P.testConnection({baseUrl:base,model:'m'}),/额度不足/);assert.equal(count,2);
  status=404;await assert.rejects(P.listModels({baseUrl:base+'/custom'}),/手动填写/);assert.equal(count,3);
});
test('models reject empty/incompatible JSON, test rejects non-text results and response size is bounded',async t=>{
  let data='bad json';
  const base=await mock(t,(_req,res)=>res.end(data));
  await assert.rejects(P.listModels({baseUrl:base}),/JSON/);
  data='{"data":[]}';await assert.rejects(P.listModels({baseUrl:base}),/未检索到/);
  data='{}';await assert.rejects(P.listModels({baseUrl:base}),/格式不兼容/);await assert.rejects(P.testConnection({baseUrl:base,model:'m'}),/未返回文字/);
  data='x'.repeat(1048577);await assert.rejects(P.listModels({baseUrl:base}),/响应过大/);
});
test('timeout covers streamed bodies, cancellation works and credentials are never redirected',async t=>{
  let redirect=false;
  const base=await mock(t,(_req,res)=>{if(redirect){res.writeHead(302,{Location:'http://127.0.0.1:1/leak'});res.end();}else{res.writeHead(200,{'Content-Type':'application/json'});res.write('{');}});
  await assert.rejects(P.listModels({baseUrl:base,timeoutMs:30}),/超时/);
  const controller=new AbortController(),pending=P.testConnection({baseUrl:base,model:'m',signal:controller.signal});controller.abort();await assert.rejects(pending,/取消/);
  redirect=true;await assert.rejects(P.listModels({baseUrl:base,key:'not-forwarded'}),/连接失败/);
});
