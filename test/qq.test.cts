// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto');
const {Companion}=require('../dist/runtime/companion-runtime.cjs'),{QQRuntime}=require('../dist/runtime/qq-runtime.cjs'),OneBot=require('../dist/runtime/onebot.cjs'),Events=require('../dist/runtime/important-events.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>Buffer.from(b).reverse().toString()};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
test('disabling the reminder provider pauses queued events while independent QQ replies still send',async t=>{
  const f=await fixture(t);f.q.paused=true;f.c.remindersManaged=true;f.c.getReminders=()=>null;
  const event=f.q.enqueue({text:'暂停的提醒',kind:'event'}),reply=f.q.enqueue({text:'独立聊天回复',kind:'reply'});
  f.q.paused=false;await idle(f.q);
  assert.equal(f.c.store.data.outbox.find(row=>row.id===event).status,'pending');
  assert.equal(f.c.store.data.outbox.find(row=>row.id===reply).status,'sent');
  assert.equal(f.requests.filter(row=>row.url==='/send_private_msg').length,1);
  f.c.getReminders=()=>f.c.fallbackReminders;f.q.wake();await idle(f.q);
  assert.equal(f.c.store.data.outbox.find(row=>row.id===event).status,'sent');
  assert.equal(f.requests.filter(row=>row.url==='/send_private_msg').length,2);
});
async function idle(q){for(let i=0;i<200&&(q.wakePending||q.healthTask||q.processing||q.flushing||q.c.jobs.size);i++)await delay(10);assert.equal(q.processing,false);assert.equal(q.flushing,false);assert.equal(q.wakePending,false);assert.equal(q.healthTask,null);}
async function freePort(){const s=http.createServer();await listenLoopback(s);const port=s.address().port;await new Promise(r=>s.close(r));return port;}
async function fixture(t,options={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-qq-')),requests=[],journal=[],mode={send:'ok',login:'654321'};let now=Events.parse('2026-11-01T10:00');
  // Each test closes its ephemeral server; do not leave reusable client sockets
  // pointing at an endpoint whose port can be assigned to the next fixture.
  const server=http.createServer(async(req,res)=>{res.setHeader('Connection','close');let text='';for await(const b of req)text+=b;const body=JSON.parse(text);requests.push({url:req.url,body,auth:req.headers.authorization});if(req.url.endsWith('/get_login_info')){if(mode.login==='offline'){res.writeHead(503).end('{}');return;}res.end(JSON.stringify({status:'ok',retcode:0,data:{user_id:Number(mode.login),nickname:'mock-only'}}));return;}if(mode.send==='disconnect'){req.socket.destroy();return;}if(mode.send==='failed'){res.end(JSON.stringify({status:'failed',retcode:100,data:null}));return;}if(mode.send==='missing'){res.end(JSON.stringify({status:'ok',retcode:0,data:{}}));return;}res.end(JSON.stringify({status:'ok',retcode:0,data:{message_id:requests.length}}));});
  await listenLoopback(server);const args={root,safe},c=new Companion(args);const q=c.qq=new QQRuntime(c,{clock:()=>now,random:()=>0,onJournal:r=>journal.push(r),chat:async(text,opts)=>({ok:true,id:'answer:'+opts.id,text:'回复：'+text}),...options});
  t.after(()=>{q.stop();server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  await q.command('qq:save',{baseUrl:'http://127.0.0.1:'+server.address().port,player:'123456',eventPort:await freePort(),token:'mock-access-token',eventSecret:'mock-event-secret'});
  const proof=await q.command('qq:test');await q.command('qq:bind',{confirmed:true,self:proof.self});
  const event=(id=1,patch={})=>({time:Math.floor(now/1000),post_type:'message',message_type:'private',self_id:654321,user_id:123456,message_id:id,message:[{type:'text',data:{text:'我喜欢温水'+id}}],...patch});
  return {c,q,args,requests,journal,mode,event,setNow:n=>now=n,get now(){return now;}};
}
test('OneBot configuration is explicit, local by default and validates identifiers',()=>{assert.equal(OneBot.config({}).baseUrl,'http://127.0.0.1:3000');for(const patch of [{baseUrl:'http://remote.test'},{player:'0'},{player:'not-a-qq'},{eventPort:80},{quietStart:24},{minHours:7,maxHours:2}])assert.throws(()=>OneBot.config(patch));assert.throws(()=>OneBot.account(Number.MAX_SAFE_INTEGER));});
test('connection test and binding only read login information, never send a test message',async t=>{const f=await fixture(t);assert.equal(f.requests.length,1);assert.ok(f.requests.every(r=>r.url==='/get_login_info'));assert.equal(f.c.store.data.qq.proactive,false);assert.equal(f.q.bound(),true);assert.ok(f.q.summary().listening);assert.equal(JSON.stringify(f.c.view()).includes('mock-access-token'),false);assert.equal(JSON.stringify(f.c.view()).includes('mock-event-secret'),false);await assert.rejects(f.q.command('qq:bind',{confirmed:false,self:'654321'}),/测试/);});
test('restart restores encrypted credentials, binding and the event listener without reconfiguration',async t=>{
  const f=await fixture(t);f.q.stop();
  const c=new Companion(f.args),q=c.qq=new QQRuntime(c,{clock:()=>f.now,available:()=>false,canSend:()=>true});t.after(()=>q.stop());
  assert.equal(q.bound(),true);assert.equal(c.store.data.qq.enabled,true);
  assert.equal(q.summary().hasToken,true);assert.equal(q.summary().hasEventSecret,true);
  await q.start();assert.equal(q.summary().listening,true);await q.health();assert.equal(q.summary().connected,true);
  assert.ok(f.requests.every(r=>r.url==='/get_login_info'));
});
test('event receiver requires HMAC signature and exact callback path',async t=>{const f=await fixture(t,{available:()=>false}),url=f.q.summary().eventUrl,body=JSON.stringify(f.event());const post=signature=>fetch(url,{method:'POST',headers:{'X-Signature':signature},body});assert.equal((await post('bad')).status,401);const signature='sha1='+crypto.createHmac('sha1','mock-event-secret').update(body).digest('hex');assert.equal((await post(signature)).status,204);assert.equal(f.c.store.data.qqInbox.length,1);assert.equal((await fetch(url+'-wrong',{method:'POST',body})).status,404);});
test('only bound private messages are accepted, unrelated attachments and CQ commands are not expanded',async t=>{const f=await fixture(t,{available:()=>false});for(const patch of [{message_type:'group'},{user_id:999999},{user_id:654321},{self_id:999999},{post_type:'notice'},{message_id:'bad'},{time:Math.floor(f.now/1000)-90000},{message:[{type:'file',data:{file:'https://example.invalid'}}]}])await f.q.receive(f.event(1,patch));assert.equal(f.c.store.data.qqInbox.length,0);await f.q.receive(f.event(2,{message:'你好[CQ:at,qq=all]'}));assert.equal(f.c.store.data.qqInbox[0].text,'你好');assert.equal(f.requests.filter(r=>r.url.includes('send')).length,0);});
test('private message IDs deduplicate across repeated reports and application restart',async t=>{const f=await fixture(t,{available:()=>false});await f.q.receive(f.event(1));await f.q.receive(f.event(1));assert.equal(f.c.store.data.qqInbox.length,1);f.q.stop();const c=new Companion(f.args),q=c.qq=new QQRuntime(c,{available:()=>false,clock:()=>f.now});t.after(()=>q.stop());await q.receive(f.event(1));assert.equal(c.store.data.qqInbox.length,1);});
test('QQ media is queued once, never exposed in views/journals, and cleared after local-notice delivery',async t=>{
  let calls=0;const f=await fixture(t,{available:()=>false,chat:async(text,options)=>{calls++;assert.equal(options.semantic,false);assert.equal(options.media.length,1);return {ok:true,id:'local:'+options.id,text:'图片理解未启用',notice:'图片理解未启用',localOnly:true};}});
  const event=f.event(1,{message:[{type:'image',data:{url:'https://gchat.qpic.cn/a?rkey=PRIVATE_MEDIA_SENTINEL',file:'a.png'}}]});
  await f.q.receive(event);await f.q.receive(event);assert.equal(f.c.store.data.qqInbox.length,1);assert.equal(f.c.store.data.qqInbox[0].media.length,1);
  assert.doesNotMatch(JSON.stringify(f.c.view()),/PRIVATE_MEDIA_SENTINEL/);assert.doesNotMatch(JSON.stringify(f.journal),/PRIVATE_MEDIA_SENTINEL/);
  f.q.available=()=>true;await f.q.pump();await idle(f.q);assert.equal(calls,1);assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,1);assert.deepEqual(f.c.store.data.qqInbox[0].media,[]);assert.equal(f.c.store.data.qqInbox[0].notice,'图片理解未启用');
});
test('queued private chat is serial and retains source IDs and channel labels',async t=>{let running=0,peak=0;const calls=[],f=await fixture(t,{available:()=>false,chat:async(text,options)=>{running++;peak=Math.max(peak,running);calls.push(options);await delay(15);running--;return {ok:true,id:'answer:'+options.id,text:'记着呢。'};}});await f.q.receive(f.event(1));await f.q.receive(f.event(2));f.q.available=()=>true;f.q.connected=true;await f.q.pump();await idle(f.q);assert.equal(peak,1);assert.equal(calls.length,2);assert.ok(calls.every(x=>x.channel==='qq'&&x.id.startsWith('qq:')));assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,2);assert.ok(f.requests.filter(r=>r.url==='/send_private_msg').every(r=>r.body.user_id===123456&&r.body.message[0].type==='text'&&r.auth==='Bearer mock-access-token'));assert.ok(f.journal.every(r=>r.context.channel==='qq'));});
test('receive queue is bounded and refuses overflow before acknowledging IDs',async t=>{const f=await fixture(t,{available:()=>false});for(let i=0;i<20;i++)await f.q.receive(f.event(i));await assert.rejects(f.q.receive(f.event(21)),/队列已满/);assert.equal(f.c.store.data.qqInbox.length,20);assert.equal(f.c.store.data.qqSeen.length,20);});
test('wrong logged-in bridge account blocks all outgoing messages',async t=>{const f=await fixture(t);f.mode.login='999999';f.q.enqueue({text:'不能发给其他人'});await f.q.tick();assert.equal(f.q.connected,false);assert.equal(f.c.store.data.outbox[0].status,'pending');assert.equal(f.requests.filter(r=>r.url.includes('send')).length,0);});
test('ambiguous send failure is persisted and never blindly retried after restart',async t=>{const f=await fixture(t);f.mode.send='disconnect';f.q.connected=true;const id=f.q.enqueue({text:'一次正文'});await f.q.flush();assert.equal(f.c.store.data.outbox[0].status,'uncertain');f.q.connected=true;await f.q.flush();assert.equal(f.requests.filter(r=>r.url.includes('send')).length,1);f.q.stop();const c=new Companion(f.args),q=c.qq=new QQRuntime(c,{clock:()=>f.now});t.after(()=>q.stop());q.connected=true;await q.flush();assert.equal(f.requests.filter(r=>r.url.includes('send')).length,1);assert.equal(c.store.data.outbox[0].id,id);});
test('definitive rejection requires an explicit reviewed retry of original text',async t=>{const f=await fixture(t);f.mode.send='failed';f.q.connected=true;const id=f.q.enqueue({text:'原正文'});await f.q.flush();assert.equal(f.c.store.data.outbox[0].status,'failed');await assert.rejects(f.q.command('qq:retry',{id}),/核对/);f.mode.send='ok';await f.q.command('qq:retry',{id,confirmed:true});f.q.connected=true;await f.q.flush();assert.equal(f.c.store.data.outbox[0].status,'sent');assert.equal(f.requests.filter(r=>r.url.includes('send')).at(-1).body.message[0].data.text,'原正文');});
test('changing player or credentials invalidates binding and prevents old message delivery',async t=>{const f=await fixture(t);const id=f.q.enqueue({text:'仅给旧玩家'});await f.q.command('qq:save',{player:'111111',enabled:true});assert.equal(f.q.bound(),false);assert.equal(f.c.store.data.qq.enabled,false);const proof=await f.q.command('qq:test');await f.q.command('qq:bind',{self:proof.self,confirmed:true});f.q.connected=true;await f.q.flush();assert.equal(f.c.store.data.outbox.find(x=>x.id===id).status,'expired');assert.equal(f.requests.filter(r=>r.url.includes('send')).length,0);});
test('one-click disable stops listener, outgoing work and proactive generation',async t=>{const f=await fixture(t);await f.q.command('qq:disable');assert.equal(f.c.store.data.qq.enabled,false);assert.equal(f.c.store.data.qq.proactive,false);assert.equal(f.q.summary().listening,false);await f.q.receive(f.event(1));assert.equal(f.c.store.data.qqInbox.length,0);await f.q.tick();assert.equal(f.requests.length,1);});
test('interrupted inbox generation and sending recover without generating or sending again',async t=>{const f=await fixture(t,{available:()=>false});await f.q.receive(f.event(1));const id=f.q.enqueue({text:'状态不明'});f.c.change(d=>{d.qqInbox[0].status='generating';d.outbox.find(x=>x.id===id).status='sending';});const c=new Companion(f.args);assert.equal(c.store.data.qqInbox[0].status,'failed');assert.equal(c.store.data.outbox[0].status,'uncertain');});
test('proactive generation defaults off, random interval is 2–6h, and model may skip',async t=>{let count=0;const f=await fixture(t,{generate:async()=>{count++;return '';}});await f.q.tick();assert.equal(count,0);assert.equal(f.q.next(f.now),f.now+2*3600000);f.q.random=()=>1;assert.equal(f.q.next(f.now),f.now+6*3600000);f.c.change(d=>{d.qq.proactive=true;d.proactive.next=f.now-1;});await f.q.tick();assert.equal(count,1);assert.equal(f.c.store.data.outbox.length,0);assert.equal(f.c.store.data.proactive.attempts,1);});
test('proactive attempts are limited to three per Beijing day, including failures',async t=>{let count=0;const f=await fixture(t,{generate:async()=>{count++;throw Error('mock failure');}});f.c.change(d=>d.qq.proactive=true);for(let i=0;i<5;i++){f.c.change(d=>d.proactive.next=f.now-1);await f.q.tick();}assert.equal(count,3);assert.equal(f.c.store.data.proactive.attempts,3);f.setNow(Events.parse('2026-11-02T10:00'));await f.q.tick();assert.equal(count,4);assert.equal(f.c.store.data.proactive.attempts,1);});
test('quiet hours, recent chat, pause and missing API suppress proactive requests',async t=>{let count=0;const f=await fixture(t,{generate:async()=>{count++;return '关心';}});f.c.change(d=>{d.qq.proactive=true;d.proactive.next=1;});f.setNow(Events.parse('2026-11-01T23:01'));await f.q.tick();f.setNow(Events.parse('2026-11-02T07:59'));await f.q.tick();f.setNow(Events.parse('2026-11-02T10:00'));f.c.change(d=>d.proactive.lastChat=f.now-1000);await f.q.tick();f.c.change(d=>d.proactive.lastChat=0);f.q.available=()=>false;await f.q.tick();f.q.available=()=>true;f.q.canGenerate=()=>false;await f.q.tick();assert.equal(count,0);f.q.paused=true;await assert.rejects(f.q.receive(f.event(1)),/暂停/);});
test('offline bridge does not repeatedly generate proactive bodies',async t=>{let count=0;const f=await fixture(t,{generate:async()=>{count++;return '关心';}});f.c.change(d=>{d.qq.proactive=true;d.proactive.next=1;});f.mode.login='offline';for(let i=0;i<3;i++)await f.q.tick();assert.equal(count,0);assert.equal(f.c.store.data.proactive.attempts,0);});
test('proactive drafts are discarded when a new chat arrives or quiet hours begin',async t=>{let done;const f=await fixture(t,{generate:()=>new Promise(r=>done=r)});f.c.change(d=>{d.qq.proactive=true;d.proactive.next=1;});const task=f.q.tick();for(let i=0;i<50&&!done;i++)await delay(5);assert.ok(done);f.c.change(d=>d.proactive.lastChat=f.now);done('迟到的关心');await task;assert.equal(f.c.store.data.outbox.length,0);const id=f.q.enqueue({text:'积压的关心',kind:'proactive'});f.setNow(Events.parse('2026-11-01T23:01'));f.q.connected=true;await f.q.flush();assert.equal(f.c.store.data.outbox.find(x=>x.id===id).status,'expired');});
test('QQ event queue caches one body while offline and does not block desktop reminder',async t=>{const sent=[],f=await fixture(t);f.c.available=()=>true;f.c.deliver=async item=>{if(item.channel==='desktop')sent.push(item);if(item.channel==='qq')f.q.enqueue({id:item.id+':qq',text:item.text,kind:'event',now:f.now});return {status:item.channel==='qq'?'queued':'presented'};};await f.c.command('event:save',{title:'备忘',when:'2026-11-01T10:00',generate:false,channel:'both'});await f.c.tick(f.now);await f.c.tick(f.now);assert.equal(sent.length,1);assert.equal(f.c.store.data.outbox.length,1);assert.equal(f.c.store.data.outbox[0].status,'pending');f.q.connected=true;await f.q.flush();assert.equal(f.c.store.data.outbox[0].status,'sent');await f.c.tick(f.now);assert.equal(Object.values(f.c.store.data.occurrences)[0].channels.qq.status,'done');assert.equal(Object.values(f.c.store.data.occurrences)[0].delivered,true);});
test('enqueue checks the bridge and sends immediately without a periodic tick',async t=>{
  const f=await fixture(t),started=performance.now();
  f.q.enqueue({text:'无需等待定时器'});await idle(f.q);
  assert.equal(f.c.store.data.outbox[0].status,'sent');
  assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,1);
  assert.ok(performance.now()-started<1500,'Local mock send should not wait for a 30-second tick');
});
test('a finished reply is sent while the next model response is still generating',async t=>{
  let busy=false,finishSecond;
  const f=await fixture(t,{available:()=>!busy,canSend:()=>true,chat:async(text,opts)=>{
    busy=true;
    if(opts.id.endsWith(':2'))await new Promise(resolve=>{finishSecond=resolve;});
    busy=false;return {ok:true,id:'answer:'+opts.id,text:'即时回复'};
  }});
  await f.q.receive(f.event(1));await f.q.receive(f.event(2));
  try{
    for(let i=0;i<100&&(!finishSecond||f.c.store.data.outbox[0]?.status!=='sent');i++)await delay(5);
    assert.ok(finishSecond);assert.equal(busy,true);
    assert.equal(f.c.store.data.outbox[0].status,'sent');
    assert.equal(f.c.store.data.qqInbox[1].status,'generating');
  }finally{finishSecond?.();await idle(f.q);}
  assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,2);
});
test('overlapping health checks and flushes share work and do not duplicate a send',async t=>{
  const f=await fixture(t),before=f.requests.filter(r=>r.url==='/get_login_info').length;
  f.q.enqueue({text:'只发送一次'});
  await Promise.all([f.q.health(),f.q.health(),f.q.flush(),f.q.flush(),f.q.tick()]);await idle(f.q);
  assert.equal(f.requests.filter(r=>r.url==='/get_login_info').length,before+1);
  assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,1);
});
test('bridge recovery retries pending work after five seconds, not sixty',async t=>{
  const f=await fixture(t);f.mode.login='offline';f.q.enqueue({text:'恢复后发送'});await idle(f.q);
  const checks=f.requests.filter(r=>r.url==='/get_login_info').length;
  assert.equal(f.c.store.data.outbox[0].status,'pending');
  f.setNow(f.now+4000);await f.q.tick();assert.equal(f.requests.filter(r=>r.url==='/get_login_info').length,checks);
  f.mode.login='654321';f.setNow(f.now+1000);await f.q.tick();await idle(f.q);
  assert.equal(f.c.store.data.outbox[0].status,'sent');
});
test('pause and stop prevent scheduled immediate delivery; resume wakes pending work',async t=>{
  const f=await fixture(t);f.q.paused=true;f.q.enqueue({text:'暂停期间不发'});await idle(f.q);
  assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,0);
  f.q.paused=false;f.q.wake();await idle(f.q);assert.equal(f.c.store.data.outbox[0].status,'sent');
  f.q.enqueue({text:'退出后不发'});f.q.stop();f.c.change(d=>d.qq.enabled=false);await idle(f.q);
  assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,1);
});
test('live queue drains new work enqueued during an in-flight send',async t=>{
  const f=await fixture(t),request=f.q.request.bind(f.q);let finish,started;
  const sending=new Promise(resolve=>{started=resolve;});let count=0;
  f.q.request=async(name,body)=>{
    if(name==='send_private_msg'&&count++===0){started();await new Promise(resolve=>{finish=resolve;});}
    return request(name,body);
  };
  f.q.enqueue({text:'第一条'});await sending;f.q.enqueue({text:'第二条'});finish();await idle(f.q);
  assert.deepEqual(f.c.store.data.outbox.map(r=>r.status),['sent','sent']);
  assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,2);
});
test('uncertain delivery is not retried by immediate wake or the fast scheduler',async t=>{
  const f=await fixture(t);f.mode.send='disconnect';f.q.enqueue({text:'不能自动重发'});await idle(f.q);
  assert.equal(f.c.store.data.outbox[0].status,'uncertain');
  f.mode.send='ok';f.setNow(f.now+5000);f.q.wake();await f.q.tick();await idle(f.q);
  assert.equal(f.requests.filter(r=>r.url==='/send_private_msg').length,1);
});

