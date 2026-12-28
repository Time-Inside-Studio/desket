const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const E=require('../dist/runtime/expression.js'),{Companion,createFixtureAI,pack,canon}=require('./fixtures/companion.cts');
const behavior=structuredClone(pack.read('behavior')),humorPolicy='区分 amused、wry、comic、comicCry；申请补充可表达玩笑，反问应结合完整语境。';behavior.mood={planningPolicy:humorPolicy,humorPolicy};
const Mood=require('../dist/runtime/mood-plan-factory.cjs').createMood({pack:{read:name=>name==='behavior'?behavior:pack.read(name)},canon});
const Models=require('../dist/runtime/model-routes.cjs').createMoodRoutes({mood:Mood}),AI=createFixtureAI(Mood),{decode:decodeResult}=require('../dist/runtime/dialogue-result.cjs');
const decode=content=>decodeResult(content,{mood:Mood});
const plan=emotion=>({expressions:[emotion],intent:'tease',interest:'user',engagement:'normal',happiness:0,desktopAction:'none'});
const input='今天的示例角色含量不足，申请补充！';
const reply='我还能跑哪儿去，不就在你面前。\n\n想补充就过来，别光嘴上说含量不足。';

test('rhetorical reassurance and declarative words no longer invent confusion',()=>{
  for(const text of ['我还能跑哪儿去。','我还能跑到哪里去？','有什么好谢的。','这有什么好笑的？','没有什么好怕的。','我什么都知道。','你在哪儿都行。','无论哪里都一样。','头发有点乱。','我想吃什么就吃什么。'])assert.notEqual(E.infer(text),'puzzled',text);
  for(const text of ['怎么了？','你刚才说什么？','你想吃什么？','这是什么意思？','你把东西放哪儿了？','你在哪儿？','手往哪儿放呢。','头发怎么了？','我没听懂。'])assert.equal(E.infer(text),'puzzled',text);
});
test('the reported reply retains the selected delivery instead of inserting a puzzled stage',()=>{
  for(const emotion of ['amused','wry','comic','comicCry']){
    const result=Mood.complete(reply,plan(emotion),{reason:'model',fallback:false},{text:input});
    assert.equal(result.text,reply);assert.ok(result.presentation.every(s=>s.emotion===emotion));assert.ok(!result.diagnostic.discardedPlan.length);
  }
});
test('generic positive words preserve comic delivery, while clarification and boundaries still matter',()=>{
  for(const emotion of ['comic','comicCry']){
    for(const text of ['不错，补货申请通过。','谢了，连我的那份都拿走了啊。'])assert.ok(Mood.presentation(text,plan(emotion),{text:input}).every(s=>s.emotion===emotion));
    assert.equal(Mood.presentation('你刚才说什么？',plan(emotion),{text:input})[0].emotion,'puzzled');
    assert.equal(Mood.presentation('手拿开，别再碰了。',plan(emotion),{text:'（用力扯你的尾巴）'})[0].emotion,'displeased');
    assert.equal(Mood.presentation('先看看伤口。',plan(emotion),{text:'我受伤了'})[0].emotion,'concern');
  }
});
test('humor is neither keyword-triggered nor forced over ordinary company and structured delivery',()=>{
  assert.ok(Mood.presentation(reply,plan('amused'),{text:input}).every(s=>s.emotion==='amused'));
  assert.ok(Mood.presentation('我在这儿，陪你坐一会儿。',plan('amused'),{text:'陪我一会儿好吗'}).every(s=>s.emotion==='amused'));
  assert.notEqual(E.infer('示例角色含量不足，申请补充！'),'comic');
  const structured=decode(JSON.stringify({segments:[{text:'我还能跑哪儿去。',emotion:'comic'},{text:'先认真说说你的事。',emotion:'concern'}]}));
  const result=Mood.complete(structured.text,plan('comic'),{reason:'model'},{text:input},structured);
  assert.deepEqual(result.presentation.map(s=>s.emotion),['comic','concern']);
});
test('comic reactions never override injury or ongoing serious refusal',()=>{
  for(const emotion of ['comic','comicCry']){
    const harm=Mood.reconcile(plan(emotion),{text:'我刚才被别人揍了'});assert.deepEqual(harm.plan.expressions,['concern']);
    const body=Mood.complete('先让我看看。',plan(emotion),{reason:'model'},{text:'我受伤了'},decode(JSON.stringify({segments:[{text:'先让我看看。',emotion}]})));
    assert.equal(body.presentation[0].emotion,'concern');
    const boundary=Mood.reconcile(plan(emotion),{text:'（又用力扯你的尾巴）',history:[{role:'assistant',content:'停手，别再扯了。'}]});assert.equal(boundary.plan.intent,'decline');assert.ok(!boundary.plan.expressions.includes(emotion));
  }
});
test('Chat and Jev receive the same distinction and dialogue receives the selected comic direction',()=>{
  for(const provider of ['chat','jev']){
    const body=Models.moodBody({provider,model:'mock'},Mood.context({text:input}));
    const rules=provider==='jev'?body.state.rules:body.messages[0].content;
    for(const keyword of ['amused','wry','comic','comicCry','申请补充','反问'])assert.ok(rules.includes(keyword),provider+': '+keyword);
  }
  for(const emotion of ['comic','comicCry'])assert.ok(Mood.instruction(plan(emotion)).includes(Mood.rules[emotion].name));
});
test('the shared planner and dialogue pipeline delivers comic eyes with two local requests',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-humor-')),calls=[];
  const server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);calls.push(body);
    const result=body.model==='planner'?plan('comic'):reply;
    const usage = body.model === 'planner' ? { total_tokens: 5 } : { input_tokens: 124, output_tokens: 32 };
    res.end(JSON.stringify({usage,choices:[{message:{content:typeof result==='string'?result:JSON.stringify(result)},finish_reason:'stop'}]}));
  });
  await listenLoopback(server);
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false},mood:Mood});
  t.after(()=>{c.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  const baseUrl=`http://127.0.0.1:${server.address().port}/v1`;
  await c.command('route:save',{role:'presentation',enabled:true,provider:'chat',model:'planner',baseUrl});
  const result=await c.generateTurn({text:input},({turnPlan,signal})=>AI.replyTurn({config:{provider:'chat',model:'dialogue',baseUrl},key:'',history:[],text:input,turnPlan,signal}));
  assert.equal(calls.length,2);assert.equal(result.text,reply);assert.ok(result.presentation.every(s=>s.emotion==='comic'));
  assert.deepEqual(result.usage, { prompt_tokens: 124, completion_tokens: 32, total_tokens: 156 });
  const player=new E.Player();player.start({id:'comic',source:'chat',text:result.text,presentation:result.presentation},0);
  assert.equal(player.sample(300).eyes,'eyes-comic');assert.equal(player.sample(900).emotion,'comic');
  assert.ok(calls[1].messages.some(m=>m.content.includes('搞笑笑脸')));
});
