// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),S=require('../../dist/runtime/platform/package-task-schedule.cjs');
test('durable deadline survives a restart and coalesces missed intervals',()=>{
 let disk=S.next(100000,60000);assert.equal(S.delay(disk,130000),30000);assert.equal(S.delay(disk,400000),0);
 assert.equal(S.claim(disk,400000,value=>{disk=value;}),true);assert.deepEqual(disk,{intervalMs:60000,nextDue:460000});
 assert.equal(S.claim(disk,400001,()=>assert.fail('early dispatch')),false);assert.equal(S.delay(disk,400001),59999);
});
test('failed durable claim does not permit dispatch and retains the previous deadline',()=>{
 const disk=S.next(100000,60000),before=structuredClone(disk);let dispatches=0;
 assert.throws(()=>{if(S.claim(disk,160000,()=>{throw Error('disk failure');}))dispatches++;},/disk failure/);
 assert.equal(dispatches,0);assert.deepEqual(disk,before);
});
test('damaged state and invalid clocks fail closed; clock rollback cannot create an unbounded timer',()=>{
 for(const row of [null,{intervalMs:1,nextDue:1},{intervalMs:60000,nextDue:-1},{intervalMs:60000,nextDue:1,extra:true}])assert.throws(()=>S.delay(row,0),/pkg-task-schedule-damaged/);
 assert.throws(()=>S.next(Number.MAX_SAFE_INTEGER,60000),/pkg-task-schedule-clock/);
 assert.equal(S.delay({intervalMs:60000,nextDue:1000000},0),60000);
});