function manualTimers(){
  const tasks=new Map();let id=0;
  return {tasks,setTimeout(fn,ms){tasks.set(++id,{fn,ms});return id;},clearTimeout(key){tasks.delete(key);},async fire(f){const [key,task]=tasks.entries().next().value;tasks.delete(key);f.setNow(f.now+task.ms);task.fn();await idle(f.q);}};
}
const sentTexts=f=>f.requests.filter(r=>r.url==='/send_private_msg').map(r=>r.body.message[0].data.text);

test('sentence sends use one outbox record, natural delays and FIFO ordering without additional generation',async t=>{
  const timers=manualTimers();let calls=0;
  const f=await fixture(t,{timers,chat:async(_text,opts)=>{calls++;return {ok:true,id:'answer:'+opts.id,text:'今天辛苦了。过来歇会儿吧。'};}});
  await f.q.receive(f.event());await idle(f.q);f.q.enqueue({text:'后来的消息。',kind:'event'});await idle(f.q);
  assert.equal(calls,1);assert.deepEqual(sentTexts(f),['今天辛苦了。']);assert.equal(f.c.store.data.outbox.length,2);
  const row=f.c.store.data.outbox[0];assert.equal(row.partIndex,1);assert.equal(row.parts.length,2);assert.ok(row.parts[0].messageId);assert.equal(row.status,'pending');
  const timer=[...timers.tasks.values()][0];assert.equal(timer.ms,1080);
  await timers.fire(f);assert.deepEqual(sentTexts(f),['今天辛苦了。','过来歇会儿吧。','后来的消息。']);
  assert.equal(f.c.store.data.outbox[0].status,'sent');assert.equal(f.journal.filter(r=>r.id===row.id).length,1);
  assert.equal(f.journal.find(r=>r.id===row.id).text,row.text);assert.equal(timers.tasks.size,0);
});

