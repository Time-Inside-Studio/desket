// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({main,check,out,fixture}){
 const result=await main.js(`(async()=>{
  const mod=Object.values(process.mainModule.require('node:module')._cache).find(m=>m.filename.split(String.fromCharCode(92)).join('/').endsWith('/platform/package-service.cjs'));if(!mod)throw Error('Packaged service unavailable');
  const fs=process.mainModule.require('node:fs'),path=process.mainModule.require('node:path'),root=${JSON.stringify(path.join(out,'legacy-save-data'))},file=path.join(root,'project.pet-art-project');fs.mkdirSync(root,{recursive:true});
  const {LegacyService}=mod.require('../creative-workbench/legacy-service.cjs'),service=new LegacyService(path.join(root,'profile')),project=await service.importSource(${JSON.stringify(fixture.role)}),ctx={closed:false};await service.save(project,file);const original=fs.readFileSync(file),external=Buffer.from('external edit'),create=fs.createWriteStream,obs={};
  try{fs.createWriteStream=(name,options)=>{const stream=create(name,options);stream.once('finish',()=>fs.writeFileSync(file,external));return stream;};try{await service.run(ctx,'save',{project});obs.conflict=false;}catch(e){obs.conflict=/其他程序/.test(e.message)&&fs.readFileSync(file).equals(external);}}finally{fs.createWriteStream=create;}
  fs.writeFileSync(file,original);project.name='changed before cancellation';
  try{fs.createWriteStream=(name,options)=>{const stream=create(name,options);stream.once('finish',()=>{ctx.closed=true;});return stream;};try{await service.run(ctx,'save',{project});obs.cancel=false;}catch(e){obs.cancel=/工坊窗口已关闭/.test(e.message)&&fs.readFileSync(file).equals(original);}}finally{fs.createWriteStream=create;ctx.closed=false;}
  obs.temporary=fs.readdirSync(root).every(name=>!name.includes('.tmp-'));try{obs.retry=(await service.run(ctx,'save',{project})).saved===true;}catch{obs.retry=false;}return obs;
 })()`);
 fs.writeFileSync(path.join(out,'legacy-save-observation.json'),JSON.stringify(result,null,2));for(const name of ['conflict','cancel','temporary','retry'])check('packaged legacy save: '+name,result[name]===true);
};
