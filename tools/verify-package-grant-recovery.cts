// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,page,main,check,out}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'grant-recovery');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),"import {commands} from '@pet/sdk';export function start(){commands.register('example.grantrecovery.run',()=>({ok:true}));}");
 const manifest={packageType:'function-plugin',packageId:'example.grantrecovery',publisherId:'example.author',version:'1.0.0',name:'Grant recovery',license:'MIT',host:'*',sdk:'^0.1.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:[{id:'ui.contribute',purpose:'Recovery verification',required:true}],contributions:[{kind:'command',id:'example.grantrecovery.run',title:'Run'}],data:{readMin:1,readMax:1,write:1}},archive=path.join(parent,'grant-recovery.petpkg');
 await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 const grant={hash:record.contentHash,permissions:['ui.contribute'],targets:[]};await call('grant',grant);view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 await main.js(`(()=>{const m=Object.values(process.mainModule.require('node:module')._cache).find(x=>x.filename.replace(/\\\\/g,'/').endsWith('/platform/package-plugin-host.cjs'));if(!m)throw Error('Plugin host unavailable');const p=m.exports.PackagePluginHost.prototype,original=p.saveGrants,s=global.__grantRecovery={fail:true};p.saveGrants=function(){s.host=this;if(s.fail)throw Error('synthetic-grant-write-failure');return original.call(this);};s.restore=()=>p.saveGrants=original;return true;})()`);
 try{
  const invoke=(command,input)=>page.js(`window.platform.packages(${JSON.stringify(command)},${JSON.stringify(input)})`);
  const revoked=await invoke('revoke',{hash:record.contentHash});view=await call('view');const deniedAfterRevoke=await invoke('activate',{hash:record.contentHash,generation:view.generation});
  const failedGrant=await invoke('grant',grant);view=await call('view');const deniedAfterGrant=await invoke('activate',{hash:record.contentHash,generation:view.generation});
  await main.js('global.__grantRecovery.fail=false;true');const saved=await invoke('grant',grant);view=await call('view');const activated=await invoke('activate',{hash:record.contentHash,generation:view.generation});
  const command=await invoke('plugin-command',{hash:record.contentHash,command:'example.grantrecovery.run'});
  const persisted=await main.js(`(()=>{const s=global.__grantRecovery,Host=s.host.constructor,other=new Host(s.host.registry);return other.grants.has(${JSON.stringify(record.contentHash)})&&!other.revoked.has(${JSON.stringify(record.contentHash)});})()`);
  const observation={revokeFailed:!!revoked.error,deniedAfterRevoke:!!deniedAfterRevoke.error,grantFailed:!!failedGrant.error,deniedAfterFailedGrant:!!deniedAfterGrant.error,grantSaved:!saved.error,activationRecovered:!activated.error,commandRecovered:command?.ok===true,newHostReadsGrant:persisted===true};fs.writeFileSync(path.join(out,'grant-recovery-observation.json'),JSON.stringify(observation,null,2));
  for(const [name,passed] of Object.entries(observation))check('grant recovery: '+name,passed);
 }finally{await main.js('global.__grantRecovery?.restore();true').catch(()=>{});}
};
