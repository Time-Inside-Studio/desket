const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const Log=require('../dist/runtime/model-log.cjs'),Models=require('../dist/runtime/model-routes.cjs');
const {Companion,createFixtureAI}=require('./fixtures/companion.cts'),AI={...require('../dist/runtime/ai.cjs'),...createFixtureAI()};
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-logs-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return {root,file:path.join(root,'model-logs.json')};}
test('disposed model log cancels deferred flush and ignores old traces without affecting a new store',t=>{
  const a=fixture(t),b=fixture(t),old=Log.init(a.file),trace=old.start('dialogue');trace.note({stage:'waiting'});
  old.dispose();assert.equal(old.flushTimer,null);const bytes=fs.readFileSync(a.file),next=Log.init(b.file);
  trace.end('success');old.start('late').end('error');old.flush();Log.note('new',{stage:'ready'});
  assert.deepEqual(fs.readFileSync(a.file),bytes);assert.equal(next.rows.length,1);assert.equal(next.rows[0].role,'new');next.dispose();
});
test('log levels persist; basic excludes bodies; off does not record; clear blocks late completions',t=>{
  const {file}=fixture(t),s=new Log.Store(file);assert.equal(s.level,'basic');
  const a=s.start('dialogue',{model:'fixture'},['private-test-key']);a.request({text:'private text'});a.response({content:'private response'});a.note({httpStatus:200});a.end('success','private result');
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/private text|private response|private result/);
  s.setLevel('detailed');const b=s.start('dialogue');b.request({text:'visible test'});b.end('success');assert.equal(new Log.Store(file).level,'detailed');
  assert.match(s.export([s.rows.at(-1).id]),/visible test/);
  s.setLevel('off');s.start('memory').end('success');assert.equal(s.rows.length,2);
  s.setLevel('detailed');const late=s.start('presentation');s.clear();late.response({text:'late'});late.end('error','late');assert.equal(s.rows.length,0);
  assert.throws(()=>s.setLevel('invalid'),/等级/);assert.throws(()=>s.export(['not-found']),/没有/);
});
test('sanitizer removes active secrets, auth fields, hidden reasoning and attachments with bounded output',()=>{
  const result=JSON.stringify(Log.clean({apiKey:'key',headers:{Authorization:'secret'},reasoning_content:'PRIVATE_REASONING',content:'<think>PRIVATE_THINK</think>回答 active-key Bearer abcdef sk-test12345678 https://example.test?token=abc',request:[{type:'image_url',image_url:{url:'data:image/jpeg;base64,abc'}}],large:'x'.repeat(100000)},['active-key']));
  assert.doesNotMatch(result,/PRIVATE_REASONING|PRIVATE_THINK|active-key|abcdef|sk-test|token=abc|base64/);assert.match(result,/回答/);assert.ok(result.length<26000);
  assert.doesNotMatch(JSON.stringify(Log.clean('<think>unfinished private')),/unfinished private/);
  assert.doesNotMatch(JSON.stringify(Log.clean('<think PRIVATE_BROKEN_TAG')),/PRIVATE_BROKEN_TAG/);
  const split=Log.clean(Log.visible({choices:[{message:{content:[{type:'text',text:'<thi'},{type:'output_text',text:'nk>PRIVATE_SPLIT'},{type:'text',text:'</think>可见正文'}]}}]}));
  assert.doesNotMatch(JSON.stringify(split),/PRIVATE_SPLIT/);assert.match(JSON.stringify(split),/可见正文/);
  assert.doesNotMatch(JSON.stringify(Log.visible({choices:[{message:{content:[{type:'reasoning',text:'HIDDEN_PART'},{type:'text',text:'visible'}]}}]})),/HIDDEN_PART/);
  assert.deepEqual(Log.visible({choices:{not:'an array'}}).choices,[]);
});
test('retention bounds count, age and bytes; corrupted/oversize files recover; in-flight records become interrupted',t=>{
  const {file}=fixture(t),s=new Log.Store(file);s.setLevel('detailed');
  s.rows=[{id:'expired',time:Date.now()-8*86400000}];
  for(let i=0;i<130;i++){const a=s.start('dialogue');a.request({body:'x'.repeat(6000)});a.end('success');}
  assert.ok(s.rows.length<=120);assert.ok(!s.rows.some(r=>r.id==='expired'));assert.ok(fs.statSync(file).size<=2*1024*1024);
  const a=s.start('dialogue');assert.equal(new Log.Store(file).rows.at(-1).status,'interrupted');s.setLevel('off');a.end('success');assert.equal(s.rows.at(-1).status,'interrupted');
  fs.writeFileSync(file,'bad JSON');assert.deepEqual(new Log.Store(file).rows,[]);
  fs.writeFileSync(file,' '.repeat(2*1024*1024+1));assert.deepEqual(new Log.Store(file).rows,[]);
});
test('logging IO failures never break generation',async t=>{
  const {file}=fixture(t);fs.mkdirSync(file);const s=Log.init(path.join(file,'nested','file'));
  fs.writeFileSync(path.join(file,'nested'),'blocked');
  assert.equal(await Log.track('dialogue',{},[],async trace=>{trace.request({text:'test'});return 'ok';}),'ok');
  assert.match(s.error,/写入失败/);
});
test('local two-model flow is correlated, captures parser correction and never leaks credentials or reasoning',async t=>{
  const {root,file}=fixture(t),s=Log.init(file);s.setLevel('detailed');let calls=0,mode='invalid';
  const server=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;calls++;const body=JSON.parse(raw);if(mode==='http-error'){res.writeHead(401).end('NEVER_STORE_ERROR_BODY');return;}
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{reasoning_content:'HIDDEN_SENTINEL',content:body.model==='planner'?(mode==='invalid'?'not-json':JSON.stringify({expressions:['amused'],intent:'respond',interest:'user',engagement:'normal'})):'哪儿痛？让我看看。'}}],usage:{total_tokens:42}}));
  });await listenLoopback(server);
  const baseUrl=`http://127.0.0.1:${server.address().port}/v1`,c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});
  t.after(()=>{c.stop();server.closeAllConnections();server.close();});
  c.change(d=>d.routes.presentation={enabled:true,provider:'chat',baseUrl,model:'planner'});c.secrets.set('presentation','private-credential');
  const run=()=>c.generateTurn({text:'我被别人揍了'},({turnPlan,signal})=>AI.reply({config:{baseUrl,model:'dialogue'},key:'private-credential',text:'我被别人揍了',turnPlan,signal}));
  const first=await run();assert.equal(calls,2);assert.equal(first.plan.expressions[0],'concern');
  const rows=s.view().rows;assert.equal(new Set(rows.map(r=>r.turn)).size,1);assert.ok(rows.every(r=>r.turn));assert.equal(rows.find(r=>r.role==='mood-validation').diagnostic.response.error,'invalid-json');assert.equal(rows.find(r=>r.role==='dialogue').diagnostic.httpStatus,200);
  let exported=s.export(rows.map(r=>r.id));assert.match(exported,/我被别人揍了/);assert.doesNotMatch(exported,/private-credential|HIDDEN_SENTINEL/);
  mode='valid';await run();assert.equal(calls,4);assert.equal(s.view().rows.find(r=>r.role==='mood-validation').diagnostic.finalPlan.expressions[0],'concern');
  mode='http-error';await assert.rejects(Models.request(AI.endpoint(baseUrl),{key:'private-credential',body:{model:'fixture'}}),/未授权/);const failure=s.view().rows[0];assert.equal(failure.status,'error');assert.equal(failure.diagnostic.httpStatus,401);assert.doesNotMatch(s.export([failure.id]),/NEVER_STORE_ERROR_BODY/);
  const controller=new AbortController();controller.abort();await assert.rejects(Models.request(AI.endpoint(baseUrl),{key:'private-credential',signal:controller.signal,body:{model:'fixture'}}));assert.equal(s.view().rows[0].status,'cancelled');
});

