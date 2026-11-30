// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({page,main,check,out}){
 let state=await page.js("window.platform.settings('platform')");
 const save=(revision,height)=>page.js(`window.platform.settings('defaults',${JSON.stringify({revision,patch:{height}})})`);
 let initial=await save(state.revision,420);if(initial.error)throw Error(initial.error);state=await page.js("window.platform.settings('platform')");
 await main.js(`(()=>{const m=Object.values(process.mainModule.require('node:module')._cache).find(x=>x.filename.replace(/\\\\/g,'/').endsWith('/platform/settings-repository.cjs'));if(!m)throw Error('Settings module unavailable');const p=m.exports.SettingsRepository.prototype,original=p.writeCore,crypto=process.mainModule.require('node:crypto'),io=process.mainModule.require('node:fs'),path=process.mainModule.require('node:path'),s=global.__settingsCollision={};p.writeCore=function(...args){p.writeCore=original;const file=path.join(this.root,'platform-settings.json'),temporary=file+'.tmp-owned-collision',random=crypto.randomUUID;s.before=io.readFileSync(file).toString('base64');io.writeFileSync(temporary,'other writer',{flag:'wx'});crypto.randomUUID=()=> 'owned-collision';try{return original.apply(this,args);}finally{crypto.randomUUID=random;s.oldUnchanged=io.readFileSync(file).toString('base64')===s.before;s.collisionPreserved=io.existsSync(temporary)&&io.readFileSync(temporary,'utf8')==='other writer';s.lockReleased=!io.existsSync(file+'.lock');}};s.restore=()=>p.writeCore=original;return true;})()`);
 try{
  const failed=await save(state.revision,421),observation=await main.js('({oldUnchanged:global.__settingsCollision.oldUnchanged,collisionPreserved:global.__settingsCollision.collisionPreserved,lockReleased:global.__settingsCollision.lockReleased})');
  const retry=await save(state.revision,421),after=await page.js("window.platform.settings('platform')");
  const evidence={saveFailed:!!failed.error,previousSettingsPreserved:observation.oldUnchanged===true,existingTemporaryPreserved:observation.collisionPreserved===true,lockReleased:observation.lockReleased===true,retrySaved:!retry.error&&after.defaults.height===421};fs.writeFileSync(path.join(out,'settings-collision-observation.json'),JSON.stringify(evidence,null,2));
  for(const [name,passed] of Object.entries(evidence))check('settings collision: '+name,passed);
 }finally{await main.js('global.__settingsCollision?.restore();true').catch(()=>{});}
};
