// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,page,main,wait,check,out}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'activation-revoke-race');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),"import {commands} from '@pet/sdk';export function start(){commands.register('example.activationrace.run',()=>{});}");
 const manifest={packageType:'function-plugin',packageId:'example.activationrace',publisherId:'example.author',version:'1.0.0',name:'Activation race',license:'MIT',host:'*',sdk:'^0.1.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:[{id:'ui.contribute',purpose:'Race verification',required:true}],contributions:[{kind:'command',id:'example.activationrace.run',title:'Run'}],data:{readMin:1,readMax:1,write:1}},archive=path.join(parent,'activation-revoke-race.petpkg');
 await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:['ui.contribute'],targets:[]});view=await call('view');
 await main.js(`(()=>{const m=Object.values(process.mainModule.require('node:module')._cache).find(x=>x.filename.replace(/\\\\/g,'/').endsWith('/platform/package-plugin-host.cjs'));if(!m)throw Error('Plugin host unavailable');const p=m.exports.PackagePluginHost.prototype,original=p.spawn,state=global.__activationRace={started:false};p.spawn=async function(record,options){const candidate=await original.call(this,record,options);if(record.manifest.packageId==='example.activationrace'){state.candidate=candidate;state.host=this;state.started=true;await new Promise(resolve=>state.release=resolve);p.spawn=original;}return candidate;};state.restore=()=>{p.spawn=original;state.release?.();};return true;})()`);
 try{
  await page.js(`window.__activationRaceResult=null;window.platform.packages('activate',{hash:${JSON.stringify(record.contentHash)},generation:${view.generation}}).then(r=>window.__activationRaceResult=r,e=>window.__activationRaceResult={error:String(e)});true`);
  await wait(()=>main.js('global.__activationRace?.started===true'),'activation candidate');await main.js(`global.__activationRace.host.revoke(${JSON.stringify(record.contentHash)}).then(()=>true)`);await main.js('global.__activationRace.restore();true');
  const result=await wait(()=>page.js('window.__activationRaceResult'),'activation result');view=await call('view');
  const state=await main.js(`(()=>{const s=global.__activationRace;return {closed:s.candidate.process.closed===true,active:Object.values(s.host.registry.state.active).includes(${JSON.stringify(record.contentHash)}),live:[...s.host.live.values()].some(c=>c===s.candidate)};})()`);
  const observation={activationRejected:!!result.error,candidateClosed:state.closed,runtimeAbsent:!view.plugin.runtime.some(r=>r.contentHash===record.contentHash),candidateNotPublished:!state.live,registrationAbsent:!state.active};fs.writeFileSync(path.join(out,'activation-revoke-observation.json'),JSON.stringify(observation,null,2));
  for(const [name,passed] of Object.entries(observation))check('activation revoke race: '+name,passed);
 }finally{await main.js('global.__activationRace?.restore();true').catch(()=>{});}
};
