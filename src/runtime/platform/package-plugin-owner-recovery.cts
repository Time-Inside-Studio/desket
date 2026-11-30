'use strict';
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),A=require('./package-archive.cjs');

async function inspect(registry,host,archive){
 const verified=await A.verify(path.resolve(archive),registry.options),manifest=verified.manifest;
 C.need(manifest.packageType==='function-plugin'&&verified.trust.status==='trusted','pkg-untrusted-publisher');C.compatible(manifest,registry.options);
 const key=C.key(manifest),reference=registry.state.pluginData?.[key];
 C.need(reference&&!registry.state.pluginDataOwners?.[key]&&!registry.state.records.some(r=>C.key(r.manifest)===key),'pkg-plugin-data-owner-not-orphan');
 const file=host.dataFile(reference),raw=P.read(file,128*1024),data=C.parse(raw);
 C.need(Number.isSafeInteger(data.dataVersion),'pkg-plugin-data-damaged');host.loadData({manifest},reference);C.need(P.read(file,128*1024).equals(raw),'pkg-source-changed');
 const trusted=registry.options.trustedKeys.get(verified.trust.keyId);C.need(trusted?.publisherId===manifest.publisherId&&!registry.options.revokedKeyIds.has(verified.trust.keyId),'pkg-untrusted-publisher');
 const publicKey=trusted.publicKey?.type==='public'?trusted.publicKey:crypto.createPublicKey(trusted.publicKey);
 const keyFingerprint=crypto.createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex');
 return {key,reference,archive:path.resolve(archive),archiveHash:verified.archiveHash,contentHash:verified.contentHash,publisherId:manifest.publisherId,keyId:verified.trust.keyId,keyFingerprint,packageId:manifest.packageId,name:manifest.name,version:manifest.version,dataVersion:data.dataVersion,dataHash:C.digest(raw),generation:registry.state.generation};
}
async function preview(registry,host,archive){
 registry.ready();return registry.withAsyncLock(async()=>{registry.recover();registry.load();return inspect(registry,host,archive);});
}
async function confirm(registry,host,expected,guard=()=>{}){
 registry.ready();return registry.withAsyncLock(async()=>{
  registry.recover();registry.load();C.need(registry.state.generation===expected.generation,'pkg-revision-conflict');
  const current=await inspect(registry,host,expected.archive);
  C.need(C.canonical(current)===C.canonical(expected),'pkg-plugin-data-owner-changed');
  const next=structuredClone(registry.state);next.pluginDataOwners={...(next.pluginDataOwners||{}),[current.key]:current.publisherId};
  return registry.commit(next,undefined,()=>{
   guard();const trusted=registry.options.trustedKeys.get(current.keyId);
   C.need(trusted?.publisherId===current.publisherId&&!registry.options.revokedKeyIds.has(current.keyId),'pkg-untrusted-publisher');
   const publicKey=trusted.publicKey?.type==='public'?trusted.publicKey:crypto.createPublicKey(trusted.publicKey);
   C.need(crypto.createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex')===current.keyFingerprint,'pkg-plugin-data-owner-changed');
   C.need(C.digest(P.read(host.dataFile(current.reference),128*1024))===current.dataHash,'pkg-plugin-data-owner-changed');
  });
 });
}
module.exports={preview,confirm};
