'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),B=require('./package-plugin-backup-contract.cjs');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function allowed(registry){P.safe(registry.root,{directory:true});}
function installed(record,state){const m=record.manifest,key=C.key(m);return {packageId:m.packageId,publisherId:m.publisherId,contentHash:record.contentHash,hasData:!!state.pluginData?.[key],active:!!state.active[key],readMin:m.data.readMin,readMax:m.data.readMax};}
function inspectOverview(registry){
 allowed(registry);registry.ready();return registry.withLock(()=>{
  registry.recover();registry.load();const root=path.join(registry.root,'plugin-data'),items=[];let temporaryWrites=0;if(!fs.existsSync(root))return {items,temporaryWrites};P.safe(root,{directory:true});
  for(const entry of fs.readdirSync(root,{withFileTypes:true})){
   if(!entry.isDirectory()||!uuid.test(entry.name))continue;
   const folder=path.join(root,entry.name),marker=path.join(folder,'restore.pet-plugin-data-backup');P.safe(folder,{directory:true});const referenced=Object.values(registry.state.pluginData||{}).includes(entry.name);
   // Directory entries only: do not open or follow a possible private file.
   // A writer may still be active, so this is a snapshot, not a recovery verdict.
   for(const file of fs.readdirSync(folder,{withFileTypes:true}))if(file.isFile()&&file.name.startsWith('store.json.tmp-')&&uuid.test(file.name.slice('store.json.tmp-'.length)))temporaryWrites++;
   if(!fs.existsSync(marker)){if(!referenced)items.push({reference:entry.name,referenced:false,integrity:'unmarked',packageId:null,publisherId:null,sha256:null});continue;}
   let integrity='invalid',packageId=null,publisherId=null,sha256=null;
   let resetTaskSchedules=false;try{const archive=B.verify(C.parse(P.read(marker))),file=path.join(folder,'store.json');if(archive.items.length===1){packageId=archive.items[0].packageId;publisherId=archive.items[0].publisherId;sha256=archive.sha256;const restored=B.restoreData(archive,packageId);resetTaskSchedules=restored.resetTaskSchedules;if(fs.existsSync(file)){const raw=P.read(file);integrity=C.digest(raw)===C.digest(C.bytes(restored.data))?'complete':'different';}else integrity='missing';}}catch{}
   items.push({reference:entry.name,referenced,integrity,packageId,publisherId,sha256,resetTaskSchedules});
  }
  return {items,temporaryWrites};
 });
}
function inspectPending(registry){return inspectOverview(registry).items;}
async function retryPending({registry,reference,generation,identities,expectedSha256,guard=()=>{}}){
 allowed(registry);registry.ready();C.need(typeof reference==='string'&&uuid.test(reference),'pkg-plugin-data-reference');
 const archive=registry.withLock(()=>{
  registry.recover();registry.load();C.need(registry.state.generation===generation,'pkg-revision-conflict');
  C.need(!Object.values(registry.state.pluginData||{}).includes(reference),'pkg-plugin-data-referenced');
  const marker=path.join(registry.root,'plugin-data',reference,'restore.pet-plugin-data-backup'),value=B.verify(C.parse(P.read(marker)));C.need(value.items.length===1,'pkg-plugin-data-damaged');C.need(value.sha256===expectedSha256,'pkg-source-changed');return value;
 });
 const marker=path.join(registry.root,'plugin-data',reference,'restore.pet-plugin-data-backup');
 const sourceCheck=()=>{const current=B.verify(C.parse(P.read(marker)));C.need(current.items.length===1&&current.sha256===expectedSha256,'pkg-source-changed');};
 return restoreOne({registry,archive,packageId:archive.items[0].packageId,generation,identities,guard,sourceCheck});
}
async function restoreOne({registry,archive,packageId,generation,identities,guard=()=>{},sourceCheck=()=>{}}){
 allowed(registry);const verified=B.verify(archive),item=verified.items.find(r=>r.packageId===packageId);if(!item)throw Error('备份中没有插件');
 let file,marker,markerIdentity,reference;const identity=require('./update-files.cjs').identity;
 const result=await registry.mutate(generation,async next=>{
  const record=next.records.find(r=>r.manifest.packageType==='function-plugin'&&r.manifest.packageId===packageId&&r.contentHash===item.contentHash);
  const state=record?[installed(record,next)]:[];const decision=B.plan(verified,state,identities())[verified.items.findIndex(r=>r.packageId===packageId)];
  if(decision.reason!=='ready')throw Error('无法恢复：'+decision.reason);
  await registry.verifyObject(record);const latest=B.plan(verified,[installed(record,next)],identities())[verified.items.findIndex(r=>r.packageId===packageId)];if(latest.reason!=='ready')throw Error('无法恢复：'+latest.reason);
  reference=crypto.randomUUID();const dataRoot=path.join(registry.root,'plugin-data'),candidate=path.join(dataRoot,reference);P.directory(dataRoot);P.safe(candidate,{missing:true});fs.mkdirSync(candidate);file=path.join(candidate,'store.json');marker=path.join(candidate,'restore.pet-plugin-data-backup');P.writeNew(marker,C.bytes(B.create([item])),{cleanupOnFailure:true});const markerStat=fs.lstatSync(marker);if(markerStat.isFile()&&markerStat.nlink===1&&markerStat.ino)markerIdentity=identity(markerStat);P.writeNew(file,C.bytes(B.restoreData(verified,packageId).data),{cleanupOnFailure:true});
  const final=B.plan(verified,[installed(record,next)],identities())[verified.items.findIndex(r=>r.packageId===packageId)];if(final.reason!=='ready')throw Error('无法恢复：'+final.reason);
  next.pluginData={...(next.pluginData||{}),[C.key(record.manifest)]:reference};next.pluginDataOwners={...(next.pluginDataOwners||{}),[C.key(record.manifest)]:record.manifest.publisherId};
 },()=>{guard();const release=identities.lockForPublication?.();try{sourceCheck();const record=registry.state.records.find(r=>r.manifest.packageType==='function-plugin'&&r.manifest.packageId===packageId&&r.contentHash===item.contentHash);const decision=B.plan(verified,record?[installed(record,registry.state)]:[],identities())[verified.items.findIndex(r=>r.packageId===packageId)];if(decision.reason!=='ready')throw Error('无法恢复：'+decision.reason);release?.verify?.();return release;}catch(error){try{release?.();}catch{}throw error;}});if(marker&&markerIdentity)try{P.safe(marker);const stat=fs.lstatSync(marker);if(stat.isFile()&&stat.nlink===1&&stat.ino&&identity(stat)===markerIdentity)fs.unlinkSync(marker);}catch{}return result;
}
module.exports={restoreOne,inspectPending,inspectOverview,retryPending};
