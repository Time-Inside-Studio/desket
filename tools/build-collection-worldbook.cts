// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const M=require('../dist/runtime/collection-worldbook-model.cjs');
const DIGEST='3adc5a1511a8f204ab39bf5d5280e118c4524264376fcc8627ed8a58788cf397';
const DEFAULT_INPUT=path.resolve(__dirname,'../review-inputs/series-canon/example-work/pilot-v1.json');
function build(file=DEFAULT_INPUT){const raw=fs.readFileSync(file),digest=crypto.createHash('sha256').update(raw).digest('hex');if(digest!==DIGEST)throw Error('审定来源摘要变化，需要重新审核');const data=JSON.parse(raw),base=M.baseFrom(data),entries=base.entries.filter(e=>e.eligibility==='reviewed');const sources={};for(const r of data.records.filter(r=>entries.some(e=>e.id===r.id)))for(const s of r.sources)sources[s.id]={id:s.id,file:s.file,csvRows:s.csvRows,sha256:s.sha256,conditionStatus:'pending',calls:s.candidates.map(c=>({event:c.event,command:c.command,conditionStatus:c.conditionStatus}))};return {format:'pet-series-worldbook-approved',version:1,groupId:M.GROUP,sourceDigest:digest,entries,sources};}
if(require.main===module){const root=path.resolve(__dirname,'..'),value=build(process.argv[2]);fs.writeFileSync(path.join(root,'assets/series-canon/example-work/reviewed-shared-lore.json'),JSON.stringify(value,null,2)+'\n');console.log('Generated '+value.entries.length+' reviewed entries; no original narrative included.');}
function historicalBase(){const {groupId,entries}=require('../assets/series-canon/example-work/reviewed-shared-lore.json');return {groupId,version:M.hash(entries),entries};}
module.exports={build,DEFAULT_INPUT,historicalBase};
