// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const Store=require('../dist/runtime/companion-store.cjs'),Models=require('../dist/runtime/model-routes.cjs'),Events=require('../dist/runtime/important-events.cjs'),{Companion,createFixtureAI}=require('./fixtures/companion.cts');
const {ProfileDatabase}=require('../dist/runtime/platform/profile-database.cjs');
const safe={isEncryptionAvailable:()=>false};
function root(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-companion-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('database-backed companion data is primary across restart and rolls back on file failure',t=>{
  const dir=root(t),db=new ProfileDatabase(path.join(dir,'desket.db'));db.upsertCharacter({characterId:'character-1',name:'角色',manifest:{}});db.createProfile({profileId:'profile-1',characterId:'character-1',label:'默认档案'});
  const options={database:db,profile:{profileId:'profile-1',characterId:'character-1'}},store=new Store.Store(path.join(dir,'companion.json'),options);
  store.change(data=>{Store.putMemory(data,{text:'用户喜欢茶'});data.events.push(Events.event({title:'初次见面',when:'2026-01-01T12:00'}));});
  assert.equal(JSON.parse(fs.readFileSync(store.file,'utf8')).memories.length,0);assert.equal(db.listMemories('profile-1').length,1);assert.equal(db.listImportantEvents('character','character-1').length,1);
  const stale=JSON.parse(fs.readFileSync(store.file,'utf8')),staleData=Store.defaults();Store.putMemory(staleData,{text:'文件中的旧记忆'});staleData.events.push(Events.event({title:'文件中的旧事件',when:'2026-01-02T12:00'}));stale.memories=staleData.memories;stale.events=staleData.events;fs.writeFileSync(store.file,JSON.stringify(stale));
  const reopened=new Store.Store(store.file,options);assert.equal(reopened.data.memories[0].text,'用户喜欢茶');assert.equal(reopened.data.events[0].title,'初次见面');
  const rename=fs.renameSync;try{fs.renameSync=()=>{throw Error('synthetic companion file failure');};assert.throws(()=>reopened.change(data=>Store.putMemory(data,{text:'第二条'})),/synthetic companion file failure/);}finally{fs.renameSync=rename;}
  assert.equal(db.listMemories('profile-1').length,1);db.close();
});
async function server(t,fn){const requests=[],s=http.createServer(async(req,res)=>{let text='';for await(const data of req)text+=data;const body=JSON.parse(text);requests.push({url:req.url,body,auth:req.headers.authorization});try{const result=await fn(body,req);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));}catch{res.statusCode=500;res.end('{}');}});await listenLoopback(s);t.after(()=>{s.closeAllConnections();s.close();});return {baseUrl:'http://127.0.0.1:'+s.address().port+'/v1',requests};}
const response=x=>({choices:[{message:{content:JSON.stringify(x)}}]});
test('stopped companion drains an uncancellable job without late profile writes or notifications',async t=>{
  let finish,changes=0;const c=new Companion({root:root(t),safe,onChange:()=>changes++});
  c.change(data=>data.automaticMemory=false);const before=fs.readFileSync(c.store.file),revision=c.store.revision;
  const task=c.job('memory',()=>new Promise(resolve=>finish=resolve));const rejected=assert.rejects(task,/取消/);
  c.stop();let drained=false;const pending=c.drain().then(()=>drained=true);await new Promise(resolve=>setImmediate(resolve));assert.equal(drained,false);
  const count=changes;c.change(data=>data.automaticMemory=true);finish([]);await rejected;await pending;
  assert.equal(c.store.revision,revision);assert.deepEqual(fs.readFileSync(c.store.file),before);assert.equal(changes,count);assert.equal(c.pendingJobs.size,0);
  await assert.rejects(c.job('memory',()=>assert.fail('stopped job ran')),/已停止/);
});
test('companion store saves atomically, recovers backup and preserves corrupt originals',t=>{const file=path.join(root(t),'companion.json'),s=new Store.Store(file);s.change(d=>Store.putMemory(d,{text:'我喜欢温水'}));s.change(d=>Store.putMemory(d,{text:'我不喜欢冰水'}));fs.writeFileSync(file,'broken');const recovered=new Store.Store(file);assert.equal(recovered.data.memories.length,1);assert.match(recovered.error,/备份/);assert.equal(fs.readFileSync(file,'utf8'),'broken');recovered.change(d=>d.automaticMemory=false);assert.equal(new Store.Store(file).data.automaticMemory,false);fs.writeFileSync(file,'bad');fs.writeFileSync(file+'.bak','bad');const fatal=new Store.Store(file);assert.equal(fatal.fatal,true);assert.throws(()=>fatal.change(()=>{}));});
test('memory retrieval is relevant and bounded, forgetting prevents re-import',()=>{const d=Store.defaults();for(let i=0;i<8;i++)Store.putMemory(d,{text:'咖啡偏好'+i+'。'.repeat(195),topics:['咖啡']});Store.putMemory(d,{text:'我周末游泳'});const found=Store.retrieve(d,'我的咖啡偏好');assert.ok(found.length<=6);assert.ok(found.reduce((n,m)=>n+m.text.length,0)<=1200);assert.ok(found.every(m=>m.text.startsWith('咖啡')));const m=found[0];Store.forget(d,m.id);assert.equal(Store.putMemory(d,{text:m.text}),null);assert.equal(d.pending.length,0);});
test('capacity evicts lowest weighted non-pinned memory and protects active events',()=>{const d=Store.defaults();for(let i=0;i<1000;i++)Store.putMemory(d,{text:'事项'+i,importance:i===0?1:60,pinned:i===0},1);d.memories[1].importance=1;d.events.push({enabled:true,memoryId:d.memories[1].id});const protectedIds=d.memories.slice(0,2).map(m=>m.id);Store.putMemory(d,{text:'新的重要事项',importance:100},2);assert.equal(d.memories.length,1000);assert.ok(protectedIds.every(id=>d.memories.some(m=>m.id===id)));d.memories.forEach(m=>m.pinned=true);assert.throws(()=>Store.putMemory(d,{text:'不能再放入',pinned:true}),/容量/);});
test('routes reject unsafe URLs and refuse saved keys on changed origins',()=>{for(const baseUrl of ['http://example.com','https://a.test/?key=x','https://user:pass@a.test/'])assert.throws(()=>Models.prepare({baseUrl,enabled:true,model:'x'}));assert.throws(()=>Models.prepare({baseUrl:'https://new.test',model:'x',enabled:true},{baseUrl:'https://old.test'},'secret'),/重新输入/);assert.equal(Models.prepare({baseUrl:'https://new.test',enabled:true,model:'x',clearKey:true},{baseUrl:'https://old.test'},'secret').key,'');assert.equal(Models.endpoint({provider:'jev',baseUrl:'https://api.typesafe.ai/v1'}),'https://api.typesafe.ai/v1/systemone');});
test('Jev uses official SystemOne Choice protocol, confidence fallback, no invented dialogue',async t=>{let invalid=false;const mock=await server(t,body=>{assert.equal(body.model,'jev-latest');assert.equal(body.messages,undefined);const answers={};for(const key of Object.keys(body.questions))answers[key]={type:'choice',choice:key.startsWith('emotion')?'concern':key.startsWith('tail')?'concern':'activity',confidence:key==='emotion_1'?0.2:1};if(invalid)delete answers.emotion_0;return {answers};});const config={...mock,provider:'jev',model:'jev-latest',enabled:true},text='小心脚下。不是不高兴。';const result=await Models.presentation(config,'secret',text,'',undefined);assert.equal(mock.requests[0].url,'/v1/systemone');assert.equal(mock.requests[0].auth,'Bearer secret');assert.equal(result[0].emotion,'concern');assert.equal(result[1].emotion,'shy');assert.equal(result[0].sweat,'none');assert.equal(result.at(-1).end,text.length);invalid=true;await assert.rejects(Models.presentation(config,'',text,''),/完整/);});
test('chat presentation rejects changed spans and unauthorized labels',async t=>{const mock=await server(t,()=>response({segments:[{start:0,end:1,emotion:'unknown',sweat:'none',tail:'calm'}]}));await assert.rejects(Models.presentation({...mock,provider:'chat',model:'x',enabled:true},'','不错。',''));});
test('memory extraction accepts only evidenced user sources, never assistant source IDs',async t=>{const mock=await server(t,body=>{const data=JSON.parse(body.messages[1].content);assert.equal(data.messages.length,1);return response({memories:[{text:'用户喜欢温水',sourceId:'user-1',quote:'喜欢温水',importance:60},{text:'虚构记忆',sourceId:'assistant',quote:'温水'},{text:'无证据',sourceId:'user-1',quote:'出生于火星'}]});});const items=await Models.extract({...mock,model:'x'},'',[{id:'user-1',text:'我喜欢温水',time:Date.now()}]);assert.equal(items.length,1);assert.equal(items[0].text,'用户喜欢温水');});
test('six successful rounds trigger exactly one batch; explicit remember is immediate',async t=>{const mock=await server(t,body=>{const rows=JSON.parse(body.messages[1].content).messages;return response({memories:rows.map(r=>({text:r.text,sourceId:r.id,quote:r.text,importance:70}))});});const c=new Companion({root:root(t),safe});await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});await c.command('memory:settings',{allowOnline:true});for(let i=0;i<5;i++)c.afterChat({id:'u'+i,text:'我喜欢温水'+i,time:Date.now()},{id:'a'+i,text:'哦。'});assert.equal(mock.requests.length,0);c.afterChat({id:'u5',text:'我喜欢温水5',time:Date.now()},{id:'a5',text:'哦。'});for(let i=0;i<100&&(c.jobs.has('memory')||!mock.requests.length);i++)await new Promise(r=>setTimeout(r,10));assert.equal(mock.requests.length,1);assert.equal(c.store.data.pending.length,0);assert.equal(c.store.data.memories.length,6);await c.command('memory:remember',{text:'我的生日在六月。'});assert.equal(mock.requests.length,2);assert.equal(c.store.data.memories.at(-1).pinned,true);assert.equal(c.store.data.pending.length,0);});
test('memory cancellation prevents stale application and does not consume pending rounds',async t=>{const mock=await server(t,async body=>{await new Promise(r=>setTimeout(r,80));const r=JSON.parse(body.messages[1].content).messages[0];return response({memories:[{text:r.text,sourceId:r.id,quote:r.text}]});});const c=new Companion({root:root(t),safe});await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});await c.command('memory:settings',{allowOnline:true});c.change(d=>d.pending.push({id:'u',text:'我爱游泳',time:Date.now()}));const task=c.extract();c.cancel('memory');await assert.rejects(task);assert.equal(c.store.data.memories.length,0);assert.equal(c.store.data.pending.length,1);assert.equal(c.store.data.memoryPaused,true);});
test('model date suggestions remain unconfirmed and cannot remind',async t=>{const mock=await server(t,body=>{const r=JSON.parse(body.messages[1].content).messages[0];return response({memories:[{text:r.text,sourceId:r.id,quote:r.text,event:{title:'生日',when:'2026-11-01T09:00',annual:true}}]});});const c=new Companion({root:root(t),safe});await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});await c.command('memory:settings',{allowOnline:true});await c.command('memory:remember',{text:'我的生日是11月1日。'});const e=c.store.data.events[0];assert.equal(e.confirmed,false);assert.equal(e.enabled,false);assert.equal(Events.occurrence(e),null);});
test('events validate calendar dates, handle leap years and quiet hours',()=>{assert.throws(()=>Events.parse('2026-02-29T09:00'));assert.throws(()=>Events.event({title:'x',when:'2026-11-01T09:00',advanceHours:'abc'}));const e=Events.event({title:'生日',when:'2024-02-29T09:00',annual:true});assert.equal(Events.occurrence(e,Events.parse('2026-10-30T10:00')),Events.parse('2028-02-29T09:00'));assert.equal(Events.quiet(Events.parse('2026-10-30T23:00')),true);assert.equal(Events.quiet(Events.parse('2026-10-30T08:00')),false);});
test('event preparation is cached, delivery restart-safe, edits invalidate cache',async t=>{const dir=root(t),sent=[];let calls=0;const now=Events.parse('2026-11-01T09:00'),args={root:dir,safe,reply:async()=>{calls++;return '生日快乐。';},deliver:async x=>sent.push(x)};const c=new Companion(args);await c.command('event:save',{title:'生日',when:'2026-11-01T09:00'});await c.tick(now-23*3600000);await c.tick(now-22*3600000);assert.equal(calls,1);assert.equal(sent.length,0);await c.tick(now);await c.tick(now+1);assert.equal(sent.length,1);const restored=new Companion(args);await restored.tick(now+2);assert.equal(sent.length,1);await restored.command('event:save',{...restored.store.data.events[0],title:'修改后的生日'});assert.equal(Object.keys(restored.store.data.occurrences).length,0);});
test('disabled API still delivers local memo; expired events and sleep do not run',async t=>{const sent=[],c=new Companion({root:root(t),safe,available:()=>false,reply:async()=>{throw Error('未配置接口');},deliver:async x=>sent.push(x)}),now=Events.parse('2026-11-01T09:00');await c.command('event:save',{title:'喝水',when:'2026-11-01T09:00'});await c.tick(now);assert.equal(sent.length,0);c.available=()=>true;await c.tick(now);assert.equal(sent[0].text,'备忘：喝水');await c.command('event:save',{title:'过期',when:'2026-10-01T09:00'});await c.tick(now);assert.equal(sent.length,1);});
test('changing event during generation discards stale blessing',async t=>{let finish;const sent=[],c=new Companion({root:root(t),safe,reply:()=>new Promise(r=>finish=r),deliver:async x=>sent.push(x)}),now=Events.parse('2026-11-01T09:00');await c.command('event:save',{title:'旧',when:'2026-11-01T09:00'});const task=c.tick(now);await c.command('event:delete',{id:c.store.data.events[0].id});finish('不应显示');await task;assert.equal(sent.length,0);assert.equal(Object.keys(c.store.data.occurrences).length,0);});
test('encrypted secrets never appear in companion view or plain store',async t=>{const dir=root(t),safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from('encrypted:'+Buffer.from(s).toString('base64')),decryptString:b=>Buffer.from(b.toString().slice(10),'base64').toString()};const c=new Companion({root:dir,safe});await c.command('route:save',{role:'presentation',provider:'jev',baseUrl:'https://api.typesafe.ai/v1',model:'jev-latest',apiKey:'private-test-secret',enabled:false});assert.equal(c.view().routes.presentation.hasKey,true);assert.equal(JSON.stringify(c.view()).includes('private-test-secret'),false);assert.equal(fs.readFileSync(path.join(dir,'companion.json'),'utf8').includes('private-test-secret'),false);assert.equal(new Companion({root:dir,safe}).secrets.get('presentation'),'private-test-secret');});
test('uncertain event delivery is visible and never blindly retried on restart',async t=>{const dir=root(t);let sends=0;const args={root:dir,safe,deliver:async()=>{sends++;throw Error('send interrupted');}},c=new Companion(args),now=Events.parse('2026-11-01T09:00');await c.command('event:save',{title:'备忘',when:'2026-11-01T09:00',generate:false});await c.tick(now);assert.equal(Object.values(c.store.data.occurrences)[0].delivery,'uncertain');assert.notEqual(Object.values(c.store.data.occurrences)[0].delivered,true);await new Companion(args).tick(now+1000);assert.equal(sends,1);});
test('auxiliary transport times out without retry and rejects oversized data',async t=>{const mock=await server(t,async()=>{await new Promise(r=>setTimeout(r,80));return {private:'x'.repeat(270000)};});await assert.rejects(Models.request(mock.baseUrl,{key:'secret',body:{},timeoutMs:10}),/超时/);await assert.rejects(Models.request(mock.baseUrl,{body:{},timeoutMs:1000}),/过大/);assert.ok(mock.requests.length<=2);});
test('only retrieved memories enter the dialogue request, not the entire database',async t=>{const mock=await server(t,()=>({choices:[{message:{content:'哦，记着呢。'}}]})),c=new Companion({root:root(t),safe});await c.command('memory:save',{text:'用户喜欢喝温水'});await c.command('memory:save',{text:'用户周末游泳'});await c.command('memory:save',{id:c.store.data.memories.find(m=>m.text==='用户周末游泳').id,pinned:false});await createFixtureAI(c.mood).reply({config:{baseUrl:mock.baseUrl,model:'x',memories:c.memories('喝温水')},text:'我想喝温水',stats:{settings:{pose:'standing',outfit:'default'},story:{}}});const system=mock.requests[0].body.messages.filter(m=>m.role==='system').map(m=>m.content).join('');assert.ok(system.includes('用户喜欢喝温水'));assert.equal(system.includes('用户周末游泳'),false);});

