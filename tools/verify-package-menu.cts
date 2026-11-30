// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Actual package-manager menu with a signed, disposable plugin.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check,page,wait}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'menu-probe-plugin');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),`import {commands} from '@pet/sdk';export function start(){commands.register('example.menuprobe.read',()=> '菜单执行成功');}`);
 const manifest={packageType:'function-plugin',packageId:'example.menuprobe',publisherId:'example.author',version:'1.0.0',name:'菜单测试',license:'MIT',host:'>=0.3.0-0 <0.4.0',sdk:'^0.1.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:[{id:'ui.contribute',purpose:'测试菜单',required:true}],contributions:[{id:'example.menuprobe.read',kind:'command',title:'测试命令'},{id:'example.menuprobe.menu',kind:'menu',title:'执行菜单测试',command:'example.menuprobe.read'}],data:{readMin:1,readMax:1,write:1}};
 const archive=path.join(parent,'menu-probe.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});
 await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:['ui.contribute'],targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 const button=`[...document.querySelectorAll('[data-package-id="example.menuprobe"] button')].find(b=>b.textContent==='菜单：执行菜单测试')`;
 await wait(()=>page.js(`!!(${button})`),'declared plugin menu');check('declared signed plugin menu appears after activation',true);
 await page.js(`(()=>{const b=${button};if(!b||b.disabled)throw Error('menu disabled');b.click();return true;})()`);
 await wait(()=>page.js(`[...document.querySelectorAll('[data-sonner-toast] [data-title]')].some(node=>node.textContent==='菜单执行成功')`),'menu command result');check('actual menu invokes its bound plugin command',true);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});await wait(()=>page.js(`!(${button})`),'menu removal');
 let denied=false;try{await call('plugin-command',{hash:record.contentHash,command:'example.menuprobe.menu'});}catch{denied=true;}check('deactivation removes the menu and rejects a stale invocation',denied);
};
