// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {Companion,createFixtureAI}=require('./fixtures/companion.cts');
const Events=require('../dist/runtime/important-events.cjs');
const AI=createFixtureAI();
const stats=()=>({settings:{pose:'standing',outfit:'default'},story:{}});

const safe={isEncryptionAvailable:()=>false};
function root(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-important-events-'));
  t.after(()=>{
    const resolved=fs.realpathSync(dir);
    assert.equal(path.dirname(resolved).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());
    assert.ok(path.basename(resolved).startsWith('bunji-important-events-'));
    fs.rmSync(resolved,{recursive:true,force:true});
  });
  return dir;
}
async function mockApi(t,handler){
  const requests=[];
  const server=http.createServer(async(req,res)=>{
    let text='';
    for await(const part of req)text+=part;
    const body=JSON.parse(text);
    requests.push({url:req.url,body});
    const result=handler(body);
    res.writeHead(result.status||200,{'Content-Type':'application/json'});
    res.end(JSON.stringify(result.body));
  });
  await listenLoopback(server);
  t.after(()=>{server.closeAllConnections();server.close();});
  return {requests,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'};
}

test('birthday API flow requires confirmation, prepares once, delivers once and repeats annually',async t=>{
  const blessing='生日快乐。今天的事先放放，陪你过。';
  const api=await mockApi(t,body=>{
    if(body.model==='memory-test'){
      const row=JSON.parse(body.messages[1].content).messages[0];
      return {body:{choices:[{message:{content:JSON.stringify({memories:[{
        text:row.text,quote:row.text,sourceId:row.id,
        event:{title:'玩家生日',when:'2026-11-01T09:00',annual:true}
      }]})}}]}};
    }
    return {body:{choices:[{message:{content:blessing}}]}};
  });
  const sent=[],dir=root(t),due=Events.parse('2026-11-01T09:00');
  const options={root:dir,safe,deliver:async item=>sent.push(item),
    reply:(text,signal)=>AI.reply({
      config:{baseUrl:api.baseUrl,model:'dialogue-test'},text,signal,stats:stats()
    })};
  const c=new Companion(options);
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:api.baseUrl,model:'memory-test',enabled:true});
  await c.command('memory:settings',{allowOnline:true});
  await c.command('memory:remember',{text:'我的生日是11月1日。'});
  assert.equal(c.store.data.events.length,1);
  const candidate=c.view().eventItems[0];
  assert.equal(candidate.confirmed,false);
  assert.equal(candidate.enabled,false);
  await c.tick(due);
  assert.equal(api.requests.length,1);
  assert.equal(sent.length,0);

  await c.command('event:save',{...candidate,enabled:true});
  await c.tick(due-25*3600000);
  assert.equal(api.requests.length,1);
  await c.tick(due-24*3600000);
  await c.tick(due-3600000);
  assert.equal(api.requests.length,2);
  assert.equal(sent.length,0);
  const request=api.requests[1];
  assert.equal(request.url,'/v1/chat/completions');
  assert.equal(request.body.model,'dialogue-test');
  assert.match(request.body.messages.at(-1).content,/玩家生日/);
  assert.match(request.body.messages.at(-1).content,/2026-11-01T09:00/);
  assert.equal(Object.values(c.view().occurrences)[0].generation,'done');

  // Recreate the runtime to verify that cached text and delivery receipts survive a restart.
  const restored=new Companion(options);
  await restored.tick(due);
  await restored.tick(due+30000);
  await new Companion(options).tick(due+60000);
  assert.equal(api.requests.length,2);
  assert.equal(sent.length,1);
  assert.equal(sent[0].text,blessing);
  assert.equal(sent[0].channel,'desktop');
  assert.equal(sent[0].event,'玩家生日');

  const nextYear=new Companion(options),nextDue=Events.parse('2027-11-01T09:00');
  await nextYear.tick(nextDue-24*3600000);
  assert.equal(api.requests.length,3);
  assert.equal(sent.length,1);
  await nextYear.tick(nextDue);
  await nextYear.tick(nextDue+30000);
  assert.equal(sent.length,2);
  assert.notEqual(sent[0].id,sent[1].id);
});

test('birthday API failure is not retried and falls back to a local memo at the due time',async t=>{
  const api=await mockApi(t,()=>({status:503,body:{error:'offline'}}));
  const sent=[],due=Events.parse('2026-11-01T09:00');
  const c=new Companion({root:root(t),safe,deliver:async item=>sent.push(item),
    reply:(text,signal)=>AI.reply({config:{baseUrl:api.baseUrl,model:'dialogue-test'},text,signal,stats:stats()})});
  await c.command('event:save',{title:'玩家生日',when:'2026-11-01T09:00',annual:true});
  await c.tick(due-24*3600000);
  await c.tick(due-3600000);
  assert.equal(api.requests.length,1);
  assert.equal(sent.length,0);
  assert.equal(Object.values(c.view().occurrences)[0].generation,'failed');
  await c.tick(due);
  await c.tick(due+30000);
  assert.equal(api.requests.length,1);
  assert.equal(sent.length,1);
  assert.equal(sent[0].text,'备忘：玩家生日');
});