test('batch of three enqueues in order once with single mentions increment and 4+3 sends one batch of six',async t=>{
  const mock=await server(t,body=>{const rows=JSON.parse(body.messages[1].content).messages;return response({memories:rows.map(r=>({text:r.text,sourceId:r.id,quote:r.text,importance:70}))});});
  const c=new Companion({root:root(t),safe});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});
  await c.command('memory:settings',{allowOnline:true});
  await c.command('memory:save',{text:'港口有小猫'});
  const cat=c.store.data.memories[0];
  const beforeMentions=cat.mentions;
  const origin={sessionId:'s1',timelineId:'t1',timelineOrder:1,startedAt:100};
  const firstBatch=[
    {id:'u1',text:'港口捡猫',time:101,origin},
    {id:'u2',text:'白色的',time:102,origin},
    {id:'u3',text:'给小猫取名雪球',time:103,origin},
  ];
  c.afterChat(firstBatch[2],{id:'a1',text:'好可爱。'},firstBatch[2].text,true,false,firstBatch);
  assert.deepEqual(c.store.data.pending,firstBatch);
  assert.equal(c.store.data.memories[0].mentions,beforeMentions+1);
  assert.equal(mock.requests.length,0);
  c.afterChat({id:'u4',text:'第四条消息',time:104,origin},{id:'a2',text:'嗯。'},'',true,false);
  assert.equal(c.store.data.pending.length,4);
  const secondBatch=[
    {id:'u5',text:'第五条消息',time:105,origin},
    {id:'u6',text:'第六条消息',time:106,origin},
    {id:'u7',text:'第七条消息',time:107,origin},
  ];
  c.afterChat(secondBatch[2],{id:'a3',text:'收到。'},'',true,false,secondBatch);
  for(let i=0;i<100&&(c.jobs.has('memory')||!mock.requests.length);i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(mock.requests.length,1);
  const sentIds=JSON.parse(mock.requests[0].body.messages[1].content).messages.map(row=>row.id);
  assert.deepEqual(sentIds,['u1','u2','u3','u4','u5','u6']);
  assert.deepEqual(c.store.data.pending.map(row=>row.id),['u7']);
  // Late duplicate callback after extraction cleared pending must not re-enqueue or re-trigger.
  c.afterChat(firstBatch[2],{id:'a1',text:'好可爱。'},'',true,false,firstBatch);
  assert.deepEqual(c.store.data.pending.map(row=>row.id),['u7']);
  assert.equal(mock.requests.length,1);
});

