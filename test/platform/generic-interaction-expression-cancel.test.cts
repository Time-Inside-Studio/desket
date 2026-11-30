// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {generate}=require('../../dist/runtime/platform/generic-interaction/expression.cjs');
function input(signal){return {role:{id:'a',name:'甲',characterId:'a',profile:{relationships:[],traits:[],speech:[]},capabilities:{expressions:['neutral']}},response:{text:'你好。',silent:false,part:'upper',emotion:'neutral'},event:{kind:'seat',phase:'start',ids:['a','b'],roles:[{id:'a',characterId:'a',name:'甲'},{id:'b',characterId:'b',name:'乙'}]},config:{enabled:true},signal,timeoutMs:10000};}
test('already cancelled expression does not invoke the planner, including offline mode',async()=>{
 const controller=new AbortController();controller.abort();let calls=0;
 for(const config of [{enabled:true},{enabled:false}])await assert.rejects(generate({...input(controller.signal),config,planner:()=>{calls++;}}),/cancelled/);
 assert.equal(calls,0);
});
test('cancellation during synchronous planner startup settles promptly despite uncooperative planner',async()=>{
 const controller=new AbortController();let called=0;
 const task=generate({...input(controller.signal),planner:()=>{called++;controller.abort();return new Promise(()=>{});}});
 let timer;try{await assert.rejects(Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('did not settle')),250);})]),/cancelled/);}finally{clearTimeout(timer);}
 assert.equal(called,1);
});
test('late planner result cannot turn cancellation into an expression',async()=>{
 const controller=new AbortController();let resolve;
 const task=generate({...input(controller.signal),planner:()=>new Promise(r=>{resolve=r;})});
 controller.abort();resolve({segments:[{start:0,end:3,emotion:'neutral'}]});
 await assert.rejects(task,/cancelled/);
});
