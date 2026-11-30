// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Signed disposable fixture exercises SDK 0.1 stop-time storage in the actual app.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'stop-hook-plugin');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),`import {commands,storage} from '@pet/sdk';
 export function start(){commands.register('example.stopprobe.read',async()=>({value:await storage.get('stop-flush')}));}
 export async function stop(){await storage.set('stop-flush','saved-by-stop');}`);
 const manifest={packageType:'function-plugin',packageId:'example.stopprobe',publisherId:'example.author',version:'1.0.0',name:'停止钩子测试',license:'MIT',host:'>=0.3.0-0 <0.4.0',sdk:'^0.1.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:[{id:'storage.read',purpose:'读取测试数据',required:true},{id:'storage.write',purpose:'保存测试数据',required:true},{id:'ui.contribute',purpose:'测试命令',required:true}],contributions:[{id:'example.stopprobe.read',kind:'command',title:'读取测试'}],data:{readMin:1,readMax:1,write:1}};
 const archive=path.join(parent,'stop-hook.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});
 await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:manifest.permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 const command=()=>call('plugin-command',{hash:record.contentHash,command:'example.stopprobe.read'});
 assert.equal((await command()).value,null);view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
 view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 check('signed SDK 0.1 stop hook persists data through the actual app lifecycle',(await command()).value==='saved-by-stop');
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
};