test('fallback, media and duplicate callbacks cannot trigger extraction for an existing backlog',async t=>{
  const mock=await server(t,()=>response({memories:[]}));
  const c=new Companion({root:root(t),safe});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});
  await c.command('memory:settings',{allowOnline:true});
  const origin={sessionId:'s1',timelineId:'t1',timelineOrder:1,startedAt:100};
  c.change(d=>{for(let i=0;i<6;i++)d.pending.push({id:'b'+i,text:'积压'+i,time:i+1,origin});});
  c.afterChat({id:'fb',text:'回退轮',time:10,origin},{id:'a1',text:'x'},'',false,false,[]);
  c.afterChat({id:'dup',text:'积压0',time:1,origin},{id:'a2',text:'y'},'',true,false,[{id:'b0',text:'积压0',time:1,origin}]);
  await new Promise(r=>setTimeout(r,30));
  assert.equal(mock.requests.length,0);
  assert.equal(c.store.data.pending.length,6);
  // 60-item limit refuses partial commit for a batch.
  c.change(d=>{while(d.pending.length<59)d.pending.push({id:'p'+d.pending.length,text:'pad',time:20,origin});});
  c.afterChat({id:'ov2',text:'超限2',time:22,origin},{id:'a3',text:'z'},'',true,false,[{id:'ov1',text:'超限1',time:21,origin},{id:'ov2',text:'超限2',time:22,origin}]);
  assert.equal(c.store.data.memoryPaused,true);
  assert.equal(c.store.data.pending.length,59);
  assert.equal(mock.requests.length,0);
});

test('session-capable companion batches strictly by sessionId and timelineId across reopen without leaking metadata',async t=>{
  const mock=await server(t,_body=>{
    const parsed=JSON.parse(body.messages[1].content);
    for(const row of parsed.messages){
      assert.equal(row.sessionId,undefined);
      assert.equal(row.origin,undefined);
      assert.equal(row.timelineId,undefined);
      assert.equal(row.timelineOrder,undefined);
      assert.equal(row.title,undefined);
    }
    return response({memories:parsed.messages.map(r=>({text:r.text,sourceId:r.id,quote:r.text,importance:60}))});
  });
  const dir=root(t);
  const sessionA={id:'sA',timelineId:'t1',timelineOrder:1,createdAt:100,memoryPolicy:'timeline'};
  const originA={sessionId:'sA',timelineId:'t1',timelineOrder:1,startedAt:100};
  const originB={sessionId:'sB',timelineId:'t1',timelineOrder:2,startedAt:200};
  const c=new Companion({root:dir,safe,memorySession:()=>sessionA});
  t.after(async()=>{c.stop();await c.drain();});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});
  await c.command('memory:settings',{allowOnline:true});

  // Interleave A and B (same timelineId, adjacent timelineOrder): 3 rows each -> total 6 triggers one batch for A only.
  const rows=[
    {id:'dup1',text:'喜欢温水A1',time:300,origin:originA},
    {id:'dup1',text:'喜欢红茶B1',time:100,origin:originB},
    {id:'a2',text:'喜欢散步A2',time:100,origin:originA},
    {id:'b2',text:'喜欢画画B2',time:110,origin:originB},
    {id:'a3',text:'喜欢猫A3',time:200,origin:originA},
  ];
  for(const row of rows)c.afterChat(row,{id:'reply-'+row.id,text:'嗯'},'',true,false);
  assert.equal(mock.requests.length,0);
  assert.equal(c.summary().pendingCount,5);
  assert.equal(c.view().pendingCount,5);
  assert.equal(c.view().pending,undefined);

  c.afterChat({id:'b3',text:'喜欢海B3',time:120,origin:originB},{id:'reply-b3',text:'嗯'},'',true,false);
  for(let i=0;i<100&&(c.jobs.has('memory')||!mock.requests.length);i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(mock.requests.length,1);
  assert.deepEqual(JSON.parse(mock.requests[0].body.messages[1].content).messages.map(r=>r.id),['dup1','a2','a3']);
  // B's same-ID row ('dup1') and other B rows remain untouched; no recursive second request.
  assert.deepEqual(c.store.data.pending.map(r=>[r.id,r.origin.sessionId]),[['dup1','sB'],['b2','sB'],['b3','sB']]);
  assert.equal(c.summary().pendingCount,3);

  // Reopen with session capability and manually process one batch -> sends only B's 3 rows.
  c.stop();await c.drain();
  const reopened=new Companion({root:dir,safe,memorySession:()=>sessionA});
  t.after(async()=>{reopened.stop();await reopened.drain();});
  assert.equal(reopened.summary().pendingCount,3);
  await reopened.command('memory:retry');
  assert.equal(mock.requests.length,2);
  assert.deepEqual(JSON.parse(mock.requests[1].body.messages[1].content).messages.map(r=>r.id),['dup1','b2','b3']);
  assert.equal(reopened.summary().pendingCount,0);
});

