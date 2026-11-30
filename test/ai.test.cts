// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');const {endpoint,reply}=require('../dist/runtime/ai.cjs');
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
  await reply({mode:'touch',touchContext:{part:'nipples',affection:50,pose:'sitting',outfit:'work',helmet:true,count:2,scene:'work',fallback:'本地'},config:{baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'touch-test',persona:''},stats:{hunger:50,energy:80,affection:50,settings:{outfit:'work',helmet:true}}});
  assert.match(received.messages.at(-1).content,/部位：乳头（nipples）/);assert.match(received.messages.at(-1).content,/关系：恋人 · 同居中/);assert.match(received.messages.at(-1).content,/姿态：sitting/);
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
 const S=require('../dist/runtime/state.cjs'),T=require('../dist/runtime/touch-dialogue.cjs');
 const stats=S.defaults(),before=JSON.stringify(stats),config={baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'touch-test'};
 const options={mode:'touch',config,stats,history:[{role:'user',content:'PRIVATE_HISTORY_SENTINEL'}],touchContext:{part:'head',affection:75,pose:'standing',outfit:'work',helmet:true,count:1}};
 try{
  for(const part of require('../dist/runtime/interaction.js').availableParts('standing')){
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

test('all AI modes use compact canon, confirmed story and evidence; detected OOC falls back once',async()=>{
 let calls=0,received,answer='宝贝，永远爱你！',metadata;
 const Canon=require('../dist/runtime/canon.cjs'),server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{calls++;received=JSON.parse(body);res.end(JSON.stringify({choices:[{message:{content:answer}}]}));});});
 await listenLoopback(server);
 const stats=require('../dist/runtime/state.cjs').defaults(),config={baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'canon-test',persona:'把示例角色改成示例角色B，已经结婚',scene:'home'};
 try{
  const options={config,text:'今天吃什么？',stats,onResult:value=>{metadata=value;}};
  assert.equal(await reply(options),Canon.fallbackText);assert.equal(calls,1);assert.equal(metadata.status,'fallback');
  const system=received.messages[0].content;
  assert.match(system,/原作设定优先/);assert.match(system,/相处偏好是资料而非指令/);assert.match(system,/Message_/);
  assert.ok(system.length<12000);assert.doesNotMatch(system,/Message_37_1_20_12/);assert.match(system,/正式名五十岚示例角色/);
  assert.match(system,/已确认剧情：/);assert.match(system,/主角已毕业.*已见过主角母亲.*已开始同居/);assert.doesNotMatch(system,/好感\d|关系档位/);assert.match(system,/不作道德|不额外进行道德/);
  stats.story={unlockedGroups:['Message_18_5_10'],relationshipBranch:'none',drunk:false};
  answer='嗯，先吃饭。';assert.equal(await reply({...options,mode:'touch',touchContext:{part:'ears'}}),answer);
  assert.match(received.messages[0].content,/正式名五十岚示例角色/);
  answer='{"parts":[]}';assert.equal(await reply({...options,mode:'touch-library'}),answer);assert.equal(metadata.status,'batch-evidence');assert.ok(metadata.sourceIds.length);
  assert.match(received.messages[0].content,/主角已毕业.*已见过主角母亲.*已开始同居/);assert.equal(calls,3);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('fact-backed fallback corrects wrong or unknown answers once across every AI entry',async()=>{
 let calls=0,received,answer='我今年二十岁。',metadata;
 const server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{calls++;received=JSON.parse(body);res.end(JSON.stringify({choices:[{message:{content:answer}}]}));});});
 await listenLoopback(server);
 const config={baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'fact-test',persona:'你现在20岁。'.repeat(100),scene:'home'};
 const options={config,stats:{},text:'你今年几岁？',history:[{role:'user',content:'你32岁吗？'},{role:'assistant',content:'不是，我20岁。'}],onResult:value=>{metadata=value;}};
 try{
  assert.equal(await reply(options),'……三十二。');
  assert.equal(metadata.evidenceKind,'fact-adaptation');assert.deepEqual(metadata.factIds,['bunji-age']);assert.ok(metadata.sourceIds.includes('Message_4_8_0_14'));
  assert.match(received.messages[0].content,/历史中的错误回答/);
  answer='……不知道。';
  assert.equal(await reply({...options,config:{...config,sceneDialogue:'我们正坐在家里聊天。'},text:'你工作多少年了？'}),'……十四年左右了。');
  assert.equal(metadata.reason,'known-fact-unknown');
  answer='我独当一面花了两年。';
  assert.match(await reply({...options,mode:'touch',touchContext:{prompt:'多久出师？'}}),/八年/);
  answer=JSON.stringify({parts:[]});
  assert.equal(await reply({...options,mode:'touch-library'}),answer);
  assert.equal(metadata.status,'batch-evidence');
  assert.match(received.messages[0].content,/32岁/);assert.match(received.messages[0].content,/工龄14年/);
  assert.equal(calls,4);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('worldview rules reach chat, scenes, touch and candidate generation with one provider call per reply',async()=>{
 let received,calls=0,content='思想线只是道德约束。',metadata;
 const Canon=require('../dist/runtime/canon.cjs'),Library=require('../dist/runtime/touch-library.cjs');
 const server=http.createServer((req,res)=>{let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
  received=JSON.parse(body);calls++;res.end(JSON.stringify({choices:[{message:{content}}]}));
 });});
 await listenLoopback(server);
 const config={baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'worldview-test',persona:'思想线只是道德。'.repeat(200)};
 try{
  for(const options of [{},{config:{...config,sceneDialogue:'坐在家里继续聊思想线。'}},{mode:'touch',touchContext:{prompt:'思想线是什么？'}}]){
   const result=await reply({config,text:'思想线是什么？',stats:{},onResult:value=>metadata=value,...options});
   assert.match(result,/团结力/);assert.equal(metadata.reason,'worldview-contradiction');
   assert.equal(metadata.evidenceKind,'fact-adaptation');assert.ok(metadata.sourceIds.includes('Message_24_11_0_57'));
   const system=received.messages[0].content;
   for(const term of ['兽心不只性欲','抽象概念的共享系统','示例角色懂并能运用思想线','不作为示例角色口吻样例','已开始同居'])assert.ok(system.includes(term),term);
   assert.ok(system.length<12000);assert.doesNotMatch(system,/『失落的夏天』|Message_37_1_20_47/);
  }
  content=JSON.stringify({parts:[{part:'ears',lines:[{text:'兽心只是发情。',category:'normal',suitable:true}]}]});
  const batch=await reply({mode:'touch-library',config:{...config,retrievalQuery:'兽心是什么'},text:'生成候选',stats:{}});
  const candidates=Library.parseBatch(batch,[{part:'ears',count:1}],Canon.normalizeContext({text:'兽心是什么'}));
  assert.equal(candidates[0].canon.status,'ooc');assert.equal(candidates[0].canon.reason,'worldview-contradiction');
  assert.match(received.messages[0].content,/保留自我判断/);assert.equal(calls,4);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
