const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
const {Companion}=require('../fixtures/companion.cts');
const Events=require('../../dist/runtime/important-events.cjs');
const safe={isEncryptionAvailable:()=>false};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function directory(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-memory-plugin-'));t.after(()=>{const resolved=fs.realpathSync(dir);assert.equal(path.dirname(resolved).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert.ok(path.basename(resolved).startsWith('bunji-memory-plugin-'));fs.rmSync(resolved,{recursive:true,force:true});});return dir;}
async function fixture(t){
  let data={plugins:{}},revision=0;const repo={core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=structuredClone(next);return ++revision;}};
  const host=new PluginHost({repository:repo,plugins:[require('../../dist/runtime/plugins/memory.cjs'),require('../../dist/runtime/plugins/reminders.cjs')]});await host.ready;
  const dir=directory(t),sent=[],c=new Companion({root:dir,safe,getMemory:()=>host.get('character.memory','memory'),getReminders:()=>host.get('character.reminders','reminders'),deliver:async item=>{sent.push(item);return {status:'presented'};}});
  t.after(async()=>{c.stop();await c.drain();await host.dispose();});
  const command=(name,input={})=>c.command(name,{...input,memoryOwner:c.summary().memoryOwner,reminderOwner:c.summary().reminderOwner});
  return {host,c,dir,sent,command,toggle:enabled=>host.toggle('business.memory',enabled,repo.core().revision)};
}
function extraction(t,f){
  const result=deferred(),started=deferred(),original=f.c.moodRoutes.extract;let signal;
  f.c.moodRoutes.extract=(_config,_key,_rows,s)=>{signal=s;started.resolve();return result.promise;};t.after(()=>{f.c.moodRoutes.extract=original;});
  f.c.change(d=>{Object.assign(d.routes.memory,{enabled:true,baseUrl:'https://example.test',model:'journal'});d.automaticMemory=true;d.pending=[{id:'source',text:'我喜欢温水',time:Date.now()}];});
  f.c.change(data=>{data.memoryConsent=f.c.memoryTarget();});
  return {result,started,signal:()=>signal};
}
function previewInput(c,query='推荐饮料'){const v=c.view();return {query,memoryOwner:v.memoryOwner,memoryContext:v.memoryContext,revision:v.revision};}
test('standalone compatibility runtime also requires its explicit preview owner',async t=>{
  const c=new Companion({root:directory(t),safe});t.after(async()=>{c.stop();await c.drain();});const input=previewInput(c);
  await assert.rejects(c.command('memory:preview',{...input,memoryOwner:undefined}),/入口已改变/);
  assert.deepEqual((await c.command('memory:preview',input)).items,[]);
});
test('read-only preview uses production recall and checks owner context revision without requesting models or mutating files',async t=>{
  const f=await fixture(t);await f.command('memory:save',{text:'用户不能喝牛乳'});
  const before=structuredClone(f.c.store.data),bytes=fs.readFileSync(f.c.store.file),revision=f.c.store.revision,input=previewInput(f.c);
  const result=await f.c.command('memory:preview',input);assert.deepEqual(result.items.map(m=>m.id),f.c.memories(input.query).map(m=>m.id));assert.equal(result.revision,revision);assert.deepEqual(f.c.store.data,before);assert.deepEqual(fs.readFileSync(f.c.store.file),bytes);assert.equal(f.c.store.revision,revision);assert.deepEqual(f.c.store.data.usage,{});
  await assert.rejects(f.c.command('memory:preview',{...input,revision:revision-1}),/已改变/);
  await assert.rejects(f.c.command('memory:preview',{...input,memoryOwner:'old'}),/入口已改变/);
  const other=new Companion({root:directory(t),safe,getMemory:()=>f.host.get('character.memory','memory')});t.after(async()=>{other.stop();await other.drain();});
  await other.command('memory:save',{text:'乙的资料',memoryOwner:other.summary().memoryOwner});assert.equal(other.store.revision,revision);
  await assert.rejects(other.command('memory:preview',input),/角色已改变/);
  for(const query of ['',42,'x'.repeat(2001)])await assert.rejects(f.c.command('memory:preview',{...input,query}),/最多2000字/);
});
for(const transition of ['edit','forget','disable','stop'])test('late preview is rejected after '+transition+' and cannot restore a stale result',async t=>{
  const f=await fixture(t);await f.command('memory:save',{text:'用户不能喝牛奶'});const input=previewInput(f.c),id=f.c.store.data.memories[0].id,done=deferred(),original=f.c.store.explain.bind(f.c.store),captured=original(input.query);
  f.c.store.explain=()=>done.promise;
  const task=f.c.command('memory:preview',input),rejected=assert.rejects(task,/已改变|停用/);let closing;
  if(transition==='edit')await f.command('memory:save',{id,text:'用户喜欢温水'});
  if(transition==='forget')await f.command('memory:delete',{id});
  if(transition==='disable')closing=f.toggle(false);
  if(transition==='stop')f.c.stop();
  const before=structuredClone(f.c.store.data);done.resolve(captured);await rejected;if(closing)await closing;
  assert.deepEqual(f.c.store.data,before);assert.equal(f.c.pendingJobs.size,0);
  if(transition==='disable'){await f.toggle(true);await assert.rejects(f.c.command('memory:preview',input),/入口已改变/);}
  if(['edit','forget'].includes(transition)){f.c.store.explain=original;const current=await f.c.command('memory:preview',previewInput(f.c,'牛奶'));assert.equal(current.items.some(m=>m.id===id&&m.text==='用户不能喝牛奶'),false);}
});
test('memory plugin owns save recall edit pin forget; disable preserves old data and rejects stale forms',async t=>{
  const f=await fixture(t);await f.command('memory:save',{text:'我喜欢喝温水'});let m=f.c.store.data.memories[0];
  assert.equal(f.c.memories('温水')[0].id,m.id);await f.command('memory:save',{id:m.id,text:'我喜欢喝热茶',pinned:false});m=f.c.store.data.memories[0];assert.equal(m.pinned,false);
  const old=f.c.summary().memoryOwner,before=structuredClone(f.c.store.data);await f.toggle(false);
  assert.equal(f.c.summary().memoryEnabled,false);assert.deepEqual(f.c.memories('热茶'),[]);assert.deepEqual(f.c.store.data,before);
  await assert.rejects(f.command('memory:save',{text:'拒绝写入'}),/停用/);await assert.rejects(f.c.extract('拒绝提取'),/停用/);
  await f.toggle(true);assert.notEqual(f.c.summary().memoryOwner,old);assert.equal(f.c.memories('热茶')[0].id,m.id);
  await assert.rejects(f.c.command('memory:delete',{id:m.id,memoryOwner:old}),/入口已改变/);
  await f.command('memory:delete',{id:m.id});
  assert.equal(f.c.store.data.memories.length,0);
  assert.deepEqual(f.c.store.data.deletedIds,[m.id]);
  await f.command('memory:save',{text:'我喜欢喝热茶'});
  const reopened=new Companion({root:f.dir,safe});
  assert.equal(reopened.store.data.memories[0].text,'我喜欢喝热茶');
  assert.notEqual(reopened.store.data.memories[0].id,m.id);
  assert.deepEqual(reopened.store.data.deletedIds,[m.id]);
  reopened.stop();await reopened.drain();
});
test('disable aborts and drains a noncooperative extraction without late memory events pause usage or pending writes',async t=>{
  const f=await fixture(t),mock=extraction(t,f),work=f.c.extract();await mock.started.promise;const before=structuredClone(f.c.store.data);let closed=false;
  const stop=f.toggle(false).then(()=>closed=true);await new Promise(r=>setImmediate(r));assert.equal(mock.signal().aborted,true);assert.equal(closed,false);
  mock.result.resolve([{sourceId:'source',text:'迟到记忆',event:{title:'迟到事件',when:'2036-11-09T14:00'}}]);await assert.rejects(work,/取消/);await stop;
  assert.deepEqual(f.c.store.data,before);assert.equal(f.c.pendingJobs.size,0);await f.toggle(true);assert.deepEqual(f.c.store.data.pending,before.pending);
});
test('forget during extraction invalidates late results and does not pause or consume pending messages',async t=>{
  const f=await fixture(t);await f.command('memory:save',{text:'我喜欢温水'});const id=f.c.store.data.memories[0].id,mock=extraction(t,f),work=f.c.extract();await mock.started.promise;
  await f.command('memory:delete',{id});const before=structuredClone(f.c.store.data);mock.result.resolve([{sourceId:'source',text:'我喜欢温水'}]);await assert.rejects(work,/取消/);assert.deepEqual(f.c.store.data,before);
});
test('role shutdown drains memory extraction without writing to its stopped profile',async t=>{
  const f=await fixture(t),mock=extraction(t,f),work=f.c.extract();await mock.started.promise;const before=structuredClone(f.c.store.data);f.c.stop();let drained=false;const drain=f.c.drain().then(()=>drained=true);await new Promise(r=>setImmediate(r));assert.equal(drained,false);
  mock.result.resolve([]);await assert.rejects(work,/取消/);await drain;assert.deepEqual(f.c.store.data,before);
});
test('memory model probes are owned and drained independently of character memory writes',async t=>{
  const f=await fixture(t),done=deferred();let signal;const provider=f.host.get('character.memory','memory'),before=structuredClone(f.c.store.data);
  const probe=provider.probe(s=>{signal=s;return done.promise;});let closed=false;const stop=f.toggle(false).then(()=>closed=true);await new Promise(r=>setImmediate(r));assert.equal(signal.aborted,true);assert.equal(closed,false);
  done.resolve('late probe');await assert.rejects(probe,/取消/);await stop;assert.deepEqual(f.c.store.data,before);assert.equal(provider.view().pending,0);
});
test('disabled memory leaves independent chat presentation and confirmed reminders operational',async t=>{
  const f=await fixture(t);await f.command('event:save',{title:'独立提醒',when:'2026-11-09T14:00',enabled:true,generate:false});await f.toggle(false);
  assert.equal(await f.c.job('dialogue',async()=>'独立对话'),'独立对话');assert.equal(await f.c.job('presentation',async()=>'独立表现'),'独立表现');
  const pending=structuredClone(f.c.store.data.pending);f.c.afterChat({id:'new',text:'不收集此轮',time:Date.now()},{text:'回复'});assert.deepEqual(f.c.store.data.pending,pending);assert.ok(f.c.store.data.proactive.lastChat);
  await f.c.tick(Events.parse('2026-11-09T14:00'));assert.equal(f.sent[0].text,'备忘：独立提醒');
});
test('one provider separates synthetic profiles and failed persistence preserves existing memory',async t=>{
  const f=await fixture(t),other=new Companion({root:directory(t),safe,getMemory:()=>f.host.get('character.memory','memory')});t.after(async()=>{other.stop();await other.drain();});
  await f.command('memory:save',{text:'甲的资料'});await other.command('memory:save',{text:'乙的资料',memoryOwner:other.summary().memoryOwner});assert.equal(f.c.store.data.memories[0].text,'甲的资料');assert.equal(other.store.data.memories[0].text,'乙的资料');
  const before=structuredClone(f.c.store.data),change=f.c.store.change;f.c.store.change=()=>{throw Error('模拟写入失败');};try{await assert.rejects(f.command('memory:delete',{id:before.memories[0].id}),/写入失败/);assert.deepEqual(f.c.store.data,before);}finally{f.c.store.change=change;}
  await f.toggle(false);assert.deepEqual(other.memories('资料'),[]);await f.toggle(true);assert.equal(other.memories('乙的资料')[0].text,'乙的资料');
});

