'use strict';

// Resolve once for an interaction, never by display name. The caller supplies
// the running instance versions; any conditional or unproven relationship is
// excluded until its eligibility can be established for the current scene.
function profiles({settings,library,participants,spoilers=false}){
 if(!Array.isArray(participants)||participants.some(p=>!p?.id||!p.characterId||!p.version))throw Error('运行角色身份或版本缺失');
 const versions=settings.series.versions(),seen=new Map();
 for(const p of participants){
  if(seen.has(p.characterId)&&seen.get(p.characterId)!==p.version)throw Error('同一角色存在不同运行版本，不能确定关系身份');
  seen.set(p.characterId,p.version);
  versions.set(p.characterId,{...versions.get(p.characterId),characterId:p.characterId,version:p.version});
 }
 const context=settings.series.context(versions),available=new Set(participants.map(p=>p.characterId)),result=new Map();
 for(const p of participants){
  const pinned=context.identities?.get(p.characterId);
  const source=pinned?.version===p.version?pinned.profile:typeof library.readProfile==='function'?library.readProfile(p.characterId,p.version):library.resolve(p.characterId,p.version).read('profile');
  const relationships=[];
  for(const relation of source.relationships||[]){
   if(relation.requiresBranch||relation.conditions!==undefined&&(!Array.isArray(relation.conditions)||relation.conditions.length)||relation.requiresGroups!==undefined&&(!Array.isArray(relation.requiresGroups)||relation.requiresGroups.length)||(!spoilers&&(relation.spoiler===true||relation.tier==='story')))continue;
   const sourceIds=Array.isArray(relation.sourceIds)?relation.sourceIds.filter(id=>typeof id==='string'&&id.trim()):[];
   if(!sourceIds.length)continue;
   let resolved;try{resolved=settings.series.resolve(p.characterId,p.version,relation,versions,context);}catch{continue;}
   if(!resolved.characterId||resolved.characterId===p.characterId||!available.has(resolved.characterId)||resolved.warning||!['declared','reviewed','manual'].includes(resolved.status))continue;
   relationships.push({peerCharacterId:resolved.characterId,role:relation.role||relation.label||relation.relation||relation.name||'',attitude:relation.attitude||relation.summary||relation.description||'',sourceIds:[...sourceIds]});
  }
  result.set(p.id,structuredClone({summary:source.identity?.summary||source.summary||'',traits:Array.isArray(source.traits)?source.traits:[],speech:Array.isArray(source.speech)?source.speech:[],relationships}));
 }
 return result;
}
module.exports={profiles};
