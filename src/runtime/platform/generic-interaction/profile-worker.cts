'use strict';
// Runs in an isolated Node worker: only a read-only registry snapshot and the
// minimum relationship settings are provided. It never owns the user profile.
const {parentPort,workerData}=require('node:worker_threads');
try{
 const {root,builtinRoot,settings:input,participants,candidates,liveRoles}=workerData;
 const registry=require('../package-registry.cjs').snapshot(root);
 if(registry.error)throw Error('角色包索引不可用');
 const initialGeneration=registry.state.generation;
 const {ManagedCharacterLibrary}=require('../package-library.cjs');
 const library=new ManagedCharacterLibrary(root,builtinRoot===null?{builtinRoot:null}:builtinRoot?{builtinRoot}:undefined,registry);
 const settings:{core:()=>{revision:string;data:{seriesBindings:unknown}};liveRoles:Map<string,{characterId:string;version:string}>;series?:unknown}={core:()=>({revision:input.revision,data:{seriesBindings:input.seriesBindings}}),liveRoles:new Map(liveRoles.map(r=>[r.id,{characterId:r.characterId,version:r.version}]))};
 const content={groupFor:id=>input.characterGroups?.[id]||(id.startsWith('example-work.')?'example-work':'ungrouped')};
 settings.series=new (require('../series-index.cjs').SeriesIndex)({settings,library,content});
 const {profiles}=require('./production-context.cjs');let selected=[...participants,...candidates],context;
 try{context=profiles({settings,library,participants:selected});}
 catch{selected=[...participants];context=profiles({settings,library,participants:selected});for(const candidate of candidates)try{const next=[...selected,candidate],resolved=profiles({settings,library,participants:next});selected=next;context=resolved;}catch{}}
 registry.load();if(registry.state.generation!==initialGeneration)throw Error('角色包索引在解析期间发生变化');
 parentPort.postMessage({ok:true,revision:input.revision,generation:initialGeneration,selected:selected.map(r=>r.id),profiles:[...context]});
}catch(error){parentPort.postMessage({ok:false,error:error.message||'角色档案解析失败'});}
