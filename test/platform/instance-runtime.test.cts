// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {ProfileLeases}=require('../../dist/runtime/platform/ownership.cjs');
const {createInstanceRuntime}=require('../../dist/runtime/platform/instance-runtime.cjs');
function binding(characterId='test.companion',profileId=randomUUID()){
  const pack={schemaVersion:1,characterId,packageVersion:'1.0.0'};
  return {pack,profile:{schemaVersion:1,profileId,characterId},instance:{...pack,profileId,instanceId:randomUUID(),worldId:randomUUID()}};
}
const rebound=b=>({...b,instance:{...b.instance,instanceId:randomUUID()}});
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const turn=()=>new Promise(resolve=>setImmediate(resolve));
test('runtime summary becomes readable only after the role has initialized',async()=>{
  const gate=deferred(),started=deferred(),leases=new ProfileLeases();let reads=0;
  const runtime=createInstanceRuntime({binding:binding(),leases,create:()=>({start:async()=>{started.resolve();await gate.promise;},view:()=>{reads++;return {visible:true};},save(){}})});
  await started.promise;assert.equal(runtime.view().runtime,null);assert.equal(reads,0);
  gate.resolve();await runtime.ready;assert.equal(runtime.view().runtime.visible,true);assert.ok(reads>0);await runtime.close();
});
test('runtime summary is retired before owned resources are disposed',async()=>{
  let disposed=false,reads=0;const leases=new ProfileLeases();
  const runtime=createInstanceRuntime({binding:binding(),leases,create:scope=>{
    scope.own(()=>{disposed=true;assert.equal(runtime.view().runtime,null);});
    return {start(){},save(){},view(){if(disposed)throw Error('disposed state');reads++;return {visible:true};}};
  }});
  await runtime.ready;assert.equal(runtime.view().runtime.visible,true);
  assert.equal((await runtime.close()).phase,'stopped');assert.equal(runtime.view().runtime,null);assert.ok(reads>0);
});
function fixture(options={}){
  const leases=options.leases||new ProfileLeases(),b=options.binding||binding(),calls=[];let scope;
  const runtime=createInstanceRuntime({binding:b,leases,timeoutMs:options.timeoutMs||1000,onChange:options.onChange,
    create:s=>{scope=s;s.own(()=>calls.push('release'));return {
      start:()=>calls.push('start'),quiesce:()=>calls.push('quiesce'),
      save:({commit})=>commit(()=>calls.push('save')),show:()=>calls.push('show'),
      ...options.adapter
    };}
  });
  return {runtime,leases,b,calls,get scope(){return scope;}};
}
test('instance creation validates binding and acquires the shared writer before adapter construction',async()=>{
  const f=fixture();await f.runtime.ready;let created=false;
  assert.throws(()=>createInstanceRuntime({binding:rebound(f.b),leases:f.leases,create:()=>{created=true;}}),{code:'profile-busy'});
  assert.equal(created,false);
  assert.throws(()=>createInstanceRuntime({binding:{...binding(),writable:false},leases:f.leases,create(){}}),{code:'invalid-runtime-options'});
  const wrong=binding();wrong.profile.characterId='other.role';
  assert.throws(()=>createInstanceRuntime({binding:wrong,leases:f.leases,create(){created=true;}}),{code:'identity-mismatch'});
  await f.runtime.close();
});
test('two explicit contexts stay independent when A is mutated, saved, released and rebound',async()=>{
  const leases=new ProfileLeases(),a=fixture({leases}),b=fixture({leases,binding:binding('other.role')});
  await Promise.all([a.runtime.ready,b.runtime.ready]);
  a.b.profile.profileId=randomUUID();a.b.pack.characterId='changed.role';
  assert.equal(a.runtime.context.pack.characterId,'test.companion');assert.ok(Object.isFrozen(a.runtime.context.instance));
  a.scope.commit(()=>a.calls.push('change-A'));b.scope.commit(()=>b.calls.push('change-B'));
  assert.equal((await a.runtime.close()).phase,'stopped');assert.equal(a.runtime.view().writable,false);
  assert.equal(b.runtime.view().phase,'ready');b.runtime.show();assert.deepEqual(b.calls,['start','change-B','show']);
  assert.throws(()=>a.scope.commit(()=>a.calls.push('late-A')),{code:'scope-stopped'});
  const next=fixture({leases,binding:rebound(a.runtime.context)});await next.runtime.ready;
  await a.runtime.close();assert.equal(next.runtime.view().writable,true);
  await Promise.all([b.runtime.close(),next.runtime.close()]);
});
test('partial synchronous construction failure rolls back owned resources in reverse order without saving',async()=>{
  const b=binding(),leases=new ProfileLeases(),released=[];
  const runtime=createInstanceRuntime({binding:b,leases,create:scope=>{
    scope.own(()=>released.push('first'));scope.own(()=>released.push('second'));throw Error('PRIVATE construction path');
  }});
  const result=await runtime.ready;
  assert.equal(result.phase,'failed');assert.equal(result.reasonCode,'startup-failed');assert.equal(result.writable,false);
  assert.deepEqual(released,['second','first']);assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
  const next=fixture({binding:rebound(b),leases});await next.runtime.ready;await next.runtime.close();
});
test('startup cancellation drains its work and releases resources without saving incomplete state',async()=>{
  const entered=deferred();let f;
  f=fixture({adapter:{start:()=>{entered.resolve();return new Promise(resolve=>f.scope.signal.addEventListener('abort',resolve,{once:true}));}}});
  await entered.promise;
  const result=await f.runtime.cancel();assert.equal(result.phase,'cancelled');assert.equal(result.writable,false);
  assert.deepEqual(f.calls,['quiesce','release']);assert.equal((await f.runtime.ready).phase,'cancelled');
});
test('an uncooperative startup retains ownership until it really ends and cannot commit after cancellation',async()=>{
  const pending=deferred(),entered=deferred();
  const f=fixture({timeoutMs:25,adapter:{start:()=>{entered.resolve();return pending.promise;}}});await entered.promise;
  const result=await f.runtime.cancel();assert.equal(result.phase,'stop-blocked');assert.equal(result.reasonCode,'task-timeout');
  assert.equal(result.writable,true);assert.equal(f.calls.includes('release'),false);
  assert.throws(()=>f.scope.commit(()=>f.calls.push('late')),{code:'scope-stopped'});
  assert.throws(()=>fixture({binding:rebound(f.b),leases:f.leases}),{code:'profile-busy'});
  pending.resolve();await turn();assert.equal((await f.runtime.close()).phase,'cancelled');
  assert.deepEqual(f.calls,['quiesce','release']);
});
test('startup deadline aborts a cooperative adapter without saving incomplete state',async()=>{
  let f;f=fixture({timeoutMs:25,adapter:{start:()=>new Promise(resolve=>f.scope.signal.addEventListener('abort',resolve,{once:true}))}});
  const result=await f.runtime.ready;assert.equal(result.phase,'failed');assert.equal(result.reasonCode,'startup-timeout');
  assert.equal(result.writable,false);assert.deepEqual(f.calls,['quiesce','release']);
});
test('an invalid asynchronous constructor is observed and cannot release its lease while still pending',async()=>{
  const pending=deferred(),b=binding(),leases=new ProfileLeases();
  const runtime=createInstanceRuntime({binding:b,leases,timeoutMs:25,create:()=>pending.promise});
  assert.equal((await runtime.ready).phase,'stop-blocked');assert.equal(runtime.view().writable,true);
  pending.reject(Error('invalid async construction'));await turn();
  assert.equal((await runtime.close()).phase,'failed');assert.equal(runtime.view().writable,false);
});
test('cancelled close confirmation leaves the running scope intact and allows a later close',async()=>{
  let approve=false;const f=fixture({adapter:{confirmClose:()=>approve}});await f.runtime.ready;
  const result=await f.runtime.close();assert.equal(result.phase,'ready');assert.equal(result.cancelled,true);
  assert.equal(f.scope.signal.aborted,false);assert.deepEqual(f.calls,['start']);
  f.scope.commit(()=>f.calls.push('still-running'));approve=true;
  assert.equal((await f.runtime.close()).phase,'stopped');assert.deepEqual(f.calls,['start','still-running','quiesce','save','release']);
});
test('concurrent closes share confirmation and shutdown, including reentrant observers',async()=>{
  const confirm=deferred();let confirms=0,again;
  const f=fixture({adapter:{confirmClose:()=>{confirms++;return confirm.promise;}},onChange:view=>{if(view.phase==='confirming')again=f.runtime.close();}});
  await f.runtime.ready;const one=f.runtime.close(),two=f.runtime.close();assert.equal(one,two);await turn();assert.equal(again,one);
  confirm.resolve(true);await Promise.all([one,two]);await f.runtime.close();
  assert.equal(confirms,1);assert.deepEqual(f.calls,['start','quiesce','save','release']);
});
test('save failure pauses the instance and retains its lease and resources until an explicit successful retry',async()=>{
  let saves=0;const f=fixture({adapter:{save:({commit})=>{if(++saves===1)throw Error('PRIVATE disk path');commit(()=>f.calls.push('saved-on-retry'));}}});
  await f.runtime.ready;const failed=await f.runtime.close();assert.equal(failed.phase,'save-failed');assert.equal(failed.writable,true);
  assert.equal(failed.accepting,false);assert.equal(f.scope.signal.aborted,true);assert.equal(f.calls.includes('release'),false);
  assert.throws(()=>f.scope.task(()=>{}),{code:'scope-stopped'});assert.doesNotMatch(JSON.stringify(failed),/PRIVATE/);
  assert.equal((await f.runtime.close()).phase,'stopped');assert.deepEqual(f.calls,['start','quiesce','saved-on-retry','release']);
});
test('late task results cannot write, and a task timeout blocks saving and lease handover',async()=>{
  const f=fixture({timeoutMs:25});await f.runtime.ready;const work=deferred(),entered=deferred();
  const task=f.scope.task(async({commit,signal})=>{entered.resolve(signal);await work.promise;commit(()=>f.calls.push('late-write'));});
  const signal=await entered.promise;assert.equal(signal.aborted,false);
  assert.equal((await f.runtime.close()).phase,'stop-blocked');assert.equal(signal.aborted,true);
  assert.equal(f.calls.includes('save'),false);assert.equal(f.runtime.view().writable,true);
  work.resolve();await assert.rejects(task,{code:'scope-stopped'});
  assert.equal((await f.runtime.close()).phase,'stopped');assert.equal(f.calls.includes('late-write'),false);
});
test('a timed out save cannot use its old commit capability or overlap a retry',async()=>{
  const pending=deferred();let staleCommit,saves=0;
  const f=fixture({timeoutMs:25,adapter:{save:({commit})=>{
    saves++;if(saves===1){staleCommit=commit;return pending.promise;}commit(()=>f.calls.push('new-save'));
  }}});await f.runtime.ready;
  assert.equal((await f.runtime.close()).reasonCode,'save-timeout');
  assert.throws(()=>staleCommit(()=>f.calls.push('stale-save')),{code:'scope-stopped'});
  assert.equal((await f.runtime.close()).phase,'stop-blocked');assert.equal(saves,1);
  pending.resolve();await turn();assert.equal((await f.runtime.close()).phase,'stopped');assert.equal(saves,2);
  assert.equal(f.calls.includes('stale-save'),false);
});
test('failed and timed out disposals preserve the writer; retries never repeat a successful release',async()=>{
  const b=binding(),leases=new ProfileLeases(),pending=deferred(),calls=[];let attempts=0;
  const runtime=createInstanceRuntime({binding:b,leases,timeoutMs:25,create:scope=>{
    scope.own(()=>{calls.push('first');if(++attempts===1)throw Error('release failed');});
    scope.own(()=>{calls.push('second');return pending.promise;});
    scope.own(()=>{calls.push('third');assert.throws(()=>scope.own(()=>{}),{code:'scope-stopped'});});
    return {start(){},save(){}};
  }});await runtime.ready;
  assert.equal((await runtime.close()).phase,'dispose-failed');assert.deepEqual(calls,['third','second','first']);
  assert.equal(runtime.view().writable,true);assert.throws(()=>fixture({binding:rebound(b),leases}),{code:'profile-busy'});
  pending.resolve();await turn();assert.equal((await runtime.close()).phase,'stopped');
  assert.deepEqual(calls,['third','second','first','first']);assert.equal(runtime.view().writable,false);
});
test('observer errors cannot break shutdown, while an adapter stop error prevents unsafe handover',async()=>{
  const observer=fixture({onChange:()=>{throw Error('observer');}});await observer.runtime.ready;
  assert.equal((await observer.runtime.close()).phase,'stopped');
  const f=fixture({adapter:{quiesce:()=>{throw Error('PRIVATE stop failure');}}});await f.runtime.ready;
  const result=await f.runtime.close();assert.equal(result.phase,'stop-blocked');assert.equal(result.reasonCode,'stop-failed');
  assert.equal(result.writable,true);assert.equal(f.calls.includes('save'),false);assert.equal(f.calls.includes('release'),false);
});
test('restore startup rejection retains a public reason and releases partial resources without saving',async()=>{
  const f=fixture({adapter:{start:()=>{throw Object.assign(Error('private disk path'),{code:'restore-failed'});}}});
  const result=await f.runtime.ready;assert.equal(result.phase,'failed');assert.equal(result.reasonCode,'restore-failed');assert.equal(result.writable,false);assert.equal(f.calls.includes('save'),false);assert.ok(f.calls.includes('release'));assert.doesNotMatch(JSON.stringify(result),/private disk path/);
});
test('explicit resumable stop retries the failed stage without redoing successful stages or overlapping',async()=>{
  const {createStopStages}=require('../../dist/runtime/platform/stop-stages.cjs');const calls=[],held=deferred();let attempts=0;
  const resume=createStopStages([()=>calls.push('input'),async()=>{calls.push('cleanup');if(++attempts===1)throw Error('fault');await held.promise;},()=>calls.push('drain')]);
  const f=fixture({timeoutMs:25,adapter:{quiesce:resume,retryQuiesce:resume}});await f.runtime.ready;
  assert.equal((await f.runtime.close()).reasonCode,'stop-failed');assert.equal(f.runtime.view().writable,true);
  assert.equal((await f.runtime.close()).reasonCode,'task-timeout');assert.equal((await f.runtime.close()).reasonCode,'task-timeout');
  assert.deepEqual(calls,['input','cleanup','cleanup']);assert.ok(!f.calls.includes('save'));
  held.resolve();await turn();assert.equal((await f.runtime.close()).phase,'stopped');assert.deepEqual(calls,['input','cleanup','cleanup','drain']);
  await f.runtime.close();assert.equal(f.calls.filter(c=>c==='save').length,1);
});