test('unavailable runtime defers birthdays, catches up within 24 hours and skips expired reminders',async t=>{
  const due=Events.parse('2026-11-01T09:00'),sent=[];
  let available=false,generations=0;
  const c=new Companion({root:root(t),safe,available:()=>available,
    reply:async()=>{generations++;return '生日快乐。';},deliver:async item=>sent.push(item)});
  await c.command('event:save',{title:'玩家生日',when:'2026-11-01T09:00'});
  await c.tick(due);
  assert.equal(generations,0);
  assert.equal(sent.length,0);
  available=true;
  await c.tick(due+3600000);
  assert.equal(generations,1);
  assert.equal(sent.length,1);

  await c.command('event:save',{title:'过期生日',when:'2026-11-01T09:00'});
  await c.tick(due+24*3600000+1);
  assert.equal(generations,1);
  assert.equal(sent.length,1);
});

test('disabled generation makes no API calls and honors the configured advance reminder',async t=>{
  const due=Events.parse('2026-11-01T09:00'),sent=[];
  let generations=0;
  const c=new Companion({root:root(t),safe,
    reply:async()=>{generations++;return 'not used';},deliver:async item=>sent.push(item)});
  await c.command('event:save',{title:'玩家生日',when:'2026-11-01T09:00',generate:false,remindMinutes:30});
  await c.tick(due-31*60000);
  assert.equal(sent.length,0);
  await c.tick(due-30*60000);
  await c.tick(due);
  assert.equal(generations,0);
  assert.equal(sent.length,1);
  assert.equal(sent[0].text,'备忘：玩家生日');
});

test('MEM-03: invalid event rejects source before writing memory and 200-event cap keeps main memory',async t=>{
  let mode='invalid-event';
  const api=await mockApi(t,body=>{
    const row=JSON.parse(body.messages[1].content).messages[0];
    if(mode==='invalid-event'){
      return {body:{choices:[{message:{content:JSON.stringify({memories:[{
        text:'不应留下半条记忆',quote:row.text,sourceId:row.id,
        event:{title:'坏日期',when:'2026-02-30T09:00'}
      }]})}}]}};
    }
    return {body:{choices:[{message:{content:JSON.stringify({memories:[{
      text:'上限主记忆',quote:row.text,sourceId:row.id,
      event:{title:'满额日程',when:'2026-12-01T09:00'}
    }]})}}]}};
  });
  const c=new Companion({root:root(t),safe});
  t.after(async()=>{c.stop();await c.drain();});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:api.baseUrl,model:'memory-test',enabled:true});
  await c.command('memory:settings',{allowOnline:true});
  c.change(d=>{d.pending=[{id:'ev1',text:'我的生日是二月三十日',time:1}];});
  await c.extract();
  assert.equal(c.store.data.memories.length,0);
  assert.equal(c.store.data.events.length,0);
  assert.equal(c.store.data.pending[0].issue,'invalid-event');

  mode='cap';
  c.change(d=>{
    d.pending=[{id:'ev2',text:'十二月一日纪念日',time:2}];
    d.events=Array.from({length:200},(_,i)=>Events.event({title:'已有'+i,when:'2026-01-01T09:00'},{},false));
  });
  const res=await c.command('memory:remember',{text:'十二月一日纪念日',sourceId:'exp-ev'});
  assert.equal(res.rememberResult.status,'saved');
  assert.equal(res.rememberResult.eventDroppedLimitCount,1);
  assert.equal(c.store.data.events.length,200);
  assert.equal(c.store.data.memories.length,1);
  assert.equal(c.store.data.memories[0].text,'上限主记忆');
});

test('MEM-04: risky candidate with valid event leaves existing formal memory untouched and creates no event',async t=>{
  const api=await mockApi(t,body=>{
    const row=JSON.parse(body.messages[1].content).messages[0];
    return {body:{choices:[{message:{content:JSON.stringify({memories:[{
      text:'用户喜欢咖啡',quote:'喜欢咖啡',sourceId:row.id,
      event:{title:'咖啡节',when:'2026-10-01T09:00'}
    }]})}}]}};
  });
  const c=new Companion({root:root(t),safe});
  t.after(async()=>{c.stop();await c.drain();});
  await c.command('route:save',{role:'memory',provider:'chat',baseUrl:api.baseUrl,model:'memory-test',enabled:true});
  await c.command('memory:settings',{allowOnline:true});
  const origin={sessionId:'s1',timelineId:'t1',timelineOrder:1,startedAt:1};
  c.change(d=>{
    d.memories.push({
      id:'formal-1',origin,fingerprint:'formal-fp',text:'用户喜欢咖啡',
      topics:[],importance:60,sources:['seed'],pinned:false,created:1,updated:1,mentions:0
    });
    d.pending=[{id:'risk-ev',text:'朋友说我喜欢咖啡',time:10,origin}];
  });
  const before=structuredClone(c.store.data.memories[0]);
  await c.extract();
  assert.equal(c.store.data.memories.length,1);
  assert.deepEqual(c.store.data.memories[0],before);
  assert.equal(c.store.data.events.length,0);
});
