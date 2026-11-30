// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,page,check}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'error-privacy');fs.mkdirSync(source);
 const marker='synthetic-private-error-6729';
 fs.writeFileSync(path.join(source,'main.js'),`import {commands} from '@pet/sdk';export function start(){commands.register('example.errorprivacy.fail',()=>{throw Error(${JSON.stringify(marker)});});}`);
 const manifest={packageType:'function-plugin',packageId:'example.errorprivacy',publisherId:'example.author',version:'1.0.0',name:'异常边界验证',license:'MIT',host:'*',sdk:'^0.1.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:[{id:'ui.contribute',purpose:'验证错误边界',required:true}],contributions:[{kind:'command',id:'example.errorprivacy.fail',title:'触发错误'}],data:{readMin:1,readMax:1,write:1}},archive=path.join(parent,'error-privacy.petpkg');
 await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:['ui.contribute'],targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 const result=await page.js(`window.platform.packages('plugin-command',{hash:${JSON.stringify(record.contentHash)},command:'example.errorprivacy.fail'})`);
 check('plugin exception crosses platform IPC with the stable runtime error code',result?.code==='pkg-plugin-runtime'&&result.error==='pkg-plugin-runtime');
 check('plugin exception does not expose private error text through platform IPC',!JSON.stringify(result).includes(marker)&&result.details===undefined);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
};
