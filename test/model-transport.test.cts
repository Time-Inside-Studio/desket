// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {chatRequest,requestJSON,endpoint}=require('../dist/runtime/model-transport.cjs');
async function server(t,handler){
  const calls=[],s=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const call={url:req.url,headers:req.headers,body:JSON.parse(raw)};calls.push(call);handler(call,res);});
  await listenLoopback(s);t.after(()=>{s.closeAllConnections();s.close();});return {base:'http://127.0.0.1:'+s.address().port,calls};
}
const body=()=>({model:'synthetic',temperature:0.8,max_tokens:512,messages:[{role:'system',content:'规则甲'},{role:'user',content:'你好'},{role:'system',content:'规则乙'}]});
const envelope=content=>({choices:[{finish_reason:'stop',message:{content}}],usage:{prompt_tokens:10,completion_tokens:3,total_tokens:13}});
test('SDK uses direct endpoints, preserves ordered messages and budgets, and reports real SDK completion',async t=>{
  const mock=await server(t,(_call,res)=>res.end(JSON.stringify(envelope('收到。'))));
  for(const suffix of ['','/v1','/v1/chat/completions']){
    let diagnostic;const input=body(),before=structuredClone(input),result=await chatRequest(mock.base+suffix,{body:input,key:'synthetic-test-key',onDiagnostic:d=>diagnostic=d});
    assert.equal(result.choices[0].message.content,'收到。');assert.deepEqual(result.usage,envelope('').usage);
    assert.deepEqual(diagnostic,{backend:'sdk',compatibility:false,attempts:1});assert.deepEqual(input,before);
    const call=mock.calls.at(-1);assert.equal(call.url,suffix?'/v1/chat/completions':'/chat/completions');
    assert.deepEqual(call.body.messages,input.messages);assert.equal(call.body.max_tokens,512);assert.equal(call.headers.authorization,'Bearer synthetic-test-key');
    assert.equal(call.body.tools,undefined);assert.equal(call.body.response_format,undefined);assert.notEqual(call.body.stream,true);
  }
  assert.equal(mock.calls.length,3);
});
test('existing JSON mode and inline image detail survive SDK conversion without mutating history',async t=>{
  const mock=await server(t,(_call,res)=>res.end(JSON.stringify(envelope('收到。'))));
  const input=body();input.response_format={type:'json_object'};input.messages[1].content=[{type:'text',text:'图片1'},{type:'image_url',image_url:{url:'data:image/jpeg;base64,/9j/2Q==',detail:'low'}}];
  const before=structuredClone(input);await chatRequest(mock.base,{body:input});assert.deepEqual(mock.calls[0].body.messages,input.messages);assert.deepEqual(mock.calls[0].body.response_format,input.response_format);assert.deepEqual(input,before);
  input.messages[1].content[1].image_url.url='https://example.invalid/private.png';await assert.rejects(chatRequest(mock.base,{body:input}));assert.equal(mock.calls.length,1);
});

test('SDK omits token limit parameters when the caller supplies no output budget',async t=>{
  const mock=await server(t,(_call,res)=>res.end(JSON.stringify(envelope('收到。'))));
  const input=body();delete input.max_tokens;const before=structuredClone(input);
  await chatRequest(mock.base,{body:input});assert.deepEqual(input,before);assert.equal(mock.calls.length,1);
  for(const field of ['max_tokens','max_completion_tokens','max_output_tokens'])assert.equal(Object.hasOwn(mock.calls[0].body,field),false,field+' must be omitted');
});
test('HTTP failures and redirects issue exactly one request and never expose provider bodies',async t=>{
  let status=401;const mock=await server(t,(_call,res)=>{res.writeHead(status,{Location:mock.base+'/redirected'});res.end('synthetic-private-provider-body');});
  for(const code of [401,403,404,405,429,500,302]){status=code;const count=mock.calls.length;await assert.rejects(chatRequest(mock.base,{body:body()}),error=>!error.message.includes('synthetic-private'));assert.equal(mock.calls.length,count+1);}
});
test('SDK-incompatible envelope reuses the received bytes without another network request',async t=>{
  const data={...envelope([{type:'output_text',text:'收到。'}]),model:123};const mock=await server(t,(_call,res)=>res.end(JSON.stringify(data)));let diagnostic;
  assert.deepEqual(await chatRequest(mock.base,{body:body(),onDiagnostic:d=>diagnostic=d}),data);
  assert.deepEqual(diagnostic,{backend:'sdk',compatibility:true,attempts:1});assert.equal(mock.calls.length,1);
  assert.equal(require('../dist/runtime/model-content.cjs').text(data),'收到。');
});
test('invalid JSON and both response byte limits fail once before SDK parsing',async t=>{
  let text='synthetic-invalid-json';const mock=await server(t,(_call,res)=>res.end(text));
  await assert.rejects(chatRequest(mock.base,{body:body(),profile:'chat'}),/有效.*JSON/);
  text=JSON.stringify(envelope('大'.repeat(100000)));
  for(const [profile,maxBytes] of [['chat',256000],['aux',262144]])await assert.rejects(chatRequest(mock.base,{body:body(),profile,maxBytes}),/过大/);
  assert.equal(mock.calls.length,3);
});
test('cancellation before headers and during body reading rejects once, including already-aborted calls',async t=>{
  let arrived;const mock=await server(t,(_call,res)=>{if(res.req.url.includes('body')){res.writeHead(200,{'Content-Type':'application/json'});res.write('{');}arrived();});
  for(const suffix of ['/headers','/body']){
    const ready=new Promise(r=>arrived=r),controller=new AbortController();const task=chatRequest(mock.base+suffix,{body:body(),profile:'chat',signal:controller.signal});const rejected=assert.rejects(task,/取消/);await ready;controller.abort();await rejected;
  }
  assert.equal(mock.calls.length,2);const controller=new AbortController();controller.abort();await assert.rejects(chatRequest(mock.base,{body:body(),signal:controller.signal}),/取消/);assert.equal(mock.calls.length,2);
});
test('total timeout also bounds response bodies and the compatibility result',async t=>{
  const mock=await server(t,(_call,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.write('{');});
  await assert.rejects(chatRequest(mock.base,{body:body(),profile:'chat',timeoutMs:100}),/超时/);assert.equal(mock.calls.length,1);
});
test('non-chat protocols remain plain JSON requests and legacy override is explicit',async t=>{
  const result={status:'ok',retcode:0,data:{message_id:7}},mock=await server(t,(_call,res)=>res.end(JSON.stringify(result)));
  assert.deepEqual(await requestJSON(mock.base+'/send_private_msg',{body:{user_id:'10000',message:'合成消息'}}),result);assert.equal(mock.calls[0].url,'/send_private_msg');
  process.argv.push('--model-transport=legacy');try{let d;await chatRequest(mock.base,{body:body(),onDiagnostic:value=>d=value});assert.deepEqual(d,{backend:'legacy',attempts:1});}finally{process.argv.pop();}
  assert.equal(mock.calls.length,2);
});
test('unsafe completion addresses fail before network access',()=>{
  for(const value of ['http://example.invalid/v1','https://user:synthetic@example.invalid/v1','https://example.invalid/?key=synthetic','file:///synthetic'])assert.throws(()=>endpoint(value));
});
