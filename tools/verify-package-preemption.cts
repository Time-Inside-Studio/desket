// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Wait for a real SDK task interval, then issue a user command while it hangs.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'preempt-probe-plugin');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),`import {tasks,commands,storage} from '@pet/sdk';export async function start(){if(await storage.get('saved')===null)await storage.set('saved','保留');tasks.register('example.preempt.tick',()=>new Promise(()=>{}));commands.register('example.preempt.read',async()=>({saved:await storage.get('saved')}));}`);
 const permissions=['storage.read','storage.write','ui.contribute','task.run'].map(id=>({id,purpose:'测试用户优先级',required:true}));
 const manifest={packageType:'function-plugin',packageId:'example.preempt',publisherId:'example.author',version:'1.0.0',name:'任务抢占测试',license:'MIT',host:'>=0.3.0-0 <0.4.0',sdk:'^0.2.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions,contributions:[{id:'example.preempt.tick',kind:'task',title:'等待任务',intervalMs:60000},{id:'example.preempt.read',kind:'command',title:'读取数据'}],data:{readMin:1,readMax:1,write:1}};
 const archive=path.join(parent,'preempt-probe.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});
 await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 const task=async()=>{const current=await call('view');return current.plugin.runtime.find(x=>x.contentHash===record.contentHash)?.tasks.find(x=>x.id==='example.preempt.tick');};
 assert.equal((await task()).scheduled,true);let running=false;const deadline=Date.now()+80000;
 while(Date.now()<deadline){await new Promise(resolve=>setTimeout(resolve,150));const current=await task();if(current&&!current.scheduled){running=true;break;}}
 check('actual EXE task entered its first real interval',running);
 const result=await call('plugin-command',{hash:record.contentHash,command:'example.preempt.read'});check('user command preempts hung task and keeps committed data',result.saved==='保留');
 check('replacement schedules its next task',(await task())?.scheduled===true);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
};
