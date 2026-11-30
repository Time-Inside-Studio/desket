// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'capability-sample');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),`import {commands,capabilities} from '@pet/sdk';export function start(){commands.register('example.capability.check',async()=>({storage:await capabilities.has('storage.read'),platform:await capabilities.has('state.read','platform'),other:await capabilities.has('state.read','character:missing')}));}`);
 const manifest={packageType:'function-plugin',packageId:'example.capability',publisherId:'example.author',version:'1.0.0',name:'Capability check',license:'MIT',host:'*',sdk:'^0.6.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:[{id:'ui.contribute',purpose:'Command',required:true},{id:'storage.read',purpose:'Optional storage',required:false},{id:'state.read',purpose:'Optional state',required:false}],contributions:[{id:'example.capability.check',kind:'command',title:'Check'}],data:{readMin:1,readMax:1,write:1}};
 const archive=path.join(parent,'capability.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});
 await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:['ui.contribute'],targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 let result=await call('plugin-command',{hash:record.contentHash,command:'example.capability.check'});check('SDK capability query reports ungranted permissions',result.storage===false&&result.platform===false&&result.other===false);
 await call('grant',{hash:record.contentHash,permissions:['ui.contribute','storage.read','state.read'],targets:['platform']});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 result=await call('plugin-command',{hash:record.contentHash,command:'example.capability.check'});check('SDK capability query reflects exact new grants',result.storage===true&&result.platform===true&&result.other===false);
 await call('revoke',{hash:record.contentHash});let denied=false;try{await call('plugin-command',{hash:record.contentHash,command:'example.capability.check'});}catch{denied=true;}check('revocation stops capability queries',denied);
};