for(const mode of ['failed','disconnect'])test('partial '+mode+' blocks subsequent replies and reviewed retry resumes only the unsent sentence',async t=>{
  const timers=manualTimers(),f=await fixture(t,{timers});const id=f.q.enqueue({text:'第一句。第二句。'});await idle(f.q);
  f.q.enqueue({text:'后续。'});await idle(f.q);f.mode.send=mode;await timers.fire(f);
  assert.deepEqual(sentTexts(f),['第一句。','第二句。']);assert.equal(f.c.store.data.outbox[0].partIndex,1);
  assert.equal(f.c.store.data.outbox[0].status,mode==='failed'?'failed':'uncertain');
  f.mode.send='ok';f.setNow(f.now+6000);await f.q.tick();await idle(f.q);assert.equal(sentTexts(f).length,2);
  await f.q.command('qq:retry',{id,confirmed:true});await idle(f.q);
  assert.deepEqual(sentTexts(f),['第一句。','第二句。','第二句。','后续。']);assert.equal(f.c.store.data.outbox[0].partIndex,2);
});

test('sentence delay timers cancel on pause, disable and stop and resume from persisted success',async t=>{
  const timers=manualTimers(),f=await fixture(t,{timers});f.q.enqueue({text:'第一句。第二句。第三句。'});await idle(f.q);assert.equal(timers.tasks.size,1);
  f.q.paused=true;assert.equal(timers.tasks.size,0);f.setNow(f.now+10000);await f.q.flush();assert.equal(sentTexts(f).length,1);
  f.q.paused=false;await idle(f.q);assert.deepEqual(sentTexts(f),['第一句。','第二句。']);assert.equal(timers.tasks.size,1);
  await f.q.command('qq:disable');assert.equal(timers.tasks.size,0);f.setNow(f.now+10000);await f.q.tick();assert.equal(sentTexts(f).length,2);
  f.q.stop();assert.equal(timers.tasks.size,0);
});

