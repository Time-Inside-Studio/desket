// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {createSaveBoundary}=require('../../dist/runtime/platform/save-boundary.cjs');
test('a journal failure retains completed state and log commits and retries only the unfinished category',async()=>{
  const calls=[];let fail=true;const save=createSaveBoundary({state:({closing})=>calls.push('state:'+closing),logs:()=>calls.push('logs'),journal:async()=>{calls.push('journal');if(fail)throw Error('ENOSPC fixture');}}),commit=fn=>fn();
  await assert.rejects(save.close({commit}),/ENOSPC/);assert.deepEqual(calls,['state:true','logs','journal']);
  fail=false;await save.close({commit});await save.close({commit});assert.deepEqual(calls,['state:true','logs','journal','journal']);
});
test('backup ignores unselected failures and takes a fresh selected snapshot on every export',async()=>{
  let states=0,journals=0;const save=createSaveBoundary({state:({closing})=>{assert.equal(closing,false);states++;},logs:()=>{throw Error('diagnostics excluded');},journal:async()=>{journals++;throw Error('journal fixture');}});
  await save.backup(['state']);await save.backup(['companion','worldbook','story','art','library']);await save.backup(['state']);assert.equal(states,2);assert.equal(journals,0);
  await assert.rejects(save.backup(['journal']),/journal fixture/);assert.equal(journals,1);
});
test('a late journal completion cannot reuse an expired save lease to authorize shutdown',async()=>{
  let finish,valid=true,states=0;const save=createSaveBoundary({state:()=>{states++;},logs(){},journal:()=>new Promise(r=>{finish=r;})}),commit=fn=>{if(!valid)throw Error('scope-stopped');return fn();};
  const first=save.close({commit});for(let i=0;i<3;i++)await new Promise(r=>setImmediate(r));valid=false;finish();await assert.rejects(first,/scope-stopped/);
  valid=true;const second=save.close({commit});await new Promise(r=>setImmediate(r));finish();await second;assert.equal(states,1);
});
