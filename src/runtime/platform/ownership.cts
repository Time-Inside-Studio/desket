const C=require('./contracts.cjs');
// In-process ownership contract, NOT a cross-process file lock or save store.
class ProfileLeases{
  #instances=new Map();#writers=new Map();
  acquire({pack,profile,instance,writable=true}){
    C.assert('pack',pack);C.assert('profile',profile);C.assert('instance',instance);
    if(typeof writable!=='boolean')throw Error('Invalid writable flag');
    if(pack.characterId!==profile.characterId||instance.characterId!==pack.characterId||instance.packageVersion!==pack.packageVersion||instance.profileId!==profile.profileId)return {status:'rejected',reasonCode:'identity-mismatch'};
    if(this.#instances.has(instance.instanceId))return {status:'rejected',reasonCode:'instance-active'};
    if(writable&&this.#writers.has(profile.profileId))return {status:'rejected',reasonCode:'profile-busy'};
    const context=C.freeze({pack:{...pack},profile:{...profile},instance:{...instance},writable});
    const token=Symbol();this.#instances.set(instance.instanceId,token);if(writable)this.#writers.set(profile.profileId,token);
    let active=true;
    const valid=()=>active&&this.#instances.get(context.instance.instanceId)===token&&(!writable||this.#writers.get(context.profile.profileId)===token);
    return Object.freeze({status:'accepted',context,canWrite:()=>writable&&valid(),isActive:valid,release:()=>{
      if(!active)return false;active=false;
      if(this.#instances.get(context.instance.instanceId)===token)this.#instances.delete(context.instance.instanceId);
      if(this.#writers.get(context.profile.profileId)===token)this.#writers.delete(context.profile.profileId);
      return true;
    }});
  }
}
module.exports={ProfileLeases};
