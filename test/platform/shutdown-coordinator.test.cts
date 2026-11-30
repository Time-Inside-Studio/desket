// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {createActivityGate}=require('../../dist/runtime/platform/activity-gate.cjs'),{createShutdownCoordinator}=require('../../dist/runtime/platform/shutdown-coordinator.cjs');
const turn=()=>new Promise(r=>setImmediate(r));
function fixture(options={}){
  const gate=createActivityGate({timeoutMs:20}),calls=[];
  const coordinator=createShutdownCoordinator({gate,prepareForms:async()=>{calls.push('forms');return true;},stopRole:async()=>{calls.push('role');return {closed:true};},disposePlugins:async()=>{calls.push('plugins');},...options});
  return {gate,calls,coordinator};
}
test('host probes are cancelled and drained before forms; confirmation can save but new import is refused',async()=>{
  let f;f=fixture({prepareForms:async()=>{
    assert.equal(f.gate.view().pending,0);const save=f.gate.enter({form:true});save.check();save.close();assert.throws(()=>f.gate.enter(),/退出/);return true;
  }});
  const probe=f.gate.enter();probe.signal.addEventListener('abort',()=>setImmediate(()=>probe.close()),{once:true});
  assert.equal((await f.coordinator.prepare()).ready,true);assert.equal(probe.signal.aborted,true);assert.deepEqual(f.calls,['role','plugins']);assert.equal(f.gate.view().mode,'frozen');
});
test('an unsettled host operation blocks shutdown; a retry joins its completion before saving',async()=>{
  const f=fixture(),task=f.gate.enter();let result=await f.coordinator.prepare('update');assert.equal(result.ready,false);assert.match(result.error,/未完成/);assert.deepEqual(f.calls,[]);assert.equal(f.gate.view().mode,'frozen');
  task.close();result=await f.coordinator.prepare('update');assert.equal(result.ready,true);assert.deepEqual(f.calls,['forms','role','plugins']);
});
test('cancelling either form or role confirmation reopens admission without releasing plugins',async()=>{
  for(const cancel of ['form','role']){
    let releases=0;
    const f=fixture({prepareForms:async()=>cancel!=='form',stopRole:async()=>({cancelled:true}),disposePlugins:async()=>{releases++;}});
    assert.equal((await f.coordinator.prepare()).cancelled,true);assert.equal(f.coordinator.view().phase,'idle');const ticket=f.gate.enter();ticket.close();assert.equal(releases,0);
  }
});
test('save failure holds the barrier and plugin failure retries without saving a completed role again',async()=>{
  let saves=0,releases=0;const f=fixture({stopRole:async()=>++saves===1?{error:'未完整保存'}:{closed:true},disposePlugins:async()=>{if(++releases===1)throw Error('release fixture');}});
  assert.equal((await f.coordinator.prepare()).ready,false);assert.equal(releases,0);assert.throws(()=>f.gate.enter(),/退出/);
  assert.equal((await f.coordinator.prepare()).ready,false);assert.equal(saves,2);
  assert.equal((await f.coordinator.prepare()).ready,true);assert.equal(saves,2);assert.equal(releases,2);
  assert.equal((await f.coordinator.prepare()).ready,true);assert.equal(releases,2);
});
test('duplicate requests coalesce and quit cannot take over a pending update barrier',async()=>{
  let release,forms=0;const f=fixture({prepareForms:()=>{forms++;return new Promise(r=>{release=r;});}}),a=f.coordinator.prepare('update'),b=f.coordinator.prepare('update');assert.equal(a,b);await turn();
  assert.equal((await f.coordinator.prepare('quit')).ready,false);release(true);assert.equal((await a).ready,true);assert.equal(forms,1);
});
