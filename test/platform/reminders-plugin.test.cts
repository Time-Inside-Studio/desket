// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
const {Companion}=require('../../dist/runtime/companion-runtime.cjs');
const {createReminderRuntime}=require('../../dist/runtime/plugins/reminders-runtime.cjs');
const Events=require('../../dist/runtime/important-events.cjs');
const safe={isEncryptionAvailable:()=>false};
const due=Events.parse('2026-11-09T14:00');
function repository(){let data={plugins:{}},revision=0;return {core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=structuredClone(next);return ++revision;}};}
function root(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-reminders-plugin-'));
  t.after(()=>{const resolved=fs.realpathSync(dir);assert.equal(path.dirname(resolved).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert.ok(path.basename(resolved).startsWith('bunji-reminders-plugin-'));fs.rmSync(resolved,{recursive:true,force:true});});return dir;
}
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function fixture(t,options={}){
  const repo=repository(),host=new PluginHost({repository:repo,plugins:[require('../../dist/runtime/plugins/reminders.cjs')]});await host.ready;
  const dir=root(t),sent=[],c=new Companion({root:dir,safe,getReminders:()=>host.get('character.reminders','reminders'),deliver:async item=>{sent.push(item);return {status:'presented'};},...options});
  t.after(async()=>{c.stop();await c.drain();await host.dispose();});
  const command=(name,input={})=>c.command(name,{...input,reminderOwner:c.summary().reminderOwner});
  await command('event:save',{title:'喝水',when:'2026-11-09T14:00',enabled:true,generate:false});
  return {repo,host,c,dir,sent,command,toggle:enabled=>host.toggle('business.reminders',enabled,repo.core().revision)};
}
test('production companion routes reminders through a real plugin; disable preserves data and independent memory',async t=>{
  const f=await fixture(t);await f.c.tick(due);assert.equal(f.sent.length,1);const events=structuredClone(f.c.store.data.events),occurrences=structuredClone(f.c.store.data.occurrences);
  const oldOwner=f.c.summary().reminderOwner;await f.toggle(false);assert.equal(f.c.summary().remindersEnabled,false);
  await assert.rejects(f.command('event:delete',{id:events[0].id}),/停用/);await f.c.tick(due+1000);
  await f.c.command('memory:save',{text:'独立记忆仍可保存'});assert.equal(f.c.store.data.memories.length,1);
  assert.deepEqual(f.c.store.data.events,events);assert.deepEqual(f.c.store.data.occurrences,occurrences);assert.equal(f.sent.length,1);
  await f.toggle(true);assert.notEqual(f.c.summary().reminderOwner,oldOwner);
  await assert.rejects(f.c.command('event:delete',{id:events[0].id,reminderOwner:oldOwner}),/入口已改变/);
  await f.c.tick(due+2000);assert.equal(f.sent.length,1);
  const restarted=new Companion({root:f.dir,safe,deliver:async()=>f.sent.push('duplicate')});await restarted.tick(due+3000);restarted.stop();await restarted.drain();assert.equal(f.sent.length,1);
});
test('disable aborts its generation, drains a noncooperative result and never delivers or caches the late text',async t=>{
  const reply=deferred();let signal;
  const f=await fixture(t,{reply:(_text,s)=>{signal=s;return reply.promise;}});
  const event=f.c.store.data.events[0];await f.command('event:save',{...event,generate:true,advanceHours:0});
  const work=f.c.tick(due);assert.ok(signal);let stopped=false;
  const stop=f.toggle(false).then(()=>{stopped=true;});await new Promise(r=>setImmediate(r));assert.equal(signal.aborted,true);assert.equal(stopped,false);
  reply.resolve('迟到祝福');await work;await stop;assert.equal(f.sent.length,0);assert.ok(!JSON.stringify(f.c.store.data.occurrences).includes('迟到祝福'));
  await f.toggle(true);await f.c.tick(due);assert.equal(f.sent.length,1);assert.equal(f.sent[0].text,'备忘：喝水');
});
test('an in-flight delivery drains before stop; hot reenable keeps its uncertainty and never resends',async t=>{
  const receipt=deferred();let deliverySignal,deliveries=0;
  const f=await fixture(t,{deliver:item=>{deliveries++;deliverySignal=item.signal;return receipt.promise;}});
  const work=f.c.tick(due);let closed=false;const stop=f.toggle(false).then(()=>{closed=true;});await new Promise(r=>setImmediate(r));
  assert.equal(deliverySignal.aborted,true);assert.equal(closed,false);receipt.resolve({status:'presented'});await work;await stop;
  await f.toggle(true);await f.c.tick(due+1000);assert.equal(deliveries,1);
  const job=Object.values(f.c.store.data.occurrences)[0];assert.equal(job.channels.desktop.status,'uncertain');assert.equal(job.delivery,'uncertain');
});
test('a stopped role drains a cancellable receipt without late event writes',async t=>{
  const f=await fixture(t,{deliver:item=>new Promise(resolve=>item.signal.addEventListener('abort',()=>resolve({status:'uncertain'}),{once:true}))});
  const work=f.c.tick(due),before=structuredClone(f.c.store.data.occurrences);f.c.stop();await f.c.drain();await work;
  assert.deepEqual(f.c.store.data.occurrences,before);assert.equal(f.c.pendingJobs.size,0);
});
test('one provider keeps two profiles independent and drains both',async t=>{
  const service=createReminderRuntime(),dirs=[root(t),root(t)],sent=[];
  const roles=dirs.map((dir,i)=>new Companion({root:dir,safe,getReminders:()=>service,deliver:async item=>{sent.push([i,item.text]);return {status:'presented'};}}));
  for(const [i,c] of roles.entries())await c.command('event:save',{title:'角色'+i,when:'2026-11-09T14:00',enabled:true,generate:false,reminderOwner:service.owner});
  await Promise.all(roles.map(c=>c.tick(due)));assert.deepEqual(sent.sort(),[[0,'备忘：角色0'],[1,'备忘：角色1']]);
  assert.notEqual(roles[0].store.data.events[0].id,roles[1].store.data.events[0].id);for(const c of roles)c.stop();await service.close();assert.equal(service.view().pending,0);
});
test('failed event persistence is visible and leaves the saved event unchanged',async t=>{
  const f=await fixture(t),before=structuredClone(f.c.store.data.events),change=f.c.store.change;
  f.c.store.change=()=>{throw Error('模拟磁盘写入失败');};
  try{await assert.rejects(f.command('event:delete',{id:before[0].id}),/写入失败/);assert.deepEqual(f.c.store.data.events,before);}finally{f.c.store.change=change;}
});
