'use strict';
const path=require('node:path');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),B=require('./package-plugin-backup-contract.cjs');
async function exportOne({registry,host,hash,generation,file,guard=()=>{}}){
 C.need(typeof file==='string'&&path.isAbsolute(file)&&file.toLowerCase().endsWith('.pet-plugin-data-backup'),'pkg-input');registry.ready();
 return registry.withAsyncLock(async()=>{
  registry.recover();registry.load();C.need(registry.state.generation===generation,'pkg-revision-conflict');
  const record=registry.state.records.find(r=>r.contentHash===hash&&r.manifest.packageType==='function-plugin');C.need(record,'pkg-plugin-not-installed');const key=C.key(record.manifest),ref=registry.state.pluginData?.[key];
  C.need(!registry.state.active[key]&&!host.live.has(key),'pkg-plugin-active');C.need(ref,'pkg-plugin-data-reference');await registry.verifyObject(record);guard();
  const data=C.parse(P.read(host.dataFile(ref),128*1024)),m=record.manifest;C.need(data.dataVersion>=m.data.readMin&&data.dataVersion<=m.data.readMax,'pkg-data-incompatible');
  const raw=C.bytes(B.create([{packageId:m.packageId,publisherId:m.publisherId,contentHash:hash,data}]));C.need(raw.length<=C.LIMITS.metadata,'pkg-metadata-size');guard();P.writeNew(file,raw,{cleanupOnFailure:true});return {ok:true,bytes:raw.length};
 });
}
function read(file){C.need(typeof file==='string'&&path.isAbsolute(file),'pkg-input');return B.verify(C.parse(P.read(file)));}
function decision(registry,archive,identities){const item=archive.items[0],record=registry.state.records.find(r=>r.manifest.packageType==='function-plugin'&&r.manifest.packageId===item.packageId&&r.contentHash===item.contentHash),m=record?.manifest,key=m&&C.key(m),installed=record?[{packageId:m.packageId,publisherId:m.publisherId,contentHash:record.contentHash,hasData:!!registry.state.pluginData?.[key],active:!!registry.state.active[key],readMin:m.data.readMin,readMax:m.data.readMax}]:[];return B.plan(archive,installed,identities())[0];}
module.exports={exportOne,read,decision};
