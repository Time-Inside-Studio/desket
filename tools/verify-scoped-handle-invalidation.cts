// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({main,check,out}){
 const result=await main.js(`(()=>{
  const mod=Object.values(process.mainModule.require('node:module')._cache).find(m=>m.filename.split(String.fromCharCode(92)).join('/').endsWith('/platform/package-service.cjs'));if(!mod)throw Error('Packaged service unavailable');
  const {ScopeHandles}=mod.require('./package-plugin-scopes.cjs'),original={target:'character:qa.role',label:'role',generation:'one'},other={target:'platform',label:'platform',generation:'run'},grant=['character:qa.role','platform'];let rows=[original,other];const scopes=new ScopeHandles(()=>rows),obs={};
  const denied=(handle,g)=>{try{scopes.resolve(handle,g);return false;}catch{return true;}};
  for(const mode of ['changed','removed','ungranted','malformed']){rows=[original,other];const [role,platform]=scopes.list(grant);if(mode==='changed')rows=[{...original,generation:'two'},other];if(mode==='removed')rows=[other];if(mode==='malformed')rows=[original,original,other];const first=denied(role.handle,mode==='ungranted'?['platform']:grant);rows=[original,other];obs[mode]=first&&denied(role.handle,grant)&&scopes.resolve(platform.handle,grant)==='platform';}
  obs.fresh=scopes.resolve(scopes.list(grant)[0].handle,grant)==='character:qa.role';return obs;
 })()`);
 fs.writeFileSync(path.join(out,'scoped-handle-observation.json'),JSON.stringify(result,null,2));for(const name of ['changed','removed','ungranted','malformed','fresh'])check('packaged scope handle: '+name,result[name]===true);
};
