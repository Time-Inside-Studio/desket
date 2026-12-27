// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {chatRequest,streamChatRequest,requestJSON,endpoint}=require('../dist/runtime/model-transport.cjs');
const {StreamDialogueFilter}=require('../dist/runtime/dialogue-stream.cjs');
async function server(t,handler){
  const calls=[],s=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const call={url:req.url,headers:req.headers,body:JSON.parse(raw)};calls.push(call);handler(call,res);});
  await listenLoopback(s);t.after(()=>{s.closeAllConnections();s.close();});return {base:'http://127.0.0.1:'+s.address().port,calls};
}
const body=()=>({model:'synthetic',temperature:0.8,max_tokens:512,messages:[{role:'system',content:'规则甲'},{role:'user',content:'你好'},{role:'system',content:'规则乙'}]});
const envelope=content=>({choices:[{finish_reason:'stop',message:{content}}],usage:{prompt_tokens:10,completion_tokens:3,total_tokens:13}});
test('custom sampling reaches both SDK and streaming chat requests',async t=>{
  const mock=await server(t,(_call,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(envelope('收到')));});
  const sampling={temperature:0,top_p:0.8,top_k:40,frequency_penalty:-0.2,presence_penalty:0};
  const input={...body(),sampling};
  await chatRequest(mock.base,{body:input});
  await streamChatRequest(mock.base,{body:input});
  for(const call of mock.calls){
    for(const [name,value] of Object.entries(sampling))assert.equal(call.body[name],value);
    assert.equal(call.body.sampling,undefined);
  }
  assert.equal(input.temperature,0.8);
});
test('global usage groups responses by host and model and counts trailing stream usage once', async context => {
  const usage = require('../dist/runtime/model-usage.cjs');
  const fs = require('node:fs'), path = require('node:path');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'desket-usage-'));
  context.after(() => {
    usage.openGlobal('');
    fs.rmSync(root, { recursive: true, force: true });
  });
  const mock = await server(context, (call, response) => {
    if (!call.body.stream) return response.end(JSON.stringify(envelope('收到')));
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.end('data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2}}\n\ndata: [DONE]\n\n');
  });
  usage.openGlobal(root);
  const options = { body: { ...body(), model: 'demo' }, character: 'role.demo', feature: 'chat' };
  await chatRequest(mock.base + '/private-path', options);
  await streamChatRequest(mock.base, options);
  assert.equal(mock.calls[1].body.stream_options.include_usage, true);
  await usage.measure('https://example.com',options,async()=>({usage:{input_tokens:2,output_tokens:3}}));
  await assert.rejects(usage.measure('https://example.com',{body:{model:'other'}},async()=>{throw Error('failed');}));
  usage.openGlobal(root);
  const { rows, requests } = usage.globalUsage();
  assert.deepEqual(rows[0], { provider: new URL(mock.base).host, model: 'demo', calls: 2, input: 15, output: 5, total: 20, unknown: 0, durationMs: requests[2].durationMs + requests[3].durationMs });
  assert.equal(requests.length,4);
  assert.equal(requests[0].status,'failed');
  assert.equal(requests[0].total,null);
  assert.equal(requests[3].inputLength,8);
  assert.equal(requests[3].outputLength,2);
  assert.equal(requests[3].character,'role.demo');
  assert.equal(requests[3].feature,'chat');
  assert.equal(requests[3].total,13);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'model-usage.jsonl'),'utf8'),/private-path|你好|收到/);
  assert.equal(rows[1].total, 5);
  assert.equal(rows[2].unknown, 1);
  assert.equal(rows.length, 3);
});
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
  status = 502;
  for (const send of [chatRequest, streamChatRequest]) {
    const count = mock.calls.length;
    await assert.rejects(send(mock.base, { body: body(), profile: 'chat' }), { httpStatus: 502, code: 'http-502', message: /网关.*502/ });
    assert.equal(mock.calls.length, count + 1);
  }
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
test('responses protocol normalizes request payloads and non-streaming output',async t=>{
  const mock=await server(t,(_call,res)=>{
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({id:'resp_1',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'收到，响应正常。'}]}],usage:{input_tokens:12,output_tokens:5,total_tokens:17}}));
  });
  const result=await chatRequest(mock.base+'/v1',{provider:'responses',body:body(),key:'synthetic-resp-key'});
  assert.equal(mock.calls[0].url,'/v1/responses');
  assert.equal(mock.calls[0].body.instructions,'规则甲\n\n规则乙');
  assert.equal(mock.calls[0].body.max_output_tokens,512);
  assert.deepEqual(mock.calls[0].body.input,[{type:'message',role:'user',content:[{type:'input_text',text:'你好'}]}]);
  assert.equal(mock.calls[0].body.stream,true);
  assert.equal(mock.calls[0].body.store,false);
  assert.equal(result.choices[0].message.content,'收到，响应正常。');
  assert.deepEqual(result.usage,{prompt_tokens:12,completion_tokens:5,total_tokens:17});
});
test('stream EOF and DONE alone never imply stop, and malformed events cannot be skipped', async t => {
  const endings = ['', 'data: [DONE]\n\n', 'data: broken\n\ndata: {"choices":[{"finish_reason":"stop"}]}\n\n'];
  const mock = await server(t, (_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: {"choices":[{"delta":{"content":"半句"}}]}\n\n' + endings.shift());
  });
  const send = () => streamChatRequest(mock.base, { body: body() });
  assert.equal((await send()).choices[0].finish_reason, null);
  assert.equal((await send()).choices[0].finish_reason, null);
  await assert.rejects(send(), { code: 'stream-error' });
});

