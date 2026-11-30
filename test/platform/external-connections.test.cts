// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../../tools/loopback-port.cts');
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const OneBot=require('../../dist/runtime/onebot.cjs'),{Companion}=require('../../dist/runtime/companion-runtime.cjs'),{QQRuntime}=require('../../dist/runtime/qq-runtime.cjs'),{NapcatAdmin}=require('../../dist/runtime/napcat-admin.cjs');
const {createLegacyHost}=require('../../dist/runtime/platform/legacy-host.cjs'),{ProfileLeases}=require('../../dist/runtime/platform/ownership.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function gate(){let release;const promise=new Promise(resolve=>release=resolve);return {promise,release};}
async function wait(fn){for(let n=0;n<200;n++){if(fn())return;await delay(5);}assert.fail('fixture did not reach expected stage');}
function fixture(t,options={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-connections-'));
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false}}),journal=[];
  const q=c.qq=new QQRuntime(c,{available:()=>false,onJournal:row=>journal.push(row),...options});
  c.secrets.set('qq-events','isolated-event-secret');c.change(d=>{Object.assign(d.qq,{player:'123456',self:'654321',enabled:true});d.qq.binding=OneBot.fingerprint(d.qq,'','isolated-event-secret');});
  t.after(async()=>{c.stop();if(options.releaseFailureExpected)await assert.rejects(c.drain(),/事件监听释放失败/);else await c.drain();fs.rmSync(root,{recursive:true,force:true});});return {root,c,q,journal};
}
function binding(){const pack={schemaVersion:1,characterId:'test.connections',packageVersion:'1.0.0'},profile={schemaVersion:1,characterId:pack.characterId,profileId:crypto.randomUUID()};return {pack,profile,instance:{...pack,...profile,instanceId:crypto.randomUUID(),worldId:crypto.randomUUID()}};}
test('receiver stopped during listen cannot leave a late listener and supports idempotent close',async()=>{
  const receiver=new OneBot.Receiver({secret:'isolated',onEvent:()=>assert.fail('late event')});
  const starting=receiver.start(0),server=receiver.server,closing=receiver.stop();
  assert.equal(receiver.stop(),closing);await starting;await closing;
  assert.equal(receiver.server,null);assert.equal(server.listening,false);assert.equal(receiver.pending.size,0);
});
test('receiver close waits admitted callbacks and releases its port before completion',async t=>{
  const pending=gate();let admitted=false,closed=false;
  t.after(()=>pending.release());
  const receiver=new OneBot.Receiver({secret:'isolated',onEvent:async()=>{admitted=true;await pending.promise;}});
  await receiver.start(0);const port=receiver.server.address().port;t.after(()=>receiver.stop());
  const body='{}',signature='sha1='+crypto.createHmac('sha1','isolated').update(body).digest('hex');
  const response=fetch('http://127.0.0.1:'+port+'/onebot/events',{method:'POST',headers:{'X-Signature':signature},body}).catch(()=>{});
  await wait(()=>admitted);const closing=receiver.stop().then(()=>closed=true);await delay(15);assert.equal(closed,false);
  pending.release();await closing;await response;assert.equal(receiver.pending.size,0);
  const reuse=http.createServer();await new Promise((resolve,reject)=>{reuse.once('error',reject);reuse.listen(port,'127.0.0.1',resolve);});await new Promise(resolve=>reuse.close(resolve));
});
test('receiver aborts an incomplete signed upload without admitting it',async t=>{
  let events=0;const receiver=new OneBot.Receiver({secret:'isolated',onEvent:()=>events++});await receiver.start(0);t.after(()=>receiver.stop());
  const request=http.request({hostname:'127.0.0.1',port:receiver.server.address().port,path:'/onebot/events',method:'POST',headers:{'Content-Length':100}});request.on('error',()=>{});t.after(()=>request.destroy());request.write('{');
  await wait(()=>receiver.pending.size===1);await receiver.stop();assert.equal(events,0);assert.equal(receiver.pending.size,0);
});
test('Companion shutdown aborts real health HTTP and drains the receiver and request tasks',async t=>{
  let reached=false;const server=http.createServer(()=>{reached=true;});await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  const {c,q}=fixture(t,{canSend:()=>true});c.change(d=>{d.qq.baseUrl='http://127.0.0.1:'+server.address().port;d.qq.binding=OneBot.fingerprint(d.qq,'','isolated-event-secret');});
  const receiver=q.receiver=new OneBot.Receiver({secret:'isolated',onEvent:()=>{}});await receiver.start(0);const nativeServer=receiver.server;
  const task=q.health();await wait(()=>reached);c.stop();await c.drain();await task;
  assert.equal(nativeServer.listening,false);assert.equal(q.controllers.size,0);assert.equal(q.pending.size,0);assert.equal(q.healthTask,null);assert.equal(q.connected,false);
  await assert.rejects(q.request('get_login_info',{}),/停止/);
});
test('late send success after shutdown cannot journal or advance persisted delivery',async t=>{
  const sending=gate();t.after(()=>sending.release({messageId:'late'}));const {c,q,journal}=fixture(t,{canSend:()=>true});
  q.connected=true;q.nextCheck=Date.now()+60000;q.request=async()=>sending.promise;
  q.enqueue({text:'合成待发送文字'});await wait(()=>q.flushing&&q.data.outbox[0].status==='sending');
  c.stop();const saved=fs.readFileSync(c.store.file);let drained=false;const closing=c.drain().then(()=>drained=true);
  await delay(15);assert.equal(drained,false);sending.release({messageId:'late'});await closing;
  assert.equal(q.pending.size,0);assert.equal(journal.length,0);assert.equal(q.data.outbox[0].status,'sending');assert.ok(fs.readFileSync(c.store.file).equals(saved));
  const reopened=new Companion({root:path.dirname(c.store.file),safe:{isEncryptionAvailable:()=>false}});assert.equal(reopened.store.data.outbox[0].status,'uncertain');
});
test('lifecycle timeout retains the writer while a QQ inbox task ignores cancellation, then retries safely',async t=>{
  const chat=gate();t.after(()=>chat.release({ok:true,text:'late'}));const {c,q,journal}=fixture(t,{available:()=>true,chat:()=>chat.promise});
  const leases=new ProfileLeases(),b=binding();let saved=0,released=0;
  const host=createLegacyHost({binding:b,leases,timeoutMs:30,create:scope=>{scope.own(()=>released++);return {start(){},quiesce:()=>{c.stop();return c.drain();},save(){saved++;}};},restart(){}});await host.ready;
  await q.receive({post_type:'message',message_type:'private',self_id:654321,user_id:123456,message_id:1,time:Math.floor(Date.now()/1000),message:[{type:'text',data:{text:'合成私聊'}}]});await wait(()=>q.processing);
  assert.equal((await host.stop({relaunch:false})).phase,'stop-blocked');assert.equal(host.view().writable,true);assert.equal(saved,0);assert.equal(released,0);
  chat.release({ok:true,text:'late'});await c.drain();assert.equal(journal.filter(r=>r.role==='assistant').length,0);
  assert.equal((await host.stop({relaunch:false})).closed,true);assert.equal(saved,1);assert.equal(released,1);assert.equal(host.view().writable,false);
});
test('receiver release rejection blocks lifecycle saving and lease handover',async t=>{
  const {c,q}=fixture(t,{releaseFailureExpected:true});q.receiver={stop:async()=>{throw Error('private release failure');}};let saves=0;
  const host=createLegacyHost({binding:binding(),leases:new ProfileLeases(),create:()=>({start(){},quiesce:()=>{c.stop();return c.drain();},save(){saves++;}}),restart(){}});await host.ready;
  const result=await host.stop({relaunch:false});assert.equal(result.phase,'stop-blocked');assert.equal(result.writable,true);assert.equal(saves,0);
});
test('NapCat shutdown waits inspection and prevents a late native launch or settings write',async t=>{
  const pending=gate();t.after(()=>pending.release([]));const {root}=fixture(t);let launches=0;
  const manager=new NapcatAdmin({electron:{},file:path.join(root,'admin.json'),folder:root,processes:()=>pending.promise,checkURL:async()=>({reachable:false}),getBridgeStatus:async()=>({state:'offline'}),startProcess:async()=>launches++});
  const starting=manager.start();const observed=assert.rejects(starting,/停止/);manager.stop();let drained=false;const closing=manager.drain().then(()=>drained=true);
  await delay(15);assert.equal(drained,false);pending.release([]);await closing;await observed;
  assert.equal(launches,0);await assert.rejects(manager.command('save',{autoStart:false}),/停止/);assert.equal(fs.existsSync(manager.file),false);
});
