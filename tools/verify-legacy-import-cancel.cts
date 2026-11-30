// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({main,check,out,fixture}){
 const result=await main.js(`(async()=>{
  const mod=Object.values(process.mainModule.require('node:module')._cache).find(m=>m.filename.split(String.fromCharCode(92)).join('/').endsWith('/platform/package-service.cjs'));if(!mod)throw Error('Packaged service unavailable');
  const fs=process.mainModule.require('node:fs'),path=process.mainModule.require('node:path'),root=${JSON.stringify(path.join(out,'legacy-import-data'))},pack=${JSON.stringify(fixture.role)};
  const {LegacyService}=mod.require('../creative-workbench/legacy-service.cjs'),P=mod.require('./package-files.cjs'),service=new LegacyService(root),ctx={closed:false,dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[pack]})}},inventory=P.inventory,copy=P.copyIndexed,obs={};
  try{
   P.inventory=async(...args)=>{const value=await inventory(...args);ctx.closed=true;return value;};try{await service.run(ctx,'import-folder');obs.inventory=false;}catch(e){obs.inventory=/工坊窗口已关闭/.test(e.message);}ctx.closed=false;P.inventory=inventory;
   P.copyIndexed=async(...args)=>{const value=await copy(...args);ctx.closed=true;return value;};try{await service.run(ctx,'import-folder');obs.copy=false;}catch(e){obs.copy=/工坊窗口已关闭/.test(e.message);}ctx.closed=false;
  }finally{P.inventory=inventory;P.copyIndexed=copy;}
  obs.noCommit=service.sessions.size===0&&fs.readdirSync(path.join(root,'creative-studio/snapshots')).length===0;try{obs.retry=!!(await service.run(ctx,'import-folder')).project.id;}catch{obs.retry=false;}return obs;
 })()`);
 fs.writeFileSync(path.join(out,'legacy-import-observation.json'),JSON.stringify(result,null,2));for(const name of ['inventory','copy','noCommit','retry'])check('packaged legacy import: '+name,result[name]===true);
};
