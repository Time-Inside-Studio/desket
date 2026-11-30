// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createWorldCoordinator}=require('../../dist/runtime/platform/world-coordinator.cjs');
const {Reactions}=require('../../dist/runtime/platform/generic-interaction/engine.cjs');
const {dispatchWithWorldLease}=require('../../dist/runtime/platform/generic-interaction/world-lease.cjs');
const drain=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 let now=1000,release;const world=createWorldCoordinator({autoTick:false,now:()=>now}),rows=[],shown=[];
 for(let i=0;i<3;i++){const row={id:'r'+i,name:'角色'+i,characterId:'role.'+i,bounds:{x:40+i*80,y:200,width:140,height:180},shape:{x:20,y:20,width:80,height:100},area:{x:0,y:0,width:1200,height:600},displayId:'1',visible:true,enabled:true,busy:false,locked:false,dragging:false,sleeping:false,revision:0,capabilities:{expressions:['neutral']},profile:{traits:[],speech:[],relationships:[]}};rows.push(row);world.register(row.id,{read:()=>row,apply:b=>row.bounds=b});}
 world.contact({a:'r0',b:'r1',axis:'x',sign:1,pressure:12});
 const reactions=new Reactions({rows:()=>rows.map(r=>({...r,generation:world.roles.get(r.id)?.generation})),now:()=>now,present:(id,v)=>{shown.push(id);return new Promise(resolve=>{release=resolve;});},clear:()=>{}});
 return {world,rows,reactions,shown,release:()=>release?.({status:'presented'}),event:{kind:'push',ids:['r0','r1'],key:'r0|r1'},close(){reactions.close();world.close();}};
}
test('completion releases exactly the direct pair and suppresses unreserved observers',async()=>{const f=fixture();try{const controller=new AbortController(),task=dispatchWithWorldLease({...f,signal:controller.signal,deadline:100000});await drain();assert.equal(f.world.locks.size,2);assert.equal(f.world.locks.has('r2'),false);assert.throws(()=>f.world.start({instanceIds:['r0','r2']}),/忙碌/);f.release();await drain();f.release();assert.equal((await task.done).status,'completed');assert.deepEqual(f.shown,['r0','r1']);assert.equal(f.world.locks.size,0);assert.equal(f.world.sessions.size,0);}finally{f.close();}});
test('contact loss cancels pending work and late receipt cannot revive it',async()=>{const f=fixture();try{const task=dispatchWithWorldLease({...f,signal:new AbortController().signal,deadline:100000});await drain();const old=f.release;f.world.clearContact('r0|r1',f.world.contacts.get('r0|r1'));assert.equal((await task.done).status,'cancelled');old();await drain();assert.deepEqual(f.shown,['r0']);assert.equal(f.world.locks.size,0);assert.equal(f.world.sessions.size,0);}finally{f.close();}});
test('rejected and throwing dispatch leave no world leases',()=>{for(const mode of ['reject','throw']){const f=fixture();try{f.reactions.dispatch=()=>{if(mode==='throw')throw Error('failure');return null;};const args={...f,signal:new AbortController().signal,deadline:100000};if(mode==='throw')assert.throws(()=>dispatchWithWorldLease(args),/failure/);else assert.equal(dispatchWithWorldLease(args),null);assert.equal(f.world.locks.size,0);assert.equal(f.world.sessions.size,0);}finally{f.close();}}});
