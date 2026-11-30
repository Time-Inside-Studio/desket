'use strict';
const path=require('node:path'),P=require('./package-files.cjs');
const {ProfileRepository}=require('./profile-repository.cjs'),{ManagedCharacterLibrary}=require('./package-library.cjs');
const IndexLock=require('./profile-index-lock.cjs');
function fromRepositories({registry,builtinRoot=null}){
 const root=path.dirname(registry.root);
 const read=()=>{
  const profiles=new ProfileRepository(root),library=new ManagedCharacterLibrary(root,{builtinRoot},registry),view=library.view();
  if(library.readOnly||view.error||view.errors.length)throw Error('角色资料库无法确认，请保留资料并重试');
  const characterIds=[...new Set(view.items.map(item=>item.characterId))];for(const item of view.items)library.resolve(item.characterId,item.version);
  const installed=new Set(characterIds),profileIds=profiles.listPrimary().filter(row=>installed.has(row.profile.characterId)).map(row=>row.profile.profileId);return {characterIds,profileIds};
 };
 read.lockForPublication=()=>{const lock=path.join(root,'platform-profiles.json.lock');P.safe(lock,{missing:true});try{return IndexLock.acquire(lock);}catch(error){if(error.code==='EEXIST')throw Error('档案身份索引正被使用或存在未完成操作，请保留资料并检查后重试');throw error;}};return read;
}
module.exports={fromRepositories};