test('session-capable companion isolates historical rows without origin and never fabricates active session origin',async t=>{
  const mock=await server(t,_body=>{
    const rows=JSON.parse(body.messages[1].content).messages;
    return response({memories:rows.map(r=>({text:r.text,sourceId:r.id,quote:r.text}))});
  });
  const sessionActive={id:'active-s',timelineId:'t1',timelineOrder:1,createdAt:100,memoryPolicy:'timeline'};
  const c=new Companion({root:root(t),safe,memorySession:()=>sessionActive});
  t.after(async()=>{c.stop();await c.drain();});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});
  await c.command('memory:settings',{allowOnline:true});
  c.change(d=>{
    d.pending=[
      {id:'legacy1',text:'历史无来源消息一',time:1},
      {id:'legacy2',text:'历史无来源消息二',time:2},
    ];
  });
  await c.extract();
  assert.equal(mock.requests.length,1);
  assert.deepEqual(JSON.parse(mock.requests[0].body.messages[1].content).messages.map(r=>r.id),['legacy1']);
  assert.equal(c.store.data.memories.length,1);
  assert.equal(c.store.data.memories[0].origin,undefined);
  assert.deepEqual(c.store.data.pending.map(r=>r.id),['legacy2']);
});

test('MEM-03: mock route enforces finish_reason length rejection, decision table, issue isolation, and discard',async t=>{
  let mode='length-empty';
  const mock=await server(t,body=>{
    const rows=JSON.parse(body.messages[1].content).messages;
    if(mode==='length-empty')return {choices:[{finish_reason:'length',message:{content:JSON.stringify({memories:[]})}}]};
    if(mode==='compat-empty')return {choices:[{message:{content:JSON.stringify({memories:[]})}}]};
    if(mode==='mixed-unknown')return response({memories:[{sourceId:rows[0].id,text:rows[0].text,quote:rows[0].text},{sourceId:'assistant',text:'伪造',quote:'x'}]});
    if(mode==='partial-reversed'){
      const [a,b,c]=rows;
      return response({memories:[
        {sourceId:c.id,text:'用户喜欢红茶',quote:'喜欢红茶'},
        {sourceId:b.id,text:'用户养了猫',quote:'养了猫'},
        {sourceId:b.id,text:'坏日程',quote:'养了猫',event:{title:'坏',when:'2026-02-30T09:00'}},
        {sourceId:a.id,text:'用户喜欢温水',quote:'喜欢温水'},
        {sourceId:a.id,text:'用户喜欢温水',quote:'喜欢温水'},
      ]});
    }
    if(mode==='invalid-all')return response({memories:[{sourceId:rows[0].id,text:rows[0].text,quote:'不在原文'}]});
    if(mode==='retry-b-ok')return response({memories:[{sourceId:rows[0].id,text:'用户养了猫',quote:'养了猫'}]});
    return response({memories:[]});
  });
  const dir=root(t);
  const sessionA={id:'sA',timelineId:'t1',timelineOrder:1,createdAt:100,memoryPolicy:'timeline'};
  const originA={sessionId:'sA',timelineId:'t1',timelineOrder:1,startedAt:100};
  const originB={sessionId:'sB',timelineId:'t1',timelineOrder:2,startedAt:200};
  const c=new Companion({root:dir,safe,memorySession:()=>sessionA});
  t.after(async()=>{c.stop();await c.drain();});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});
  await c.command('memory:settings',{allowOnline:true});

  // 1. finish_reason=length with valid empty array -> rejected, zero consume, marked truncated, NOT global pause.
  c.change(d=>{d.pending=[{id:'u1',text:'我喜欢温水',time:1,origin:originA}];});
  await assert.rejects(c.extract(),e=>e.code==='truncated');
  assert.equal(c.store.data.pending.length,1);
  assert.equal(c.store.data.pending[0].issue,'truncated');
  assert.equal(c.store.data.memoryPaused,false);
  assert.equal(c.summary().issueCount,1);

  // 2. Same valid empty array WITHOUT finish_reason -> succeeds, consumes batch, zero memories.
  mode='compat-empty';
  await c.command('memory:retry');
  assert.equal(c.store.data.pending.length,0);
  assert.equal(c.store.data.memories.length,0);
  assert.equal(c.summary().issueCount,0);

  // 3. Mixed unknown ID -> entire batch zero write, zero consume, marked invalid-source, does NOT block B.
  mode='mixed-unknown';
  c.change(d=>{d.pending=[{id:'a1',text:'我喜欢温水',time:1,origin:originA}];});
  await c.extract();
  assert.equal(c.store.data.memories.length,0);
  assert.equal(c.store.data.pending[0].issue,'invalid-source');
  assert.equal(c.store.data.memoryPaused,false);

  // Session B auto-processes normally even while A has an issue row.
  mode='compat-empty';
  for(let i=0;i<6;i++)c.afterChat({id:'b'+i,text:'B'+i,time:10+i,origin:originB},{id:'rb'+i,text:'嗯'},'',true,false);
  for(let i=0;i<100&&(c.jobs.has('memory')||mock.requests.length<4);i++)await new Promise(r=>setTimeout(r,10));
  assert.deepEqual(c.store.data.pending.map(r=>[r.id,r.issue]),[['a1','invalid-source']]);

  // 4. Partial reversed with duplicate A and bad event on B; D unmentioned completes.
  mode='partial-reversed';
  c.change(d=>{
    d.pending=[
      {id:'a',text:'我喜欢温水',time:1,origin:originA},
      {id:'b',text:'我养了猫',time:2,origin:originA},
      {id:'c',text:'我喜欢红茶',time:3,origin:originA},
      {id:'d',text:'天气不错',time:4,origin:originA},
    ];
  });
  await c.extract();
  assert.deepEqual(c.store.data.memories.map(m=>m.text),['用户喜欢温水','用户喜欢红茶']);
  assert.equal(c.store.data.memories[0].mentions,0);
  assert.deepEqual(c.store.data.pending.map(r=>[r.id,r.issue]),[['b','invalid-event']]);

  // Reopen preserves issue state and retrying B does not alter A/C.
  c.stop();await c.drain();
  const reopened=new Companion({root:dir,safe,memorySession:()=>sessionA});
  t.after(async()=>{reopened.stop();await reopened.drain();});
  assert.equal(reopened.summary().issueCount,1);
  const beforeAC=JSON.stringify(reopened.store.data.memories);
  mode='retry-b-ok';
  await reopened.command('memory:retry');
  assert.equal(reopened.store.data.pending.length,0);
  assert.deepEqual(reopened.store.data.memories.slice(0,2),JSON.parse(beforeAC));
  assert.equal(reopened.store.data.memories[2].text,'用户养了猫');

  // 5. Invalid-all retains whole batch and discard removes only frozen issue rows.
  mode='invalid-all';
  reopened.change(d=>{d.pending=[{id:'x1',text:'不会匹配',time:1,origin:originA},{id:'x2',text:'正常留着',time:2,origin:originB}];});
  await reopened.extract();
  assert.equal(reopened.summary().issueCount,1);
  assert.equal(reopened.summary().normalPendingCount,1);
  const v=reopened.view();
  await reopened.command('memory:discard-issues',{memoryOwner:v.memoryOwner,memoryContext:v.memoryContext,revision:v.revision,snapshotHash:v.issueBatch.snapshotHash});
  assert.deepEqual(reopened.store.data.pending.map(r=>r.id),['x2']);
  assert.equal(reopened.summary().issueCount,0);
});

