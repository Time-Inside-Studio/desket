// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
// Fixed synthetic cases only: this tool never opens a profile or calls a model.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const Search=require('../dist/runtime/memory-search.cjs');
const Facts=(()=>{try{return require('../dist/runtime/memory-recall-facts.cjs');}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;return require('../dist/runtime/memory-concepts.cjs');}})();
const file=path.resolve(__dirname,'../test/fixtures/memory-enhancement-cases.json');
const fixture=JSON.parse(fs.readFileSync(file,'utf8'));
const rows=values=>values.map((m,i)=>({id:'m',topics:[],importance:50,updated:1,mentions:0,created:1,sources:['synthetic'],pinned:false,...m}));
function run(item){
  const memories=rows(item.records||[{text:item.text,topics:item.topics||[],pinned:!!item.pinned}]);
  const index=new Search.MemorySearch(memories),actual=index.search(item.query).map(m=>m.id),items=Facts.items(memories);
  const missing=item.expected.filter(id=>!actual.includes(id)),unexpected=actual.filter(id=>!item.expected.includes(id));
  const classifications=[];
  for(const [key,field,wanted] of [['constraints','constraint',true],['notConstraints','constraint',false],['conflicts','conflict',true],['notConflicts','conflict',false]])for(const id of item[key]||[])if(!!items.find(m=>m.id===id)?.[field]!==wanted)classifications.push({id,field,wanted});
  return {name:item.name,group:item.group||'original',expected:item.expected,actual,missing,unexpected,classifications,passed:!missing.length&&!unexpected.length&&!classifications.length,explanation:typeof index.explain==='function'?index.explain(item.query):null};
}
function timing(run){for(let i=0;i<10;i++)run();const samples=[];for(let i=0;i<100;i++){const start=performance.now();run();samples.push(performance.now()-start);}samples.sort((a,b)=>a-b);return {samples:100,p50Ms:samples[50],p95Ms:samples[95]};}
const cases=[...fixture,...require('../test/fixtures/memory-search-cases.json')].map(run);
const performanceResults=[100,1000].map(count=>{
  const memories=rows(Array.from({length:count},(_,i)=>({id:'m'+i,text:'合成资料 '+i+' 用户喜欢 product'+i,topics:['topic'+i%13]})));
  const start=performance.now(),index=new Search.MemorySearch(memories),buildMs=performance.now()-start;
  const hot=timing(()=>index.search('product42'));index.healthy=false;
  return {count,buildMs,hot,fallback:timing(()=>index.search('product42'))};
});
const report={syntheticOnly:true,fixtureSha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),node:process.version,platform:os.platform(),cpu:os.cpus()[0].model,cases,performance:performanceResults,totals:{count:cases.length,passed:cases.filter(c=>c.passed).length,missing:cases.reduce((n,c)=>n+c.missing.length,0),unexpected:cases.reduce((n,c)=>n+c.unexpected.length,0),classificationErrors:cases.reduce((n,c)=>n+c.classifications.length,0)},newDependencies:0,retrievalModelCalls:0,retrievalModelTokens:0};
const target=process.argv[2];if(!target)throw Error('Specify a fresh report path');if(fs.existsSync(target))throw Error('Report already exists');fs.mkdirSync(path.dirname(path.resolve(target)),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2));console.log(JSON.stringify({report:target,totals:report.totals,performance:performanceResults}));