test('restart preserves sent sentences and treats an interrupted next sentence as uncertain',async t=>{
  const timers=manualTimers(),f=await fixture(t,{timers});f.q.enqueue({text:'第一句。第二句。'});await idle(f.q);f.q.stop();assert.equal(timers.tasks.size,0);
  const c=new Companion(f.args),q=c.qq=new QQRuntime(c,{clock:()=>f.now,timers,onJournal:r=>f.journal.push(r)});t.after(()=>q.stop());
  await q.flush();assert.equal(sentTexts(f).length,1);assert.equal(timers.tasks.size,1);
  f.setNow(f.now+2000);await q.flush();assert.deepEqual(sentTexts(f),['第一句。','第二句。']);assert.equal(c.store.data.outbox[0].status,'sent');
  q.paused=true;q.enqueue({text:'再说一句。还有一句。'});c.change(d=>d.outbox[1].status='sending');q.stop();
  const recovered=new Companion(f.args);assert.equal(recovered.store.data.outbox[1].status,'uncertain');assert.equal(recovered.store.data.outbox[0].partIndex,2);
});

test('legacy pending rows split lazily while sent audit rows and standalone system notices remain intact',async t=>{
  const f=await fixture(t,{timers:manualTimers()});f.q.paused=true;f.q.enqueue({text:'旧的。两句。'});
  f.c.change(d=>{const row=d.outbox[0];delete row.parts;delete row.partIndex;delete row.nextSendAt;d.outbox.push({...row,id:'legacy-sent',status:'sent'});});
  f.q.paused=false;await idle(f.q);assert.deepEqual(sentTexts(f),['旧的。']);assert.equal(f.c.store.data.outbox[0].partIndex,1);assert.equal(f.c.store.data.outbox[1].parts,undefined);
  f.q.paused=true;const id=f.q.enqueue({text:'系统说明。保持整条。',split:false});assert.equal(f.c.store.data.outbox.find(r=>r.id===id).parts.length,1);
});

