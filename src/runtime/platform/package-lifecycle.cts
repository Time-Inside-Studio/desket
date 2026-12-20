// @ts-nocheck — Existing JavaScript contracts need explicit types.
const C=require('./package-contract.cjs');
const D=require('./package-dependencies.cjs');
function createLifecycle(registry,{validate=async()=>{},beforeChange=async()=>{},afterChange=async()=>{}}={}){
 function record(hash){const value=registry.state.records.find(r=>r.contentHash===hash);C.need(value,'pkg-not-installed');return value;}
 function occupied(r){const users=registry.inUse(r);C.need(Array.isArray(users)&&!users.length,'pkg-in-use',{users});}
 function reverse(next,r){return D.dependents(next.records.filter(x=>next.active[C.key(x.manifest)]===x.contentHash),{...r.manifest,version:r.manifest.version});}
 async function activateMany(hashes,generation,guard=()=>{}){
  const result=await registry.mutate(generation,async next=>{
   const replaced=[];
   for(const hash of hashes){
    const r=record(hash),key=C.key(r.manifest);
    C.need(r.manifest.packageType!=='engine-update','pkg-use-engine-updater');
    const old=next.records.find(x=>x.contentHash===next.active[key]);
    occupied(r);if(old&&old.contentHash!==hash){occupied(old);replaced.push(old);
     if(r.manifest.packageType==='function-plugin')C.need(r.manifest.data.readMin<=old.manifest.data.write&&old.manifest.data.write<=r.manifest.data.readMax,'pkg-data-incompatible');}
    await registry.verifyObject(r);C.compatible(r.manifest,registry.options);
    for(const lock of r.locks){const dependency=next.records.find(x=>x.contentHash===lock.sha256)|| (await registry.available()).find(x=>x.contentHash===lock.sha256);C.need(dependency,'pkg-dependency-missing');
     if(lock.packageType==='function-plugin')C.need(next.active[C.key(lock)]===lock.sha256,'pkg-dependency-inactive');}
    if(r.manifest.contentKind==='theme')for(const other of next.records){
     const target=r.manifest.target,previous=other.manifest.target;
     if(other.contentHash!==hash&&other.manifest.contentKind==='theme'&&previous.characterId===target.characterId&&
      previous.groupId===target.groupId&&next.active[C.key(other.manifest)]===other.contentHash){
      occupied(other);replaced.push(other);delete next.active[C.key(other.manifest)];
     }
    }
    await validate(r,old,hashes.length>1?{locks:r.locks,incoming:[]}:undefined);
    await beforeChange('activate',r,old);
    next.active[key]=hash;
   }
   // An extension and the character it pins may move together in one commit.
   for(const old of replaced)C.need(!reverse(next,old).length,'pkg-required-by-active');
  },guard);
  for(const hash of hashes)await afterChange('activate',record(hash));
  return result;
 }
 return {
  activate:(hash,generation)=>activateMany([hash],generation),
  activateMany,
  async deactivate(hash,generation){
   let removed;
   const result=await registry.mutate(generation,async next=>{const r=record(hash);removed=r;occupied(r);C.need(!reverse(next,r).length,'pkg-required-by-active');await beforeChange('deactivate',r);if(next.active[C.key(r.manifest)]===hash)delete next.active[C.key(r.manifest)];});
   await afterChange('deactivate',removed);return result;
  },
  async uninstall(hash,generation){
   let removed;
   const result=await registry.mutate(generation,async next=>{const r=record(hash);removed=r;occupied(r);C.need(r.builtin!==true,'pkg-builtin-read-only');
    // Installed inactive consumers also pin resources for reproducible reopen.
    C.need(!D.dependents(next.records,{...r.manifest,version:r.manifest.version}).length,'pkg-required-by-installed');
    C.need(r.manifest.packageType!=='engine-update','pkg-use-engine-updater');await beforeChange('uninstall',r);
    if(r.manifest.packageType==='function-plugin'&&next.pluginData?.[C.key(r.manifest)]){const key=C.key(r.manifest),owner=next.pluginDataOwners?.[key];C.need(!owner||owner===r.manifest.publisherId,'pkg-publisher-conflict');next.pluginDataOwners={...next.pluginDataOwners,[key]:r.manifest.publisherId};}
    next.records=next.records.filter(x=>x.contentHash!==hash);if(next.active[C.key(r.manifest)]===hash)delete next.active[C.key(r.manifest)];});
   // Private profile/plugin data and immutable payloads are retained. GC is a
   // separate referenced-object operation, never a side effect of uninstall.
   await afterChange('uninstall',removed);return {...result,dataRetained:true};
  }
 };
}
module.exports={createLifecycle};
