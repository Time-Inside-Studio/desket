// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{EventEmitter}=require('node:events');
const {createLegacyHost,createRuntimeResources}=require('../../dist/runtime/platform/legacy-host.cjs');
const {ProfileLeases}=require('../../dist/runtime/platform/ownership.cjs');
test('failed relaunch can retry after saving once, without reconstructing or reacquiring the profile',async()=>{
  let attempts=0,saved=0,released=0,created=0;
  const host=createLegacyHost({binding:binding(),leases:new ProfileLeases(),create:scope=>{
    created++;scope.own(()=>released++);return {start(){},save(){saved++;}};
  },restart:async()=>{if(++attempts===1)throw Error('private-native-error');}});
  await host.ready;const failed=await host.stop();assert.equal(failed.phase,'restart-failed');assert.equal(failed.closed,true);assert.equal(failed.writable,false);assert.doesNotMatch(JSON.stringify(failed),/private-native/);
  assert.equal(host.view().writable,false);const retried=await host.stop();assert.equal(retried.restarting,true);
  await host.stop();assert.deepEqual({attempts,saved,released,created},{attempts:2,saved:1,released:1,created:1});
});
function binding(){const pack={schemaVersion:1,characterId:'test.role',packageVersion:'1.0.0'},profile={schemaVersion:1,characterId:'test.role',profileId:randomUUID()};return {pack,profile,instance:{...pack,...profile,instanceId:randomUUID(),worldId:randomUUID()}};}
test('failed input removal pauses admission, continues other removals and retries only failed inputs',async()=>{
  const emitter=new EventEmitter(),remove=emitter.removeListener.bind(emitter),calls=[];let fail=true,resources,admitted=0;
  emitter.removeListener=(name,fn)=>{calls.push(name);if(name==='bad'&&fail)throw Error('remove');return remove(name,fn);};
  const leases=new ProfileLeases(),b=binding();
  const host=createLegacyHost({binding:b,leases,create:scope=>{
    resources=createRuntimeResources(scope);resources.listen(emitter,'good',()=>admitted++);resources.listen(emitter,'bad',()=>admitted++);
    return {start(){},quiesce:resources.pause,retryQuiesce:resources.pause,save(){calls.push('save');}};
  },restart(){}});await host.ready;
  assert.equal((await host.stop({relaunch:false})).phase,'stop-blocked');assert.equal(host.view().writable,true);
  assert.deepEqual(calls,['bad','good']);assert.equal(resources.inspect().inputs,1);emitter.emit('bad');await resources.run(()=>admitted++);assert.equal(admitted,0);
  assert.throws(()=>resources.listen(emitter,'late',()=>{}),{code:'scope-stopped'});assert.equal(leases.acquire(b).reasonCode,'instance-active');
  fail=false;assert.equal((await host.stop({relaunch:false})).closed,true);assert.deepEqual(calls,['bad','good','bad','save']);assert.equal(resources.inspect().inputs,0);
});
test('grouped release continues after window and disposer failures, retains lease and retries exactly once',async()=>{
  const calls=[];let fail=true,resources;
  class Window extends EventEmitter{constructor(name){super();this.name=name;this.closed=false;}isDestroyed(){return this.closed;}destroy(){calls.push(this.name);if(this.name==='bad-window'&&fail)throw Error('window');this.closed=true;this.emit('closed');}}
  const host=createLegacyHost({binding:binding(),leases:new ProfileLeases(),create:scope=>{
    resources=createRuntimeResources(scope);resources.window(new Window('good-window'));resources.window(new Window('bad-window'));
    resources.own(()=>calls.push('first'));resources.own(()=>{calls.push('bad-release');if(fail)throw Error('release');});resources.own(()=>calls.push('last'));
    return {start(){},quiesce:resources.pause,save(){calls.push('save');}};
  },restart(){calls.push('restart');}});await host.ready;
  assert.equal((await host.stop()).phase,'dispose-failed');assert.equal(host.view().writable,true);
  assert.deepEqual(calls,['save','bad-window','good-window','last','bad-release','first']);assert.equal(resources.inspect().releases,1);
  fail=false;const result=await Promise.all([host.stop(),host.stop()]);assert.ok(result.every(r=>r.closed));assert.equal(host.view().writable,false);
  assert.deepEqual(calls,['save','bad-window','good-window','last','bad-release','first','bad-window','bad-release','restart']);
});
test('a failed window initialization releases grouped input and window exactly once before restart',async()=>{
  const emitter=new EventEmitter(),handlers=new Map();let freed=0,restarts=0,resources;
  class Window extends EventEmitter{isDestroyed(){return freed>0;}destroy(){freed++;this.emit('closed');}}
  const host=createLegacyHost({binding:binding(),leases:new ProfileLeases(),create:scope=>{
    resources=createRuntimeResources(scope);resources.window(new Window());resources.handle({handle:(n,fn)=>handlers.set(n,fn),removeHandler:n=>handlers.delete(n)},'role:input',()=>{});resources.listen(emitter,'power',()=>{});resources.interval(()=>assert.fail('late timer'),60000);
    throw Error('native initialization failed');
  },restart:()=>restarts++});
  assert.equal((await host.ready).phase,'failed');assert.equal(host.view().writable,false);assert.deepEqual(resources.inspect(),{paused:true,inputs:0,windows:0,timers:0,releases:0});
  assert.equal(emitter.listenerCount('power'),0);assert.equal(handlers.size,0);
  await Promise.all([host.stop(),host.stop()]);assert.deepEqual({freed,restarts},{freed:1,restarts:1});
});
test('legacy bridge waits for readiness and saves/releases before exactly one relaunch',async()=>{
  const calls=[],leases=new ProfileLeases(),b=binding();let scope;
  const host=createLegacyHost({binding:b,leases,create:s=>{scope=s;s.own(()=>calls.push('release'));return {start:()=>calls.push('start'),quiesce:()=>calls.push('stop'),save:({commit})=>commit(()=>calls.push('save'))};},restart:()=>calls.push('restart')});
  assert.equal((await host.ready).phase,'ready');assert.equal(leases.acquire(b).reasonCode,'instance-active');
  assert.equal((await host.stop()).restarting,true);assert.deepEqual(calls,['start','stop','save','release','restart']);
  await host.stop();assert.equal(calls.filter(c=>c==='restart').length,1);assert.throws(()=>scope.commit(()=>{}),{code:'scope-stopped'});
});
test('cancel confirmation keeps inputs; failed save holds lease and deliberate retry finishes without relaunch on quit',async()=>{
  let approved=false,fail=true,restarts=0,freed=0;const leases=new ProfileLeases(),b=binding();
  const host=createLegacyHost({binding:b,leases,create:s=>{s.own(()=>freed++);return {start(){},confirmClose:()=>approved,save(){if(fail)throw Error('disk');}};},restart:()=>restarts++});
  await host.ready;assert.equal((await host.stop()).cancelled,true);assert.equal(host.view().phase,'ready');
  approved=true;assert.equal((await host.stop()).phase,'save-failed');assert.equal(host.view().writable,true);assert.equal(freed,0);assert.equal(restarts,0);
  fail=false;const result=await host.stop({relaunch:false});assert.equal(result.closed,true);assert.equal(result.restarting,false);assert.equal(freed,1);assert.equal(restarts,0);
});
test('runtime resources remove owned input, drain active work and preserve foreign subscriptions',async()=>{
  const emitter=new EventEmitter(),handlers=new Map(),foreign=()=>{},calls=[];emitter.on('input',foreign);
  const ipc={handle:(name,fn)=>handlers.set(name,fn),removeHandler:name=>handlers.delete(name)};handlers.set('platform:library',foreign);
  let resources,finish,work;const host=createLegacyHost({binding:binding(),leases:new ProfileLeases(),create:scope=>{
    resources=createRuntimeResources(scope);resources.listen(emitter,'input',()=>{});resources.handle(ipc,'role:input',()=>{});
    resources.own(()=>calls.push('release'));return {start(){},quiesce:()=>resources.pause(),save(){calls.push('save');}};
  },restart:()=>calls.push('restart')});await host.ready;
  work=resources.run(()=>new Promise(resolve=>finish=resolve));await new Promise(resolve=>setImmediate(resolve));
  const closing=host.stop();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(host.view().phase,'stopping');assert.equal(host.view().writable,true);assert.deepEqual(emitter.listeners('input'),[foreign]);assert.deepEqual([...handlers.keys()],['platform:library']);
  assert.deepEqual(calls,[]);finish();await work;await closing;assert.deepEqual(calls,['save','release','restart']);
});
test('failed startup status remains failed and partial construction releases grouped resources',async()=>{
  let freed=0,restarts=0;
  const host=createLegacyHost({binding:binding(),leases:new ProfileLeases(),create:scope=>{const resources=createRuntimeResources(scope);resources.own(()=>freed++);throw Error('partial');},restart:()=>restarts++});
  assert.equal((await host.ready).phase,'failed');assert.equal(host.view().writable,false);assert.equal(freed,1);assert.equal(restarts,0);
});
test('IPC events arriving during close confirmation reject safely without a synchronous exception',async()=>{
  const emitter=new EventEmitter();let resources,confirm,admitted=0,rejected=0,approve=false;
  const host=createLegacyHost({binding:binding(),leases:new ProfileLeases(),create:scope=>{
    resources=createRuntimeResources(scope);
    resources.listen(emitter,'receipt',()=>resources.run(()=>admitted++).catch(error=>{assert.equal(error.code,'scope-stopped');rejected++;}));
    return {start(){},confirmClose:()=>approve||new Promise(resolve=>confirm=resolve),quiesce:()=>resources.pause(),save(){}};
  },restart(){}});
  await host.ready;const closing=host.stop();await new Promise(resolve=>setImmediate(resolve));assert.equal(host.view().phase,'confirming');
  for(let i=0;i<5;i++)assert.doesNotThrow(()=>emitter.emit('receipt'));
  await new Promise(resolve=>setImmediate(resolve));assert.equal(rejected,5);assert.equal(admitted,0);
  confirm(false);assert.equal((await closing).cancelled,true);assert.equal(host.view().phase,'ready');
  emitter.emit('receipt');await new Promise(resolve=>setImmediate(resolve));assert.equal(admitted,1);
  approve=true;await host.stop({relaunch:false});assert.equal(emitter.listenerCount('receipt'),0);
});