test('MEM-03: explicit remember never pauses auto queue and reports empty/invalid status accurately',async t=>{
  let mode='empty';
  const mock=await server(t,_body=>{
    if(mode==='empty')return {choices:[{message:{content:JSON.stringify({memories:[]})}}]};
    if(mode==='fail')throw Error('boom');
    return response({memories:[{sourceId:'wrong',text:'坏',quote:'坏'}]});
  });
  const c=new Companion({root:root(t),safe});
  t.after(async()=>{c.stop();await c.drain();});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});
  await c.command('memory:settings',{allowOnline:true});
  c.change(d=>{d.pending=[{id:'q1',text:'队列消息',time:1}];});

  const emptyRes=await c.command('memory:remember',{text:'今天天气一般',sourceId:'s1'});
  assert.equal(emptyRes.rememberResult.status,'empty');
  assert.equal(c.store.data.pending.length,1);
  assert.equal(c.store.data.memoryPaused,false);

  mode='bad';
  const badRes=await c.command('memory:remember',{text:'今天天气一般',sourceId:'s2'});
  assert.equal(badRes.rememberResult.status,'unattributable');
  assert.equal(c.store.data.pending.length,1);
  assert.equal(c.store.data.memoryPaused,false);

  mode='fail';
  await assert.rejects(c.command('memory:remember',{text:'网络测试',sourceId:'s3'}));
  assert.equal(c.store.data.pending.length,1);
  assert.equal(c.store.data.memoryPaused,false);
});

test('MEM-03: persistence failure during extraction apply does not advance lastMemoryId',async t=>{
  const mock=await server(t,body=>{
    const row=JSON.parse(body.messages[1].content).messages[0];
    return response({memories:[{sourceId:row.id,text:'不应提前更新',quote:row.text}]});
  });
  const c=new Companion({root:root(t),safe});
  t.after(async()=>{c.stop();await c.drain();});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'x',enabled:true});
  await c.command('memory:settings',{allowOnline:true});
  c.change(d=>{d.pending=[{id:'u1',text:'测试存盘失败',time:1}];});
  const origChange=c.store.change.bind(c.store);
  c.store.change=fn=>{const draft=structuredClone(c.store.data);fn(draft);throw Error('disk full');};
  try{
    await assert.rejects(c.extract(),/disk full/);
  }finally{
    c.store.change=origChange;
  }
  assert.equal(c.lastMemoryId,undefined);
  assert.equal(c.store.data.memories.length,0);
  assert.equal(c.store.data.pending.length,1);
});

test('MEM-04: end-to-end mock route guards negation flip, review recall isolation, reopen, explicit sensitive remember and manual confirm/edit/reject',async t=>{
  let mode='truncated-neg';
  const mock=await server(t,body=>{
    if(body.model==='dialogue-test'){
      return {choices:[{message:{content:'收到。'}}]};
    }
    const rows=JSON.parse(body.messages[1].content).messages;
    if(mode==='truncated-neg'){
      return response({memories:[{sourceId:rows[0].id,text:'用户喜欢咖啡',quote:'喜欢咖啡'}]});
    }
    if(mode==='polarity-conflict'){
      return response({memories:[{sourceId:rows[0].id,text:'用户喜欢咖啡',quote:rows[0].text}]});
    }
    if(mode==='review-hearsay'){
      return response({memories:[{sourceId:rows[0].id,text:'用户喜欢咖啡',quote:'喜欢咖啡'}]});
    }
    if(mode==='sensitive-explicit'){
      return response({memories:[{sourceId:rows[0].id,text:'用户对花生过敏',quote:rows[0].text}]});
    }
    if(mode==='same-source-conflict'){
      return response({memories:[
        {sourceId:rows[0].id,text:'用户喜欢咖啡',quote:'喜欢咖啡'},
        {sourceId:rows[0].id,text:'用户不喜欢咖啡',quote:'喜欢咖啡'},
      ]});
    }
    if(mode==='older-retry'){
      return response({memories:[{sourceId:rows[0].id,text:rows[0].text,quote:rows[0].text}]});
    }
    return response({memories:[]});
  });

  const dir=root(t);
  const sessionA={id:'sA',timelineId:'t1',timelineOrder:1,createdAt:1,memoryPolicy:'timeline'};
  const originA={sessionId:'sA',timelineId:'t1',timelineOrder:1,startedAt:1};
  const c=new Companion({root:dir,safe,memorySession:()=>sessionA});
  t.after(async()=>{c.stop();await c.drain();});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:mock.baseUrl,model:'memory-test',enabled:true});
  await c.command('memory:settings',{allowOnline:true});

  // 1. Truncated negation -> INVALID, zero write, pending kept with issue=invalid-quote.
  c.change(d=>{d.pending=[{id:'n1',text:'我不喜欢咖啡',time:10,origin:originA}];});
  await c.extract();
  assert.equal(c.store.data.memories.length,0);
  assert.equal(c.store.data.pending[0].issue,'invalid-quote');

  // 2. Full sentence opposite polarity -> CONFLICT, zero write, pending kept with issue=conflict.
  mode='polarity-conflict';
  c.change(d=>{d.pending=[{id:'n2',text:'我不喜欢咖啡',time:20,origin:originA}];});
  await c.extract();
  assert.equal(c.store.data.memories.length,0);
  assert.equal(c.store.data.pending[0].issue,'conflict');

  // 3. Same-source contradictory conclusions -> CONFLICT, zero write.
  mode='same-source-conflict';
  c.change(d=>{d.pending=[{id:'n3',text:'我喜欢咖啡',time:30,origin:originA}];});
  await c.extract();
  assert.equal(c.store.data.memories.length,0);
  assert.equal(c.store.data.pending[0].issue,'conflict');

  // 4. Hearsay -> saved as review, invisible across reopen and excluded from next dialogue request.
  mode='review-hearsay';
  c.change(d=>{d.pending=[{id:'r1',text:'朋友说我喜欢咖啡',time:40,origin:originA}];});
  await c.extract();
  assert.equal(c.store.data.memories.length,1);
  assert.equal(c.store.data.memories[0].review,true);

  // Explicit sensitive remember stays review (cannot borrow explicit/pinned to become confirmed).
  mode='sensitive-explicit';
  const sensRes=await c.command('memory:remember',{text:'我对花生过敏',sourceId:'sens1'});
  assert.equal(sensRes.rememberResult.status,'review');
  const peanut=c.store.data.memories.find(m=>m.text.includes('花生'))!;
  assert.equal(peanut.review,true);
  assert.equal(peanut.confirmed,undefined);
  assert.equal(peanut.pinned,false);

  // Reopen and verify neither review item enters recall or the next dialogue request.
  c.stop();await c.drain();
  const reopened=new Companion({root:dir,safe,memorySession:()=>sessionA});
  t.after(async()=>{reopened.stop();await reopened.drain();});
  assert.deepEqual(reopened.memories('咖啡 花生'),[]);
  await createFixtureAI(reopened.mood).reply({
    config:{baseUrl:mock.baseUrl,model:'dialogue-test',memories:reopened.memories('咖啡 花生')},
    text:'我想喝咖啡吃花生',
    stats:{settings:{pose:'standing',outfit:'default'},story:{}},
  });
  const dialogueReq=mock.requests.at(-1).body;
  const systemText=dialogueReq.messages.filter(m=>m.role==='system').map(m=>m.content).join('');
  assert.equal(systemText.includes('用户喜欢咖啡'),false);
  assert.equal(systemText.includes('花生过敏'),false);

  // Manual pin does NOT confirm; edit/confirm DOES confirm; reject removes review without touching formal memory.
  const coffeeRev=reopened.store.data.memories.find(m=>m.text==='用户喜欢咖啡')!;
  await reopened.command('memory:save',{id:coffeeRev.id,pinned:true});
  assert.equal(reopened.store.data.memories.find(m=>m.id===coffeeRev.id).review,true);
  assert.deepEqual(reopened.memories('咖啡'),[]);
  await reopened.command('memory:save',{id:coffeeRev.id,text:'朋友提到用户喜欢咖啡'});
  assert.equal(reopened.memories('咖啡').length,1);
  const peanutRev=reopened.store.data.memories.find(m=>m.text.includes('花生'))!;
  await reopened.command('memory:delete',{id:peanutRev.id});
  assert.equal(reopened.memories('咖啡').length,1);

  // Old message retry cannot revoke newer correction "叫我小周".
  mode='older-retry';
  reopened.change(d=>{d.pending=[{id:'a2',text:'叫我小周',time:200,origin:originA}];});
  await reopened.extract();
  reopened.change(d=>{d.pending=[{id:'a1',text:'叫我小林',time:100,origin:originA}];});
  await reopened.extract();
  const addressRecall=reopened.memories('叫我').map(m=>m.text);
  assert.equal(addressRecall.includes('叫我小周'),true);
  assert.equal(addressRecall.includes('叫我小林'),false);
  const lin=reopened.store.data.memories.find(m=>m.text==='叫我小林')!;
  assert.equal(lin.review,true);
  assert.equal(lin.supersedes,undefined);
});

