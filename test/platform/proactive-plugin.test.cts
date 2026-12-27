const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Companion}=require('../fixtures/companion.cts'),{PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
const {createProactiveRuntime}=require('../../dist/runtime/plugins/proactive-runtime.cjs'),Config=require('../../dist/runtime/proactive-config.cjs'),Events=require('../../dist/runtime/important-events.cjs');
const safe={isEncryptionAvailable:()=>false},deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function directory(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-proactive-'));t.after(()=>{const real=fs.realpathSync(root);assert.equal(path.dirname(real).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert.ok(path.basename(real).startsWith('bunji-proactive-'));fs.rmSync(real,{recursive:true,force:true});});return root;}
async function fixture(t,options={}){
  let now=Events.parse('2026-11-09T12:00'),data={plugins:{}},revision=0;
  const repo={core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=structuredClone(next);return ++revision;}};
  const plugin={...require('../../dist/runtime/plugins/proactive.cjs'),create({signal,registerProactive}){let service;return {start(){service=createProactiveRuntime({signal,clock:()=>now,random:()=>0});registerProactive(service);},stop:()=>service.close(),dispose(){}};}};
  const host=new PluginHost({repository:repo,plugins:[plugin]});await host.ready;const sent=[],calls=[],root=directory(t);
  const c=new Companion({root,safe,getProactive:()=>host.get('character.proactive','proactive'),proactiveModelReady:()=>true,proactiveBlocked:()=>'',proactiveGenerate:async(signal,config)=>{calls.push(config);return '今天还好吗';},deliverProactive:async item=>{sent.push(item);return {status:'presented'};},...options});
  t.after(async()=>{c.stop();await c.drain();await host.dispose();});
  return {c,root,host,sent,calls,get now(){return now;},set now(value){now=value;},service:()=>c.proactiveService(),toggle:enabled=>host.toggle('business.proactive',enabled,repo.core().revision),async due(){c.change(d=>{d.proactiveConfig=Config.config({enabled:true},d.proactiveConfig);d.proactive.next=now;});await c.proactiveService().tick(c,now);}};
}
test('production definition registers a real owned provider and removable settings contribution',async()=>{
  const repo={core:()=>({data:{},revision:0})},host=new PluginHost({repository:repo,plugins:[require('../../dist/runtime/plugins/proactive.cjs')]});await host.ready;
  assert.equal(host.view().items[0].status,'running');assert.ok(host.get('character.proactive','proactive'));assert.equal(host.ui().items[0].owner,'business.proactive');await host.dispose();assert.deepEqual(host.ui().items,[]);
});
test('tokens are independently editable positive safe integers, with no fixed 300 or chat ceiling',()=>{
  for(const maxOutputTokens of [1,300,100001,Number.MAX_SAFE_INTEGER])assert.equal(Config.config({maxOutputTokens}).maxOutputTokens,maxOutputTokens);
  for(const maxOutputTokens of [0,-1,1.5,'1000',Number.MAX_SAFE_INTEGER+1])assert.throws(()=>Config.config({maxOutputTokens}));
  const {outputBudget}=require('../../dist/runtime/ai-factory.cjs');assert.equal(outputBudget({config:{maxOutputTokens:100001},maxTokens:100001}).tokens,100001);
});
test('automatic calls default off; local condition preview never calls a model',async t=>{
  const f=await fixture(t);await f.service().tick(f.c,f.now);assert.equal(f.calls.length,0);assert.equal(f.service().preview(f.c,{proactiveOwner:f.service().owner}).reason,'自动关心未开启');assert.equal(f.calls.length,0);
});
test('desktop receipt counts unanswered once; two unanswered pauses; user input resets and delays',async t=>{
  const f=await fixture(t);await f.due();assert.equal(f.sent.length,1);assert.equal(f.c.store.data.proactive.unanswered,1);assert.equal(f.c.store.data.proactive.task.status,'done');
  f.service().receipt(f.c,f.c.store.data.proactive.task.id,'done',f.now);assert.equal(f.c.store.data.proactive.unanswered,1);
  await f.due();await f.due();assert.equal(f.sent.length,2);assert.match(f.service().status(f.c,f.now).reason,/未回复/);
  f.service().noteUser(f.c,f.now);assert.equal(f.c.store.data.proactive.unanswered,0);assert.equal(f.c.store.data.proactive.next,f.now+2*3600000);assert.match(f.service().status(f.c,f.now).reason,/冷却/);
});
test('active session follows recent use or keeps a manual target for proactive delivery',async t=>{
  const sessions = new Map([['first', { id: 'first' }], ['second', { id: 'second' }]]);
  let current = 'first';
  const f = await fixture(t, {
    memorySession: () => sessions.get(current),
    memorySources: () => new Map([...sessions].map(([id]) => [id, id])),
  });
  f.c.change(data => {
    data.proactiveConfig.messagingEnabled = true;
    data.proactiveConfig.careEnabled = true;
    data.proactiveConfig.enabled = true;
    data.proactive.next = f.now;
  });
  f.c.noteSessionUsed('first');
  f.c.setActiveSession('second', 'manual');
  current = 'first';
  assert.equal(f.c.activeSessionId(), 'second');
  await f.service().tick(f.c, f.now);
  assert.equal(f.sent[0].sessionId, 'second');
  sessions.delete('second');
  f.c.noteSessionUsed(current);
  assert.equal(f.c.store.data.proactive.activeSession.mode, 'last-used');
  assert.equal(f.c.activeSessionId(), 'first');
});
test('a check-in waits for its own deadline, shares limits and gets a single decision after restart', async t => {
  const requests = [];
  const f = await fixture(t, {
    memorySession: () => ({ id: 'first' }),
    proactiveGenerate: async (_signal, _config, id, prompt) => {
      requests.push({ id, prompt });
      return '休息得怎么样？';
    },
  });
  f.c.change(data => {
    data.proactiveConfig = Config.config({ messagingEnabled: true, checkInEnabled: true, careEnabled: false });
  });
  f.c.noteUser(f.now);
  f.service().planReply(f.c, 'first', 'check-in-1h', true);
  assert.equal(f.service().status(f.c).next, f.now + 3600000);
  f.now += 3599999;
  await f.service().tick(f.c);
  assert.equal(requests.length, 0);
  await f.toggle(false);
  await f.toggle(true);
  f.now++;
  await f.service().tick(f.c);
  await f.service().tick(f.c);
  assert.equal(requests.length, 1);
  assert.match(requests[0].prompt, /60分钟/);
  assert.equal(f.sent[0].sessionId, 'first');
  assert.equal(f.service().status(f.c).next, 0);
  assert.equal(f.c.store.data.proactive.unanswered, 1);
  f.service().planReply(f.c, 'first', 'check-in-30m');
  f.c.noteUser(f.now);
  assert.equal(f.service().status(f.c).next, 0);
});

test('changing the pinned session cancels a pending proactive generation', async t => {
  const started = deferred(), reply = deferred();
  const f = await fixture(t, {
    memorySession: () => ({ id: 'first' }),
    memorySources: () => new Map([['first', '甲'], ['second', '乙']]),
    proactiveGenerate: async (_signal, _config, id) => {
      started.resolve(id);
      return reply.promise;
    },
  });
  const work = f.due();
  assert.equal(await started.promise, 'first');
  f.c.setActiveSession('second');
  reply.resolve('旧会话的内容');
  await work;
  assert.equal(f.sent.length, 0);
  assert.equal(f.c.store.data.proactive.unanswered, 0);
});

test('quiet hours, unavailable role and missing model prevent attempts; cross-day budget resets',async t=>{
  const f=await fixture(t);f.now=Events.parse('2026-11-09T23:30');await f.due();assert.equal(f.calls.length,0);f.now=Events.parse('2026-11-10T12:00');f.c.proactiveBlocked=()=> '角色休息';await f.due();assert.equal(f.calls.length,0);
  f.c.proactiveBlocked=()=>'';f.c.proactiveModelReady=()=>false;await f.due();assert.equal(f.calls.length,0);f.c.proactiveModelReady=()=>true;
  f.c.change(d=>{d.proactive.day=Events.day(f.now);d.proactive.attempts=3;});await f.due();assert.equal(f.calls.length,0);f.now+=86400000;await f.due();assert.equal(f.calls.length,1);assert.equal(f.c.store.data.proactive.attempts,1);
});
test('skip and failure consume one attempt without retry or delivery',async t=>{
  const f=await fixture(t);f.c.proactiveGenerate=async()=> '[SKIP]';await f.due();assert.equal(f.c.store.data.proactive.task.status,'skipped');assert.equal(f.c.store.data.proactive.attempts,1);
  f.c.proactiveGenerate=async()=>{throw Error('模拟模型超时');};await f.due();assert.equal(f.c.store.data.proactive.task.status,'failed');await f.service().tick(f.c,f.now);assert.equal(f.c.store.data.proactive.attempts,2);assert.equal(f.sent.length,0);
});
test('disable drains noncooperative generation, retains settings and rejects old preview owners',async t=>{
  const done=deferred(),started=deferred();let signal;const f=await fixture(t,{proactiveGenerate:s=>{signal=s;started.resolve();return done.promise;}});
  const owner=f.service().owner,work=f.due();await started.promise;let closed=false;const stop=f.toggle(false).then(()=>closed=true);await new Promise(r=>setImmediate(r));assert.equal(signal.aborted,true);assert.equal(closed,false);const before=structuredClone(f.c.store.data);
  done.resolve('迟到台词');await work;await stop;assert.deepEqual(f.c.store.data,before);assert.equal(f.sent.length,0);assert.equal(f.c.store.data.proactiveConfig.enabled,true);
  await f.toggle(true);assert.notEqual(f.service().owner,owner);assert.throws(()=>f.service().preview(f.c,{proactiveOwner:owner}),/入口已改变/);assert.equal(await f.c.job('dialogue',async()=> '独立聊天'),'独立聊天');
});
test('user message invalidates a pending candidate without late memory or task writes',async t=>{
  const done=deferred(),started=deferred();const f=await fixture(t,{proactiveGenerate:()=>{started.resolve();return done.promise;}}),work=f.due();await started.promise;
  f.service().noteUser(f.c,f.now);const before=structuredClone(f.c.store.data);done.resolve('已过期关心');await work;assert.deepEqual(f.c.store.data,before);assert.equal(f.sent.length,0);
});
test('disable during desktop presentation drains its receipt and retains uncertainty',async t=>{
  const done=deferred(),started=deferred();let signal;const f=await fixture(t,{deliverProactive:item=>{signal=item.signal;started.resolve();return done.promise;}}),work=f.due();await started.promise;
  let stopped=false;const stop=f.toggle(false).then(()=>stopped=true);await new Promise(r=>setImmediate(r));assert.equal(signal.aborted,true);assert.equal(stopped,false);done.resolve({status:'presented'});await work;await stop;
  assert.equal(f.c.store.data.proactive.task.status,'uncertain');assert.equal(f.c.store.data.proactive.unanswered,0);await f.toggle(true);await f.service().tick(f.c,f.now);assert.equal(f.c.store.data.proactive.task.status,'uncertain');
});
test('confirmed model preview uses the editable limit and never sends or enables automatic calls',async t=>{
  const f=await fixture(t);f.c.change(d=>d.proactiveConfig.maxOutputTokens=123456);const owner=f.service().owner;
  assert.throws(()=>f.service().preview(f.c,{proactiveOwner:owner,generate:true}),/确认/);
  const result=await f.service().preview(f.c,{proactiveOwner:owner,generate:true,confirmed:true});assert.equal(result.preview,true);assert.equal(f.calls[0].maxOutputTokens,123456);assert.equal(f.sent.length,0);assert.equal(f.c.store.data.proactiveConfig.enabled,false);
});
test('legacy config and interrupted tasks reopen without replays; invalid data and failed saves preserve bytes',async t=>{
  const f=await fixture(t),{Store}=require('../../dist/runtime/companion-store.cjs'),file=path.join(f.root,'companion.json');f.c.change(d=>{d.proactiveConfig={...d.proactiveConfig,maxOutputTokens:90000};});
  const reopened=new Store(file);assert.equal(reopened.data.proactiveConfig.maxOutputTokens,90000);
  const old=structuredClone(f.c.store.data);delete old.proactiveConfig;old.qq={...old.qq,proactive:true,minHours:3,maxHours:5};delete old.proactive.unanswered;delete old.proactive.lastDelivery;delete old.proactive.task;fs.writeFileSync(file,JSON.stringify(old));
  const migrated=new Store(file);assert.equal(migrated.data.proactiveConfig.channel,'qq');assert.equal(migrated.data.proactiveConfig.enabled,true);assert.equal(migrated.data.proactiveConfig.minHours,3);
  const bytes=fs.readFileSync(file);assert.throws(()=>migrated.change(d=>d.proactiveConfig.maxOutputTokens=0));assert.deepEqual(fs.readFileSync(file),bytes);
});

test('role shutdown drains noncooperative work without changing a stopped profile',async t=>{
  const done=deferred(),started=deferred();const f=await fixture(t,{proactiveGenerate:()=>{started.resolve();return done.promise;}}),work=f.due();await started.promise;f.c.stop();const before=structuredClone(f.c.store.data);let drained=false;const drain=f.c.drain().then(()=>drained=true);await new Promise(r=>setImmediate(r));assert.equal(drained,false);done.resolve('迟到结果');await work;await drain;assert.deepEqual(f.c.store.data,before);assert.equal(f.sent.length,0);
});
test('one provider isolates two profiles and keeps the second role available after the first stops',async t=>{
  const f=await fixture(t),other=new Companion({root:directory(t),safe,getProactive:()=>f.service(),proactiveGenerate:async()=> '乙的关心',proactiveModelReady:()=>true,proactiveBlocked:()=>'',deliverProactive:async()=>({status:'presented'})});t.after(async()=>{other.stop();await other.drain();});
  await f.due();other.change(d=>{d.proactiveConfig=Config.config({enabled:true},d.proactiveConfig);d.proactive.next=f.now;});await f.service().tick(other,f.now);
  assert.notEqual(other.store.data.proactive.task.id,f.c.store.data.proactive.task.id);assert.equal(other.store.data.proactive.task.text,'乙的关心');assert.equal(f.c.store.data.proactive.task.text,'今天还好吗');f.c.stop();assert.equal(other.store.data.proactive.unanswered,1);other.noteUser(f.now);assert.equal(other.store.data.proactive.unanswered,0);
});
test('a QQ send already on the wire becomes uncertain when its plugin stops',async t=>{
  const f=await fixture(t);await f.service().tick(f.c,f.now);f.c.change(d=>{d.proactive.task={id:'in-flight-qq',channel:'qq',status:'queued',created:f.now,expires:f.now+1800000,text:'测试'};d.outbox.push({id:'in-flight-qq',kind:'proactive',text:'测试',status:'sending',expires:f.now+1800000});});await f.toggle(false);assert.equal(f.c.store.data.proactive.task.status,'uncertain');assert.equal(f.c.store.data.outbox[0].status,'uncertain');
});
test('malformed proactive configuration never silently restores defaults',()=>{
  for(const value of [null,[],true,3,'invalid'])assert.throws(()=>Config.config(value),/格式/);
});
test('disabled dialogue pauses proactive generation without consuming an attempt',async t=>{
  const f=await fixture(t,{getDialogue:()=>({enabled:false})});await f.due();
  assert.equal(f.calls.length,0);assert.equal(f.c.store.data.proactive.attempts,0);assert.match(f.service().status(f.c,f.now).reason,/对话插件已停用/);
});
