// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Synthetic-only benchmark. No user store or persisted search index is opened.
const {performance}=require('node:perf_hooks');
const {MemorySearch,legacyRetrieve}=require('../dist/runtime/memory-search.cjs');
function measure(run){const samples=[];for(let i=0;i<10;i++)run();for(let i=0;i<100;i++){const start=performance.now();run();samples.push(performance.now()-start);}samples.sort((a,b)=>a-b);return {medianMs:samples[50],p95Ms:samples[95]};}
const results=[100,500,1000].map(count=>{
  const data={memories:Array.from({length:count},(_,i)=>({id:'synthetic-'+i,text:'合成资料 '+i+' 用户喜欢 product'+i,topics:['topic'+i%13],importance:50,updated:i}))};
  const start=performance.now(),index=new MemorySearch(data.memories),buildMs=performance.now()-start;
  return {count,buildMs,indexed:measure(()=>index.search('product42')),legacy:measure(()=>legacyRetrieve(data,'product42'))};
});
console.log(JSON.stringify({synthetic:true,node:process.version,results},null,2));
