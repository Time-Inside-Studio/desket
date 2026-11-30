// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
// Real interval test: a disposable signed public example, isolated app profile.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'task-example');fs.mkdirSync(source);
 fs.copyFileSync(path.join(__dirname,'../docs/package-examples/task/payload/main.js'),path.join(source,'main.js'));
 const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'../docs/package-examples/task/manifest.json'),'utf8')),archive=path.join(parent,'task-example.petpkg');
 await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});
 await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 let refused=false;try{await call('activate',{hash:record.contentHash,generation:view.generation});}catch{refused=true;}check('task plugin cannot start without explicit grant',refused);
 await call('grant',{hash:record.contentHash,permissions:manifest.permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 const command=()=>call('plugin-command',{hash:record.contentHash,command:'example.task.read'}),start=Date.now();assert.equal((await command()).count,0);
 view=await call('view');check('task is scheduled only after activation and authorization',view.plugin.runtime.find(x=>x.contentHash===record.contentHash)?.tasks.some(t=>t.id==='example.task.tick'&&t.scheduled));
 let count=0;while(Date.now()-start<80000&&count===0){await new Promise(resolve=>setTimeout(resolve,1000));count=(await command()).count;}
 check('actual sixty-second task interval runs the signed public plugin',count===1&&Date.now()-start>=59000);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});view=await call('view');check('deactivation releases the task plugin process',!view.plugin.runtime.some(x=>x.contentHash===record.contentHash));
};
