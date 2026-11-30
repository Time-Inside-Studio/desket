// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'task-context-probe');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),`import {tasks,commands,storage} from '@pet/sdk';export function start(){tasks.register('example.taskcontext.tick',input=>storage.set('context',input));commands.register('example.taskcontext.read',()=>storage.get('context'));}`);
 const permissions=['task.run','storage.read','storage.write','ui.contribute'].map(id=>({id,purpose:'验证任务上下文',required:true})),manifest={packageType:'function-plugin',packageId:'example.taskcontext',publisherId:'example.author',version:'1.0.0',name:'任务上下文验证',license:'MIT',host:'*',sdk:'^0.8.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions,contributions:[{kind:'task',id:'example.taskcontext.tick',title:'任务',intervalMs:60000},{kind:'command',id:'example.taskcontext.read',title:'读取'}],data:{readMin:1,readMax:1,write:1}},archive=path.join(parent,'task-context.petpkg');
 await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});const start=Date.now();let value=null;
 while(Date.now()-start<63000)await new Promise(resolve=>setTimeout(resolve,500));
 while(Date.now()-start<80000&&!value){value=await call('plugin-command',{hash:record.contentHash,command:'example.taskcontext.read'});if(!value)await new Promise(resolve=>setTimeout(resolve,1000));}
 check('actual scheduled SDK 0.8 task receives invocation context',!!value&&/^[a-f0-9-]{36}$/.test(value.runId)&&value.attempt===1&&Date.now()-start>=59000);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
};
