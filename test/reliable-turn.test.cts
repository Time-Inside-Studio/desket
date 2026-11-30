// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const E=require('../dist/runtime/expression.js'),P=require('../dist/runtime/presentation.js'),Mood=require('../dist/runtime/mood-plan.cjs');
const {decode}=require('../dist/runtime/dialogue-result.cjs'),{Clock}=require('../dist/runtime/playback.js');
const AI=require('../dist/runtime/ai.cjs'),{Companion}=require('../dist/runtime/companion-runtime.cjs');
const line={id:'new',playbackVersion:1,source:'chat',text:'先确认安全。谢了，你做得很好。',presentation:[Mood.span(0,6,'concern'),Mood.span(6,15,'amused')]};

test('one shared rule directory supplies labels, dependencies, priorities, sources and local inference',()=>{
  for(const rule of Object.values(Mood.rules)){
    assert.equal(rule.version,E.ruleVersion);assert.ok(rule.sourceIds.length);assert.ok(rule.priority>0);assert.ok(Array.isArray(rule.dependencies));
  }
  for(const text of ['你累了先睡。','我有点累。','先看看伤口。','别再碰了。','我也喜欢你。']){
    assert.equal(P.segments(text)[0].emotion,E.infer(text));assert.equal(Mood.localPresentation(text)[0].emotion,E.infer(text));
  }
  assert.deepEqual(Mood.rules.breathless.dependencies,['actual-activity']);
  for(const rule of Object.values(Mood.rules))for(const id of rule.dependencies)assert.equal(typeof Mood.dependencyChecks[id],'function');
});
test('semantic segments preserve exact text and graphemes; invalid emotions only discard expression metadata',()=>{
  const parts=[{text:'谢了，👨‍👩‍👧‍👦',emotion:'amused'},{text:'别拉我的尾巴。',emotion:'displeased'}];
  const result=decode(JSON.stringify({segments:parts}));
  assert.equal(result.text,parts.map(s=>s.text).join(''));assert.deepEqual(P.validate(result.text,result.presentation),result.presentation);
  assert.equal(result.presentation[0].end,parts[0].text.length);
  for(const emotion of ['unknown','sleep','toString']){
    const decoded=decode(JSON.stringify({segments:[{text:'我听着。',emotion}]}));assert.equal(decoded.text,'我听着。');assert.equal(decoded.presentation,null);
  }
  const split=decode(JSON.stringify({segments:[{text:'e',emotion:'amused'},{text:'\u0301。',emotion:'neutral'}]}));assert.equal(split.presentation,null);
  const long=decode(JSON.stringify({segments:[{text:'🐾'.repeat(1500),emotion:'amused'}]}));assert.equal(long.text.length,2000);assert.ok(E.boundaries(long.text).has(long.presentation[0].end));
});
test('malformed structured envelopes never become dialogue; legacy text stays supported',()=>{
  for(const content of ['{"segments":[','```json\n{"segments":','{"segments":[]}','[]','结果：{"segments":[{"text":"hi"}]}'])assert.throws(()=>decode(content));
  assert.equal(decode('坐。有什么事慢慢说。').diagnostic.reason,'legacy-text');
  assert.equal(decode('```json\n{"segments":[{"text":"谢了。","emotion":"amused"}]}\n```').text,'谢了。');
});
test('explicit current context overrides expressions and text without an extra model call',()=>{
  const apply=(text,emotion,options)=>Mood.complete(text,null,null,options,decode(JSON.stringify({segments:[{text,emotion}]})));
  const harm=apply('先让我看看。','comic',{text:'我被别人揍了'});assert.equal(harm.presentation[0].emotion,'concern');assert.equal(harm.text,'先让我看看。');assert.equal(harm.diagnostic.fallbackLevel,'expression');
  for(const text of ['游戏里我被揍了','假如我被揍了','没人打我','朋友被揍了'])assert.equal(apply('这可难办。','wry',{text}).presentation[0].emotion,'wry');
  const refused=apply('继续吧，我喜欢。','amused',{text:'（用力扯示例角色的尾巴）'});assert.match(refused.text,/别再/);assert.equal(refused.presentation[0].emotion,'displeased');assert.equal(refused.diagnostic.fallbackLevel,'text');
  assert.equal(apply('你困了就先睡。','tired',{text:'我好困',stats:{energy:80}}).presentation[0].emotion,'concern');
  assert.equal(apply('我也困了。','tired',{text:'我好困',stats:{energy:80}}).presentation[0].emotion,'neutral');
  assert.equal(apply('我有点累。','tired',{text:'休息一下',stats:{energy:10}}).presentation[0].emotion,'tired');
  assert.equal(apply('我听着。','breathless',{text:'聊聊运动'}).presentation[0].emotion,'neutral');
  assert.equal(apply('我听着。','relieved',{text:'你好'}).presentation[0].emotion,'neutral');
  const friendly=apply('我也喜欢你。','amused',{text:'我喜欢你'});assert.equal(friendly.diagnostic.fallbackLevel,'none');
});
test('generated text replaces positional averaging even when the plan has three stages',()=>{
  const text='我也喜欢你。',plan={expressions:['surprised','shy','amused'],intent:'respond',interest:'user',engagement:'normal'};
  assert.deepEqual(Mood.presentation(text,plan).map(s=>s.emotion),['amused']);
  const result=Mood.complete(text,plan,null,{},decode(JSON.stringify({segments:[{text,emotion:'amused'}]})));
  assert.equal(result.presentation.length,1);assert.equal(result.presentation[0].end,text.length);
});
test('delayed text surface cannot start a face, and real progress is the only expression clock',()=>{
  const p=new E.Player(),clock=new Clock(line);p.prepare(line);
  assert.equal(p.sample(100000).active,false);assert.equal(p.sample(100000).emotion,'neutral');
  p.progress(clock.packet('prepare'));assert.equal(p.sample(200000).active,false);
  clock.advance(60);p.progress(clock.packet('play'));assert.equal(p.sample(300000).emotion,'concern');
  const current=p.sample(300000);assert.deepEqual(p.sample(900000),current);
  clock.finish();p.progress(clock.packet('complete'));assert.equal(p.sample(300001).emotion,'amused');assert.equal(p.sample(300001).speaking,false);
  for(let t=0;t<5000;t+=100){clock.advance(100);p.progress(clock.packet(clock.ended?'end':'play'));}
  assert.equal(p.sample(400000).active,false);
});
test('pause/resume, duplicates, stale IDs, sequence order, versions and closure cannot reset a face',()=>{
  const p=new E.Player(),clock=new Clock(line);p.prepare(line);clock.advance(90);const packet=clock.packet('play');assert.equal(p.progress(packet),true);
  assert.equal(p.progress(packet),false);assert.equal(p.progress({...packet,seq:2,id:'old'}),false);assert.equal(p.progress({...packet,seq:2,version:2}),false);
  clock.paused=true;p.progress(clock.packet('pause'));const at=p.sample(1000);clock.advance(100);assert.equal(clock.elapsed,90);assert.equal(at.speaking,false);
  assert.deepEqual(p.sample(100000),at);clock.paused=false;p.progress(clock.packet('resume'));assert.equal(p.external.offset,3);
  assert.equal(p.progress({...clock.packet('play'),offset:0}),false);
  p.progress(clock.packet('close'));assert.equal(p.sample(100001).active,false);assert.equal(p.prepare(line),false);assert.equal(p.progress(clock.packet('resume')),false);
  p.prepare({...line,id:'newer'});assert.equal(p.progress(clock.packet('play')),false);
});
test('no artificial blink at 500ms, sleep overrides playback and idle selectors return after reading',()=>{
  const p=new E.Player(),clock=new Clock(line);p.prepare(line);
  for(let t=0;t<600;t+=30){clock.advance(30);p.progress(clock.packet('play'));}
  assert.notEqual(p.sample(500).eyes,'eyes-blink');assert.equal(p.sample(500,true).emotion,'sleep');
  assert.notEqual(E.selected(p.sample(600),{expression:'lookingRight'}).emotion,'lookingRight');
  p.progress(clock.packet('end'));assert.equal(E.selected(p.sample(601),{expression:'lookingRight'}).emotion,'lookingRight');
});
test('system annotations have no expression offsets or speaking frames',()=>{
  const message={...line,text:line.text+'\n[图片处理提示]',spokenText:line.text};const clock=new Clock(message),p=new E.Player();p.prepare(message);
  for(let t=0;t<2000;t+=30){clock.advance(30);p.progress(clock.packet('play'));}
  assert.equal(clock.offset,line.text.length);assert.equal(p.fullText,line.text);assert.equal(p.sample(1000).speaking,false);
  const avatar=new P.Player();avatar.start(message,0);assert.equal(avatar.line.text,line.text);assert.deepEqual(avatar.items,line.presentation);
});
test('structured generation performs exactly two requests, preserves output allocation and checks decoded canon',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-reliable-')),requests=[];
  const plan={expressions:['surprised','amused'],intent:'respond',interest:'user',engagement:'normal'};
  let reply={segments:[{text:'谢了。',emotion:'amused'},{text:'小心脚下。',emotion:'concern'}]};
  const server=http.createServer(async(req,res)=>{let bytes='';for await(const part of req)bytes+=part;const body=JSON.parse(bytes);requests.push(body);res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(body.model==='planner'?plan:reply)}}]}));});
  await listenLoopback(server);
  const config={baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'dialogue'},c=new Companion({root,safe:{isEncryptionAvailable:()=>false},onPresentation:()=>assert.fail('late expression patch')});
  c.change(d=>{d.routes.presentation={...config,model:'planner',provider:'chat',enabled:true};});
  t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  const turn=()=>c.generateTurn({text:'今天好吗',stats:{energy:80}},args=>AI.replyTurn({...args,config,key:'',text:'今天好吗'}));
  const result=await turn();assert.equal(requests.length,2);assert.equal(requests[1].max_tokens,AI.outputBudget({config,text:'今天好吗'}).tokens);assert.equal(result.text,'谢了。小心脚下。');assert.deepEqual(result.presentation.map(s=>s.emotion),['amused','concern']);assert.equal(c.lastMood,undefined);
  reply={segments:[{text:'我听着。',emotion:'invalid'}]};const fallback=await turn();assert.equal(requests.length,4);assert.equal(fallback.text,'我听着。');assert.equal(fallback.presentation[0].emotion,'surprised');assert.equal(fallback.diagnostic.associationSources[0].basis,'validated-plan');assert.equal(fallback.diagnostic.fallbackLevel,'expression');
  reply={segments:[{text:'我是示例角色B。',emotion:'angry'}]};const canon=await turn();assert.equal(requests.length,6);assert.notEqual(canon.text,'我是示例角色B。');assert.ok(canon.presentation.every(s=>s.emotion!=='angry'));
});

test('repeated scene sentences retain their own source offsets across whitespace and emoji',()=>{
  const {Sequence}=require('../dist/runtime/scene-bubble.js'),sequence=new Sequence();
  const text='好。      好。\n好。🐾好。';sequence.replace(text);let cursor=0;
  while(!sequence.done){assert.equal(sequence.offset,text.indexOf(sequence.text,cursor));cursor=sequence.offset+sequence.text.length;sequence.next();}
});