test('QQ pump splits role speech but preserves a multi-sentence system annotation as one notice',async t=>{
  const timers=manualTimers(),spokenText='谢了。先坐。',notice='图片未处理。稍后重试。';
  const f=await fixture(t,{timers,chat:async()=>({ok:true,id:'with-notice',text:spokenText+'\n\n'+notice,spokenText,notice})});
  await f.q.receive(f.event());await idle(f.q);
  assert.deepEqual(f.c.store.data.outbox[0].parts.map(p=>p.text),['谢了。','先坐。',notice]);
  await timers.fire(f);await timers.fire(f);assert.deepEqual(sentTexts(f),['谢了。','先坐。',notice]);
  assert.equal(f.journal.find(r=>r.id==='with-notice').text,spokenText+'\n\n'+notice);
});

test('proactive plugin gates its own QQ queue while independent replies remain sendable',async t=>{
  const f=await fixture(t);f.q.paused=true;f.c.proactiveManaged=true;f.c.getProactive=()=>null;
  const held=f.q.enqueue({text:'暂停的主动关心',kind:'proactive'}),reply=f.q.enqueue({text:'独立聊天回复',kind:'reply'});f.q.paused=false;await idle(f.q);
  assert.equal(f.c.store.data.outbox.find(row=>row.id===held).status,'pending');assert.equal(f.c.store.data.outbox.find(row=>row.id===reply).status,'sent');assert.equal(f.requests.filter(row=>row.url==='/send_private_msg').length,1);
});
test('managed QQ proactive uses one provider, counts its receipt once and clears on an incoming message',async t=>{
  const f=await fixture(t),{createProactiveRuntime}=require('../dist/runtime/plugins/proactive-runtime.cjs'),service=createProactiveRuntime({clock:()=>f.now,random:()=>0});t.after(()=>service.close());
  f.c.proactiveManaged=true;f.c.getProactive=()=>service;f.c.proactiveModelReady=()=>true;f.c.proactiveBlocked=()=>'';let calls=0;f.c.proactiveGenerate=async()=>{calls++;return '测试关心';};
  f.c.change(d=>{d.proactiveConfig.enabled=true;d.proactiveConfig.channel='qq';d.proactive.next=f.now;});await f.q.tick(f.now);await idle(f.q);
  assert.equal(calls,1);assert.equal(f.c.store.data.proactive.unanswered,1);assert.equal(f.c.store.data.proactive.task.status,'done');
  await f.q.receive(f.event(987));await idle(f.q);assert.equal(f.c.store.data.proactive.unanswered,0);assert.ok(f.c.store.data.proactive.next>f.now);
});