test('production sessions require consent for the exact service and support local undo', async t => {
  const { c, command } = await fixture(t);
  const session = { id: 'home', timelineId: 'default', timelineOrder: null, createdAt: 1, memoryPolicy: 'timeline' };
  c.memorySession = () => session;
  c.change(data => {
    data.onlineChat = true;
    Object.assign(data.routes.memory, { enabled: true, baseUrl: 'https://example.test', model: 'journal' });
  });
  await assert.rejects(c.extract('你好'), /允许在线整理/);
  await command('memory:settings', { allowOnline: true });
  assert.equal(c.view().memoryOnline, true);
  c.change(data => { data.routes.memory.model = 'second'; });
  assert.equal(c.view().memoryOnline, false);
  await assert.rejects(c.extract('你好'), /允许在线整理/);
  const prepared = c.localMemory({ id: 'user', time: 10, text: '记住：我们一起看过雪' }, session);
  assert.equal(c.store.data.memories.length, 0);
  prepared.commit();
  const { id } = c.memoryNotice();
  assert.equal(c.store.data.memories[0].kind, 'experience');
  session.memoryPolicy = 'isolated';
  assert.deepEqual((await command('memory:preview', previewInput(c, '看过雪'))).items, []);
  assert.equal(c.memoryNotice(), undefined);
  session.memoryPolicy = 'timeline';
  await command('memory:undo', { id });
  assert.deepEqual(c.store.data.memories, []);
  assert.deepEqual(c.store.data.deletedIds, [id]);
});
