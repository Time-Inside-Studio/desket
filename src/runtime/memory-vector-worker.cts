const {parentPort}=require('node:worker_threads');
parentPort.on('message',({id,query,rows})=>{
  const norm=Math.sqrt(query.reduce((s,n)=>s+n*n,0));
  const scores=rows.map(({key,vector})=>{let dot=0,normB=0;for(let i=0;i<query.length;i++){dot+=query[i]*vector[i];normB+=vector[i]*vector[i];}return {key,score:norm&&normB?dot/(norm*Math.sqrt(normB)):0};}).filter(r=>Number.isFinite(r.score)).sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key));
  parentPort.postMessage({id,scores});
});