test('MEM-06: redacted memory requests with context send marker to mock server but leak zero marker into basic, detailed, failure diagnostics or persisted log',async t=>{
  const {root,file}=fixture(t),s=Log.init(file);
  const marker='CTX_SECRET_MARKER_9F3A';
  let seenBody=null,mode='valid';
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    seenBody=JSON.parse(raw);
    if(mode==='http-error'){res.writeHead(500).end(marker);return;}
    if(mode==='invalid-json'){res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'not-json '+marker}}],usage:{total_tokens:19}}));return;}
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
      choices:[{finish_reason:'stop',message:{content:JSON.stringify({memories:[{sourceId:'u1',text:'约定去看海',kind:'relationship',quote:'好啊，我答应你',contextRefs:[{id:'a1',quote:marker}]}]})}}],
      usage:{prompt_tokens:11,completion_tokens:8,total_tokens:19},
    }));
  });
  await listenLoopback(server);
  t.after(()=>{server.closeAllConnections();server.close();});
  const baseUrl=`http://127.0.0.1:${server.address().port}/v1`;
  const config={provider:'chat',enabled:true,baseUrl,model:'mem-redact',prompt:''};
  const rows=[{id:'u1',text:'好啊，我答应你',time:1000}];
  const contextItems=[{id:'a1',role:'assistant',order:1,forMessageIds:['u1'],text:marker+' 下周六看海',time:900}];
  const contextMap={a1:{id:'a1',text:marker+' 下周六看海',time:900,forMessageIds:['u1']}};

  for(const level of ['basic','detailed']){
    s.setLevel(level);
    mode='valid';
    const outcome=await Models.extractOutcome(config,'secret-key',rows,undefined,Log,{contextItems,contextMap,redactLog:true});
    assert.equal(outcome.kind,'complete');
    assert.match(seenBody.messages[1].content,new RegExp(marker));
    const latest=s.view().rows[0];
    assert.equal(latest.diagnostic.usage.total_tokens,19);
    assert.equal(Number.isFinite(latest.durationMs),true);
    assert.equal(JSON.stringify(s.view().rows).includes(marker),false);
    assert.equal(fs.readFileSync(file,'utf8').includes(marker),false);

    mode='invalid-json';
    await assert.rejects(Models.extractOutcome(config,'secret-key',rows,undefined,Log,{contextItems,contextMap,redactLog:true}));
    assert.equal(JSON.stringify(s.view().rows).includes(marker),false);
    assert.equal(fs.readFileSync(file,'utf8').includes(marker),false);

    mode='http-error';
    await assert.rejects(Models.extractOutcome(config,'secret-key',rows,undefined,Log,{contextItems,contextMap,redactLog:true}));
    assert.equal(s.view().rows[0].diagnostic.httpStatus,500);
    assert.equal(JSON.stringify(s.view().rows).includes(marker),false);
    assert.equal(fs.readFileSync(file,'utf8').includes(marker),false);
  }
  s.dispose();
});