test('Claude and Gemini forward only public text and use native authentication', async t => {
  const mock = await server(t, (call,res) => {
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    const events = call.url.endsWith('/messages') ? [
      {type:'message_start',message:{usage:{input_tokens:3,cache_read_input_tokens:2}}},
      {type:'content_block_delta',delta:{type:'thinking_delta',thinking:'private'}},
      {type:'content_block_delta',delta:{type:'text_delta',text:'收到'}},
      {type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:2}},
      {type:'message_stop'},
    ] : [
      {event_type:'step.start',index:0,step:{type:'thought'}},
      {event_type:'step.delta',index:0,delta:{type:'text',text:'private'}},
      {event_type:'step.start',index:1,step:{type:'model_output'}},
      {event_type:'step.delta',index:1,delta:{type:'text',text:'收到'}},
      {event_type:'interaction.completed',interaction:{status:'completed',usage:{total_input_tokens:5,total_output_tokens:2}}},
    ];
    for (const event of events) res.write('data: '+JSON.stringify(event)+'\r\n\r\n');
    res.end();
  });
  for (const provider of ['messages','interactions']) {
    const deltas = [];
    const result = await streamChatRequest(mock.base+'/v1/'+provider, {provider,key:'fixture',body:body(),onDelta:d=>deltas.push(d)});
    const {url,headers,body:request} = mock.calls.at(-1);
    assert.equal(url,'/v1/'+provider);
    assert.equal(headers.authorization,undefined);
    assert.equal(headers[provider==='messages'?'x-api-key':'x-goog-api-key'],'fixture');
    assert.equal(headers[provider==='messages'?'anthropic-version':'api-revision'],provider==='messages'?'2023-06-01':'2026-05-20');
    assert.equal(request.system || request.system_instruction,'规则甲\n\n规则乙');
    assert.equal(request.stream,true);
    assert.deepEqual(deltas,['收到']);
    assert.equal(result.choices[0].finish_reason,'stop');
    assert.equal(result.usage.total_tokens,7);
  }
});

test('Responses only reports stop for completed output', () => {
  const { fromResponsesData } = require('../dist/runtime/model-transport.cjs');
  const finish = (status, reason) => fromResponsesData({ status, incomplete_details: { reason } }).choices[0].finish_reason;
  assert.equal(finish('completed'), 'stop');
  assert.equal(finish('incomplete', 'max_output_tokens'), 'length');
  assert.equal(finish('incomplete', 'content_filter'), 'content_filter');
  assert.equal(finish('incomplete', 'unknown'), null);
  assert.equal(finish(undefined), null);
});

test('direct SSE streaming works for both chat completions and responses protocols',async t=>{
  const mock=await server(t,(call,res)=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    if(call.url.endsWith('/responses')){
      res.write('event: response.output_text.delta\ndata: '+JSON.stringify({type:'response.output_text.delta',delta:'你好，'})+'\n\n');
      res.write('event: response.output_text.delta\ndata: '+JSON.stringify({type:'response.output_text.delta',delta:'世界。'})+'\n\n');
      res.write('event: response.completed\ndata: '+JSON.stringify({type:'response.completed',response:{status:'completed',output_text:'你好，世界。',usage:{input_tokens:8,output_tokens:4,total_tokens:12}}})+'\n\n');
    }else{
      res.write('data: '+JSON.stringify({choices:[{delta:{content:'第一段，'}}]})+'\n\n');
      res.write('data: '+JSON.stringify({choices:[{delta:{content:'第二段。'},finish_reason:'stop'}],usage:{prompt_tokens:6,completion_tokens:4,total_tokens:10}})+'\n\n');
      res.write('data: [DONE]\n\n');
    }
    res.end();
  });
  const chatDeltas=[],chatResult=await streamChatRequest(mock.base+'/v1',{provider:'chat',body:body(),onDelta:d=>chatDeltas.push(d)});
  assert.deepEqual(chatDeltas,['第一段，','第二段。']);
  assert.equal(chatResult.choices[0].message.content,'第一段，第二段。');
  assert.equal(chatResult.choices[0].finish_reason,'stop');
  const respDeltas=[],respResult=await streamChatRequest(mock.base+'/v1',{provider:'responses',body:body(),onDelta:d=>respDeltas.push(d)});
  assert.deepEqual(respDeltas,['你好，','世界。']);
  assert.equal(respResult.choices[0].message.content,'你好，世界。');
  assert.deepEqual(respResult.usage,{prompt_tokens:8,completion_tokens:4,total_tokens:12});
});
test('StreamDialogueFilter extracts structured JSON text and gracefully handles fenced JSON or plain text',()=>{
  const fenced=new StreamDialogueFilter();
  const out1=['```json\n','{"segments":[{"text":"你好','，世界"}]}','\n```'].map(chunk=>fenced.push(chunk)).join('');
  assert.equal(out1,'你好，世界');
  const plain=new StreamDialogueFilter();
  const out2=['直接说话，','不带JSON。'].map(chunk=>plain.push(chunk)).join('');
  assert.equal(out2,'直接说话，不带JSON。');
});