test('MEM-05: desktop validation, overflow refs under 8 MiB, SQLite >200-row backfill, partial read failure, localCommand and view stripping',async t=>{
  const V=require('../dist/runtime/validation.cjs');
  const StoreMod=require('../dist/runtime/companion-store.cjs');
  const {ProfileDatabase}=require('../dist/runtime/platform/profile-database.cjs');
  const {SessionStore}=require('../dist/runtime/session-store.cjs');
  const {createSettings}=require('../dist/runtime/role-settings.cjs');
  const dir=await root(t);

  // 1. Validation: old save without pendingRefs/sourceTime passes; pendingRef with text is rejected; memory with sourceTime passes.
  const oldCompanion=StoreMod.defaults();
  delete oldCompanion.pendingRefs;
  delete oldCompanion.pendingUncollected;
  assert.equal(V.is('companion',oldCompanion),true);
  assert.equal(V.is('memory',{id:'m1',text:'t',topics:[],sources:[],importance:50,updated:1,mentions:0,sourceTime:123}),true);
  assert.equal(V.is('pendingRef',{id:'r1',time:1,origin:{sessionId:'s1',timelineId:'t1',timelineOrder:1,startedAt:1},text:'forbidden'}),false);

  // 2. Real SQLite >200-row backfill, 59+3 / 60+1, byte-size measurement at 60×2000 CJK + 60 refs, view stripping.
  const database=new ProfileDatabase(path.join(dir,'desket.db'));
  try{
  const profile={profileId:'p-mem05',characterId:'test.role',name:'测试角色'};
  const sessions=new SessionStore(database,profile);
  const s1=sessions.active();
  const origin={sessionId:s1.id,timelineId:s1.timelineId,timelineOrder:s1.timelineOrder,startedAt:s1.createdAt};
  const overflowMsgs=[
    {id:'ov-1',role:'user',text:'溢出消息一',time:1001},
    {id:'ov-2',role:'user',text:'溢出消息二',time:1002},
    {id:'ov-3',role:'user',text:'溢出消息三',time:1003},
    {id:'ov-4',role:'user',text:'溢出消息四',time:1004},
    {id:'ov-bad',role:'user',text:'坏替换',time:1005},
    {id:'ov-forget',role:'user',text:'稍后忘记',time:1006},
  ];
  sessions.append(s1.id,overflowMsgs,{
    contextTexts:['溢出消息一','溢出消息二','溢出消息三','溢出消息四','被替换文本','稍后忘记'],
  });
  // Add 250 filler rows so recent-200 cannot reach ov-1..ov-forget.
  sessions.append(s1.id,Array.from({length:250},(_,i)=>({id:'fill-'+i,role:i%2===0?'user':'assistant',text:'填充'+i,time:2000+i})));

  const makeReadSources=()=>refs=>{
    const grouped=new Map();
    for(const ref of refs){
      const sid=ref.origin.sessionId;
      if(!grouped.has(sid))grouped.set(sid,[]);
      grouped.get(sid).push(ref.id);
    }
    const foundSessions={},rowsBySession={};
    for(const [sid,ids] of grouped){
      const row=sessions.sessionRow(sid);
      foundSessions[sid]=row?sessions.list().sessions.find(s=>s.id===sid)||null:null;
      rowsBySession[sid]=sessions.readMessagesByIds(sid,ids);
    }
    return {sessions:foundSessions,rowsBySession};
  };

  const extractedBatches=[];
  const makeCompanion=()=>{
    const c=new Companion({
      root:dir,safe:{isEncryptionAvailable:()=>false},
      database,profile,
      memorySession:()=>sessions.active(),
      memorySources:()=>new Map(sessions.list().sessions.map(s=>[s.id,s.title])),
      readMemorySources:makeReadSources(),
    });
    c.moodRoutes.extract=async(_cfg,_key,rows)=>{
      extractedBatches.push(rows.map(r=>r.id));
      return [];
    };
    return c;
  };

  const c=makeCompanion();
  const target=()=>{c.change(d=>{d.onlineChat=true;Object.assign(d.routes.memory,{enabled:true,baseUrl:'https://example.test',model:'m'});d.automaticMemory=true;});return c.memoryTarget();};
  const consent=target();
  c.change(d=>{d.memoryConsent=consent;});

  // Measure worst-case full load: 60 pending rows × 2000 CJK chars + 60 lightweight refs.
  const longText='字'.repeat(2000);
  c.change(d=>{
    d.pending=Array.from({length:60},(_,i)=>({id:'max-p-'+i,text:longText,time:10+i,origin}));
    d.pendingRefs=Array.from({length:60},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),time:1700000000000+i,origin,consent}));
  });
  const fullBytes=require('node:fs').statSync(c.store.file).size;
  assert.ok(fullBytes>0&&fullBytes<8*1024*1024,`full load ${fullBytes} bytes must stay well under 8 MiB`);

  // View strips both pending and pendingRefs; summary exposes counts only.
  const view=c.view();
  assert.equal('pending' in view,false);
  assert.equal('pendingRefs' in view,false);
  assert.equal(view.pendingCount,60);
  assert.equal(view.pendingRefCount,60);

  // Reset to 59 pending + 0 refs, then send 3 eligible messages -> 1 in pending, 2 in pendingRefs.
  c.change(d=>{
    d.pending=Array.from({length:59},(_,i)=>({id:'p-'+i,text:'填充'+i,time:10+i,origin}));
    d.pendingRefs=[];
    d.pendingUncollected=0;
  });
  c.afterChat({id:'ov-3',text:'溢出消息三',time:1003,origin},{id:'a',text:'ok'},'',true,false,[
    {id:'ov-1',text:'溢出消息一',time:1001,origin},
    {id:'ov-2',text:'溢出消息二',time:1002,origin},
    {id:'ov-3',text:'溢出消息三',time:1003,origin},
  ]);
  assert.equal(c.store.data.pending.length,60);
  assert.deepEqual(c.store.data.pendingRefs.map(r=>r.id),['ov-2','ov-3']);
  assert.equal(c.store.data.pendingRefs.every(r=>!('text' in r)),true);
  assert.equal(c.store.data.memoryPaused,false);

  // 60 + 3 (including bad & forget) -> all 3 appended to pendingRefs.
  c.afterChat({id:'ov-forget',text:'稍后忘记',time:1006,origin},{id:'a',text:'ok'},'',true,false,[
    {id:'ov-4',text:'溢出消息四',time:1004,origin},
    {id:'ov-bad',text:'坏替换',time:1005,origin},
    {id:'ov-forget',text:'稍后忘记',time:1006,origin},
  ]);
  assert.deepEqual(c.store.data.pendingRefs.map(r=>r.id),['ov-2','ov-3','ov-4','ov-bad','ov-forget']);

  // localMemory "忘记刚才那句话" removes ov-forget from pendingRefs only and commits via whitelist.
  const forgetCmd=c.localMemory({id:'cmd-f',text:'忘记刚才那句话',time:2000},s1,'ov-forget');
  assert.ok(forgetCmd);
  forgetCmd.commit();
  assert.deepEqual(c.store.data.pendingRefs.map(r=>r.id),['ov-2','ov-3','ov-4','ov-bad']);
  c.stop();await c.drain();

  // Reopen and extract 1 batch of 6 -> releases 6 slots, backfills ov-2, ov-3, ov-4 and flags ov-bad without blocking!
  const reopened=makeCompanion();
  extractedBatches.length=0;
  await reopened.extract();
  assert.equal(extractedBatches.length,1);
  assert.equal(extractedBatches[0].length,6);
  assert.equal(reopened.store.data.pending.some(r=>r.id==='ov-2'&&r.text==='溢出消息二'),true);
  assert.equal(reopened.store.data.pending.some(r=>r.id==='ov-3'&&r.text==='溢出消息三'),true);
  assert.equal(reopened.store.data.pending.some(r=>r.id==='ov-4'&&r.text==='溢出消息四'),true);
  assert.deepEqual(reopened.store.data.pendingRefs.map(r=>[r.id,r.issue]),[['ov-bad','invalid-source']]);

  // Temporary DB read failure during post-commit backfill must NOT roll back the paid extraction batch.
  reopened.change(d=>{d.pendingRefs=[{id:'ov-missing',time:9999,origin,consent}];});
  reopened.readMemorySources=()=>{throw Error('simulated sqlite busy');};
  const beforeLen=reopened.store.data.pending.length;
  await reopened.extract();
  assert.equal(reopened.store.data.pending.length,beforeLen-6);
  assert.deepEqual(reopened.store.data.pendingRefs.map(r=>r.id),['ov-missing']);

  // Empty pending + healthy pendingRefs can still be recovered via memory:retry (single batch, no auto loop).
  reopened.readMemorySources=makeReadSources();
  reopened.change(d=>{d.pending=[];d.pendingRefs=[{id:'ov-2',time:1002,origin,consent}];});
  extractedBatches.length=0;
  await reopened.command('memory:retry',{memoryOwner:reopened.summary().memoryOwner,memoryContext:reopened.memoryContext,revision:reopened.store.revision});
  assert.deepEqual(extractedBatches,[['ov-2']]);
  assert.deepEqual(reopened.store.data.pendingRefs,[]);

  // role/settings.cts revoking online consent clears pendingRefs and pendingUncollected.
  reopened.change(d=>{d.pendingRefs=[{id:'ov-3',time:1003,origin,consent}];d.pendingUncollected=5;});
  const live={state:{settings:{},ai:{},character:{},story:{}},companion:reopened,managedConfig:null};
  const settingsMgr=createSettings({S:{validateSettings:s=>s,advance:()=>{}},Canon:{companionStory:s=>s},lifecycle:null,persist:()=>{},broadcast:()=>{},roleDialogue:{invalidate:()=>{}},replyInteraction:{exclusive:()=>false},setSettings:()=>{},resetChatContext:()=>{},live});
  settingsMgr.hydrateManagedConfig({
    settings:{},character:{},story:{},persona:{},proactive:{},qq:{adapter:'onebot-v11',binding:'',self:''},automaticMemory:false,
    connections:{
      chat:{enabled:false,provider:'chat',baseUrl:'',model:'',prompt:'',key:'',connectionId:''},
      presentation:{enabled:false,provider:'jev',baseUrl:'',model:'',prompt:'',maxOutputTokens:1000,timeoutMs:1000},
      memory:{enabled:true,provider:'chat',baseUrl:'https://example.test',model:'m',prompt:''},
      image:{enabled:false,baseUrl:'',model:''},
      qq:{adapter:'onebot-v11',enabled:false,connectionId:'',baseUrl:'http://127.0.0.1:3000',eventPort:3001,appId:'',key:'',eventSecret:''},
    },
    view:{connections:[],worldbook:{}},
  });
  assert.deepEqual(reopened.store.data.pendingRefs,[]);
  assert.equal(reopened.store.data.pendingUncollected,0);
  reopened.stop();await reopened.drain();
  }finally{
    database.close();
  }
});

