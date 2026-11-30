// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check,page}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'task-error-probe');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),`import {tasks} from '@pet/sdk';export function start(){tasks.register('example.taskerror.tick',()=>{throw Error('probe failure')});}`);
 const manifest={packageType:'function-plugin',packageId:'example.taskerror',publisherId:'example.author',version:'1.0.0',name:'任务错误验证',license:'MIT',host:'*',sdk:'^0.7.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:[{id:'task.run',purpose:'验证任务错误',required:true}],contributions:[{kind:'task',id:'example.taskerror.tick',title:'失败任务',intervalMs:60000,schedule:'persistent'}],data:{readMin:1,readMax:1,write:1}};
 const archive=path.join(parent,'task-error.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:['task.run'],targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});let error;const end=Date.now()+80000;while(Date.now()<end){await new Promise(resolve=>setTimeout(resolve,200));error=(await call('view')).plugin.errors.find(e=>e.id==='function-plugin:example.taskerror');if(error)break;}check('scheduled task failure is recorded',!!error);
 await page.js(`(()=>{const b=[...document.querySelectorAll('#package-manager button')].find(v=>v.textContent.trim()==='刷新状态');if(!b)throw Error('Missing refresh control');b.click();return true;})()`);
 let shown=false;for(let i=0;i<100&&!shown;i++){await new Promise(resolve=>setTimeout(resolve,100));shown=await page.js(`Array.from(document.querySelectorAll('#package-manager [role=alert]')).some(e=>e.textContent.includes('function-plugin:example.taskerror'))`);}check('package UI displays the task error after refresh',shown);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
};
