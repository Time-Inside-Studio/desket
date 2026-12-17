// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');const {endpoint}=require('../dist/runtime/ai.cjs');
const {createFixtureAI,createFixtureState,interaction,touchDialogue}=require('./fixtures/companion.cts'),{reply}=createFixtureAI();

test('dynamic output budgets use local complexity, follow-ups and model reserves within the saved ceiling',()=>{
  const {outputBudget,outputLimit}=require('../dist/runtime/ai.cjs');
  assert.equal(outputBudget({text:'你好'}).tokens,512);
  assert.equal(outputBudget({text:'为什么会这样？'}).tokens,1024);
  assert.equal(outputBudget({text:'请逐步分析这件事'}).tokens,20000);
  assert.equal(outputBudget({text:'继续',history:[{role:'user',content:'请逐步分析这件事'},{role:'assistant',content:'第一步'}]}).tokens,20000);
  assert.equal(outputBudget({text:'你好',config:{model:'deepseek-v4-pro'}}).tokens,20000);
  assert.equal(outputBudget({text:'你好',config:{model:'deepseek-v4-pro',maxOutputTokens:1024}}).tokens,1024);
  assert.equal(outputBudget({text:'请逐步分析',config:{maxOutputTokens:512},maxTokens:2048}).tokens,512);
  assert.equal(outputBudget({maxTokens:400,config:{model:'deepseek-v4-pro'}}).tokens,400);
  const proactive={config:{allowSkip:true},text:'这是固定的主动关心任务。请详细参考最近六轮，但只发一句简短关心。'};
  assert.equal(outputBudget(proactive).tokens,512);
  assert.equal(outputBudget({...proactive,history:[{role:'user',content:'为什么会这样？'}]}).tokens,1024);
  assert.equal(outputBudget({...proactive,history:[{role:'user',content:'请逐步推导'}]}).tokens,20000);
  assert.equal(outputBudget({...proactive,config:{allowSkip:true,model:'deepseek-v4-pro',maxOutputTokens:1024}}).tokens,1024);
  assert.equal(outputBudget({mode:'touch'}).tokens,160);
  assert.equal(outputBudget({mode:'touch-library',maxTokens:2048,config:{maxOutputTokens:512}}).tokens,2048);
  assert.equal(outputLimit(),20000);for(const value of [1,64,128,400,1536,20000,32769,65536,100000,Number.MAX_SAFE_INTEGER])assert.equal(outputLimit(value),value);
  for(const value of [0,-1,Number.MAX_SAFE_INTEGER+1,1.5,Infinity,NaN,'1024',null])assert.throws(()=>outputLimit(value));
  assert.equal(outputBudget({text:'你好',config:{model:'deepseek-flash',maxOutputTokens:4096}}).tokens,4096);
  assert.equal(outputBudget({text:'请逐步推导',config:{maxOutputTokens:8192}}).tokens,8192);
  assert.equal(outputBudget({text:'你好',config:{maxOutputTokens:1536}}).tokens,512);
});
test('dynamic chat sends one request, honors the ceiling and distinguishes an exhausted empty response',async t=>{
  let received,calls=0,empty=false,skip=false;
  const server=http.createServer(async(req,res)=>{let raw='';for await(const bytes of req)raw+=bytes;received=JSON.parse(raw);calls++;res.end(JSON.stringify({choices:[{finish_reason:empty?'length':'stop',message:{content:empty?'':skip?'[SKIP]':'嗯，我在。'}}]}));});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  const config={baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-test',maxOutputTokens:1024};
  await reply({config,text:'你好'});assert.equal(received.max_tokens,512);assert.equal(calls,1);
  await reply({config,text:'请逐步推导'});assert.equal(received.max_tokens,1024);assert.equal(calls,2);
  skip=true;assert.equal(await reply({config:{...config,allowSkip:true,model:'deepseek-v4-pro'},text:'只生成一句主动关心'}),'');assert.equal(received.max_tokens,1024);assert.equal(calls,3);
  empty=true;await assert.rejects(reply({config,text:'你好'}),/512 token.*未自动重试/);assert.equal(calls,4);
  empty=false;skip=false;
  for(const limit of [20000,100000]){
    const before=calls;await reply({config:{...config,model:'deepseek-flash',maxOutputTokens:limit},text:'你好'});
    assert.equal(received.max_tokens,limit);assert.equal(calls,before+1);
  }
});
test('visual chat sends current data images only, leaves text history intact and warns about missing attachments',async t=>{
  let received;const server=http.createServer(async(req,res)=>{let text='';for await(const bytes of req)text+=bytes;received=JSON.parse(text);res.end(JSON.stringify({choices:[{message:{content:'嗯，我在。'}}]}));});await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  const history=[{role:'user',content:'旧消息'}],options={config:{baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'m',vision:'supported'},text:'[图片1][图片2]',images:[{label:'图片1',url:'data:image/jpeg;base64,/9j/2Q=='}],attachmentNotice:'图片2：GIF 动图暂不识别',history};
  await reply(options);assert.equal(received.messages.at(-1).content[2].image_url.url,options.images[0].url);assert.match(received.messages[0].content,/不得猜测/);assert.match(received.messages[0].content,/GIF/);assert.deepEqual(history,[{role:'user',content:'旧消息'}]);
  await assert.rejects(reply({...options,config:{...options.config,vision:'unsupported'}}),/图片理解未启用/);
  await assert.rejects(reply({...options,images:[{url:'https://gchat.qpic.cn/private'}]}),/图片输入无效/);
});
test('provider URL validation and completion suffix',()=>{
 assert.equal(endpoint('https://example.test/v1/'),'https://example.test/v1/chat/completions');assert.equal(endpoint('http://localhost:1234/v1/chat/completions'),'http://localhost:1234/v1/chat/completions');
 for(const url of ['http://example.test/v1','file:///secret','https://user:pass@example.test','https://example.test/?key=secret'])assert.throws(()=>endpoint(url));
});
test('chat uses bounded history, reports auth/invalid/timeout failures, supports cancellation',async()=>{
 let mode='ok',received;const server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{
  received=JSON.parse(body);
  if(mode==='auth'){res.writeHead(401);res.end('private diagnostics');}
  else if(mode==='invalid')res.end('bad json');
  else if(mode==='slow')setTimeout(()=>res.end('{}'),180);
  else res.end(JSON.stringify({choices:[{message:{content:'嗯，我在。'}}]}));
 });});await listenLoopback(server);
 const config={baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'local-test',persona:'角色设定',notes:'喜欢热茶',scene:'festival',sceneDialogue:'刚吃过。你也吃好了？'};
 const options={config,key:'fake-test-key',history:Array.from({length:20},()=>({role:'user',content:'old'})),text:'你好',stats:{hunger:50,energy:80,affection:12}};
 try{
  assert.equal(await reply(options),'嗯，我在。');assert.equal(received.messages.length,14);assert.equal(received.messages.at(-1).content,'你好');assert.ok(received.messages[0].content.includes('喜欢热茶'));
  assert.match(received.messages[0].content,/当前场景：festival/);assert.match(received.messages[0].content,/刚吃过。你也吃好了？/);assert.match(received.messages[0].content,/不要每次重新开场/);
  mode='auth';await assert.rejects(reply(options),/未授权/);mode='invalid';await assert.rejects(reply(options),/JSON/);
  mode='slow';await assert.rejects(reply({...options,timeoutMs:20}),/超时/);
  const controller=new AbortController();controller.abort();await assert.rejects(reply({...options,signal:controller.signal}),/取消/);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('touch mode sends only bounded touch context and uses a shorter completion budget',async()=>{
 let received;
 const server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{received=JSON.parse(body);res.end(JSON.stringify({choices:[{message:{content:'触摸回应原文'}}]}));});});
 await listenLoopback(server);
 try{
  const content=await reply({mode:'touch',touchContext:{prompt:'部位：耳朵；关系档位：已经熟悉'},config:{baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'touch-test',persona:'角色设定'},history:Array.from({length:20},()=>({role:'user',content:'不应发送'})),text:'备用文本',stats:{hunger:50,energy:80,affection:25,settings:{outfit:'work',helmet:true}}});
  assert.equal(content,'触摸回应原文');assert.equal(received.max_tokens,160);assert.equal(received.messages.length,2);assert.match(received.messages.at(-1).content,/部位：耳朵/);assert.doesNotMatch(JSON.stringify(received),/不应发送/);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('touch mode can build a prompt from structured context',async()=>{
 let received;
 const server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{received=JSON.parse(body);res.end(JSON.stringify({choices:[{message:{content:'收到'}}]}));});});
 await listenLoopback(server);
 try{
  await reply({mode:'touch',touchContext:{part:'crown',affection:50,pose:'standing',outfit:'base',helmet:false,count:2,scene:'home',fallback:'本地'},config:{baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'touch-test',persona:''},stats:{hunger:50,energy:80,affection:50,settings:{outfit:'base',helmet:false}}});

  assert.match(received.messages.at(-1).content,/部位：头顶（crown）/);assert.match(received.messages.at(-1).content,/关系：桌面伙伴/);assert.match(received.messages.at(-1).content,/姿态：standing/);

 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('touch transport preserves original text, bounds size and maps provider failures',async()=>{
 let mode='ok',received;
 const raw='原样保留 <script>标签</script> 与敏感词，不进行语义过滤。';
 const server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{
  received=JSON.parse(body);
  if([401,403,429].includes(mode)){res.writeHead(mode);res.end('private diagnostics');return;}
  if(mode==='invalid'){res.end('not json');return;}
  if(mode==='null'){res.end('null');return;}
  if(mode==='slow'){res.writeHead(200,{'Content-Type':'application/json'});res.flushHeaders();return;}
  const content=mode==='empty'?' \n ':mode==='type'?{}:mode==='huge'?'大'.repeat(100000):mode==='long'?'长'.repeat(2001):raw;
  res.end(JSON.stringify({choices:[{message:{content}}]}));
 });});
 await listenLoopback(server);
 const S=createFixtureState(),T=touchDialogue;

 const stats=S.defaults(),before=JSON.stringify(stats),config={baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'touch-test'};
 const options={mode:'touch',config,stats,history:[{role:'user',content:'PRIVATE_HISTORY_SENTINEL'}],touchContext:{part:'crown',affection:75,pose:'standing',outfit:'base',helmet:false,count:1}};

 try{
  for(const part of interaction.availableParts('standing')){

   assert.equal(await reply({...options,touchContext:{...options.touchContext,part},maxTokens:200}),raw);
   assert.ok(received.messages.at(-1).content.includes(`部位：${T.labels[part]}（${part}）`));
   assert.equal(received.messages.length,2);assert.equal(received.max_tokens,200);assert.doesNotMatch(JSON.stringify(received),/PRIVATE_HISTORY_SENTINEL/);
  }
  assert.equal(JSON.stringify(stats),before);
  for(const [failure,message] of [[401,/未授权/],[403,/未授权/],[429,/频繁/],['invalid',/JSON/],['null',/文字回复/],['empty',/文字回复/],['type',/文字回复/],['huge',/过大/]]){
   mode=failure;await assert.rejects(reply(options),message);
  }
  mode='long';const longReply=await reply(options);assert.equal(longReply.split('\n\n')[0].length,2000);assert.match(longReply,/长度提示/);
  mode='slow';await assert.rejects(reply({...options,timeoutMs:40}),/超时/);
  const controller=new AbortController();controller.abort();await assert.rejects(reply({...options,signal:controller.signal}),/取消/);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('library mode transports full JSON batches without chat history and bounds batch envelopes',async()=>{
 let received,content=JSON.stringify({parts:[{part:'ears',lines:Array.from({length:6},(_,i)=>({text:String(i)+'原'.repeat(400),category:'normal',suitable:true}))}]});
 const server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{received=JSON.parse(body);res.end(JSON.stringify({choices:[{message:{content}}]}));});});
 await listenLoopback(server);
 const options={mode:'touch-library',config:{baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'batch'},text:'生成清单',history:[{role:'user',content:'PRIVATE_HISTORY'}],stats:{affection:50},maxTokens:2048};
 try{
  assert.equal(await reply(options),content);assert.ok(content.length>2000);assert.equal(received.max_tokens,2048);assert.equal(received.messages.length,2);assert.match(received.messages[0].content,/后台台词库生成/);assert.doesNotMatch(JSON.stringify(received),/PRIVATE_HISTORY/);
  content='大'.repeat(16001);await assert.rejects(reply(options),/批次过大/);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});