test('MEM-06: context consent, pre-send verification, paired save/reopen/recall, whole-turn omission, in-flight revoke and target switch', async t => {
  const {listenLoopback}=require('../tools/loopback-port.cts');
  const http=require('node:http');
  const {ProfileDatabase}=require('../dist/runtime/platform/profile-database.cjs');
  const {SessionStore}=require('../dist/runtime/session-store.cjs');
  const {createSettings}=require('../dist/runtime/role-settings.cjs');
  const {hash}=require('../dist/runtime/companion-store.cjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-mem06-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const database=new ProfileDatabase(path.join(dir,'profile.sqlite'));
  try{
    const profile={profileId:'p1',characterId:'test.role',name:'测试'};
    const sessionStore=new SessionStore(database,profile);
    const s1=sessionStore.active();
    const origin={sessionId:s1.id,timelineId:s1.timelineId,timelineOrder:s1.timelineOrder,startedAt:s1.createdAt};
    const baseTime=Date.parse('2026-12-28T12:00:00+08:00');
    sessionStore.append(s1.id,[
      {id:'a-sea-1',role:'assistant',text:'下周六一起去看海吧',time:baseTime-5000,turnId:'t-sea',sequence:1},
      {id:'u-sea',role:'user',text:'好啊，我答应你',time:baseTime,turnId:'t-u1',sequence:1},
      {id:'a-part1',role:'assistant',text:'第一段正常',time:baseTime+1000,turnId:'t-half',sequence:1},
      {id:'u-half',role:'user',text:'好啊，我也去',time:baseTime+2000,turnId:'t-u2',sequence:1},
      {id:'a-meal',role:'assistant',text:'那明天一起吃拉面吧',time:baseTime+3000,turnId:'t-meal',sequence:1},
    ],{contextTexts:['下周六一起去看海吧','好啊，我答应你','第一段正常','好啊，我也去','那明天一起吃拉面吧']});

    const receivedBodies=[];
    let replyQueue=[];
    let holdGate=null;
    const server=http.createServer(async(req,res)=>{
      let raw='';for await(const chunk of req)raw+=chunk;
      receivedBodies.push(JSON.parse(raw));
      if(holdGate){await holdGate.promise;}
      const next=replyQueue.shift()??{memories:[]};
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(next)}}],usage:{total_tokens:12}}));
    });
    await listenLoopback(server);
    t.after(()=>{server.closeAllConnections();server.close();});
    const baseUrl=`http://127.0.0.1:${server.address().port}/v1`;
    const target=hash(JSON.stringify([baseUrl,'mem-m1']));
    const readMemorySources=refs=>{
      const grouped=new Map();
      for(const ref of refs){if(!grouped.has(ref.origin.sessionId))grouped.set(ref.origin.sessionId,[]);grouped.get(ref.origin.sessionId).push(ref.id);}
      const sessions={},rowsBySession={};
      for(const [sid,ids] of grouped){
        const row=sessionStore.sessionRow(sid);
        const info=sessionStore.sessionInfo(sid);
        sessions[sid]=info&&row?{...info,contextAfter:row.context_after}:info;
        rowsBySession[sid]=sessionStore.readMessagesByIds(sid,ids);
      }
      return {sessions,rowsBySession};
    };
    const makeCompanion=()=>new Companion({root:dir,database,profile,safe:{isEncryptionAvailable:()=>false},memorySession:()=>sessionStore.active(),readMemorySources});
    const c=makeCompanion();
    t.after(async()=>{c.stop();await c.drain();});
    c.change(d=>{
      d.onlineChat=true;
      d.automaticMemory=true;
      Object.assign(d.routes.memory,{enabled:true,provider:'chat',baseUrl,model:'mem-m1'});
    });
    await c.command('memory:settings',{allowOnline:true});
    assert.equal(c.summary().memoryContextAllowed,false);
    await c.command('memory:settings',{allowContext:true});
    assert.equal(c.summary().memoryContextAllowed,true);

    // 1. Authorized paired extraction: sends exact sea proposal (not meal proposal), saves dual sources without assistant body.
    c.change(d=>{
      d.pending=[{
        id:'u-sea',text:'好啊，我答应你',time:baseTime,origin,
        contextConsent:target,contextRefs:[{id:'a-sea-1',time:baseTime-5000,sequence:1,turnId:'t-sea'}],
      }];
    });
    replyQueue.push({
      memories:[{
        sourceId:'u-sea',text:'约定下周六一起去看海',kind:'relationship',
        quote:'好啊，我答应你',contextRefs:[{id:'a-sea-1',quote:'下周六一起去看海吧'}],
      }],
    });
    await c.extract();
    assert.equal(receivedBodies.length,1);
    const req1=JSON.parse(receivedBodies[0].messages[1].content);
    assert.deepEqual(req1.messages.map(m=>m.id),['u-sea']);
    assert.equal(req1.context.length,1);
    assert.equal(req1.context[0].id,'a-sea-1');
    assert.equal(req1.context[0].text,'下周六一起去看海吧');
    assert.doesNotMatch(receivedBodies[0].messages[1].content,/吃拉面|sessionId|timelineId/);
    assert.equal(c.store.data.memories.length,1);
    assert.deepEqual(c.store.data.memories[0].sources,['u-sea','a-sea-1']);
    assert.equal('contextRefs' in c.store.data.memories[0],false);

    // 2. Missing part in adjacent turn omits the ENTIRE turn (no partial context).
    c.change(d=>{
      d.pending=[{
        id:'u-half',text:'好啊，我也去',time:baseTime+2000,origin,
        contextConsent:target,contextRefs:[
          {id:'a-part1',time:baseTime+1000,sequence:1,turnId:'t-half'},
          {id:'a-part2-missing',time:baseTime+1001,sequence:2,turnId:'t-half'},
        ],
      }];
    });
    replyQueue.push({memories:[]});
    await c.extract();
    const req2=JSON.parse(receivedBodies[1].messages[1].content);
    assert.equal(req2.context,undefined);

    // 3. Explicit remember and route:test never attach context.
    replyQueue.push({memories:[]});
    await c.command('memory:remember',{text:'我喜欢早起',sourceId:'u-explicit'});
    assert.equal(JSON.parse(receivedBodies[2].messages[1].content).context,undefined);

    // 4. In-flight allowContext revoke drops late response without writing memory.
    c.change(d=>{
      d.pending=[{
        id:'u-sea',text:'好啊，我答应你',time:baseTime,origin,
        contextConsent:target,contextRefs:[{id:'a-sea-1',time:baseTime-5000,sequence:1,turnId:'t-sea'}],
      }];
      d.memories=[];
    });
    holdGate=Promise.withResolvers();
    replyQueue.push({
      memories:[{
        sourceId:'u-sea',text:'迟到约定',kind:'relationship',
        quote:'好啊，我答应你',contextRefs:[{id:'a-sea-1',quote:'下周六一起去看海吧'}],
      }],
    });
    const inFlight=c.extract();
    await new Promise(r=>setTimeout(r,30));
    await c.command('memory:settings',{allowContext:false});
    assert.equal(c.summary().memoryContextAllowed,false);
    // Disabling allowContext preserves player pending queue!
    assert.equal(c.store.data.pending.length,1);
    assert.equal(c.store.data.pending[0].contextRefs,undefined);
    holdGate.resolve();
    holdGate=null;
    await inFlight.catch(()=>{});
    assert.equal(c.store.data.memories.length,0);

    // 5. Re-enable, switch target via role/settings.cts, switch back -> must not revive.
    await c.command('memory:settings',{allowContext:true});
    c.change(d=>{
      d.pending=[{id:'u-sea',text:'好啊，我答应你',time:baseTime,origin,contextConsent:target,contextRefs:[{id:'a-sea-1',time:baseTime-5000,sequence:1,turnId:'t-sea'}]}];
    });
    const live={state:{settings:{},ai:{},character:{},story:{}},companion:c,managedConfig:null};
    const settingsMgr=createSettings({S:{validateSettings:s=>s,advance:()=>{}},Canon:{companionStory:s=>s},lifecycle:null,persist:()=>{},broadcast:()=>{},roleDialogue:{invalidate:()=>{}},replyInteraction:{exclusive:()=>false},setSettings:()=>{},resetChatContext:()=>{},live});
    const makeCfg=model=>({
      settings:{},character:{},story:{},persona:{},proactive:{},qq:{adapter:'onebot-v11',binding:'',self:''},automaticMemory:true,
      connections:{
        chat:{enabled:true,provider:'chat',baseUrl,model:'chat',prompt:'',key:'',connectionId:''},
        presentation:{enabled:false,provider:'jev',baseUrl:'',model:'',prompt:'',maxOutputTokens:1000,timeoutMs:1000},
        memory:{enabled:true,provider:'chat',baseUrl,model,prompt:''},
        image:{enabled:false,baseUrl:'',model:''},
        qq:{adapter:'onebot-v11',enabled:false,connectionId:'',baseUrl:'http://127.0.0.1:3000',eventPort:3001,appId:'',key:'',eventSecret:''},
      },
      view:{connections:[],worldbook:{}},
    });
    settingsMgr.hydrateManagedConfig(makeCfg('mem-m2'));
    assert.equal(c.store.data.memoryContextConsent,undefined);
    settingsMgr.hydrateManagedConfig(makeCfg('mem-m1'));
    assert.equal(c.store.data.memoryContextConsent,undefined);
    assert.equal(c.summary().memoryContextAllowed,false);
    // 6. Re-authorize online + context and resetContext -> pre-reset assistant reply is omitted before send.
    await c.command('memory:settings',{allowOnline:true});
    await c.command('memory:settings',{allowContext:true});
    const sentBeforeReset=receivedBodies.length;
    sessionStore.resetContext(s1.id);
    c.change(d=>{
      d.pending=[{id:'u-sea',text:'好啊，我答应你',time:baseTime,origin,contextConsent:target,contextRefs:[{id:'a-sea-1',time:baseTime-5000,sequence:1,turnId:'t-sea'}]}];
    });
    replyQueue.push({memories:[]});
    await c.extract();
    assert.equal(JSON.parse(receivedBodies[sentBeforeReset].messages[1].content).context,undefined);
  }finally{
    database.close();
  }
});
