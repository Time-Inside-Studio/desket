// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Disposable signed plugin exercises the user-facing declarative settings editor.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check,page,wait}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'settings-probe-plugin');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),`import {commands,settings} from '@pet/sdk';export function start(){commands.register('example.settingprobe.read',()=>settings.get());}`);
 const fields=[{key:'enabled',title:'启用测试',type:'boolean',default:true},{key:'label',title:'显示文字',type:'string',default:'默认'},{key:'count',title:'测试数量',type:'integer',default:3}];
 const manifest={packageType:'function-plugin',packageId:'example.settingprobe',publisherId:'example.author',version:'1.0.0',name:'插件设置测试',license:'MIT',host:'>=0.3.0-0 <0.4.0',sdk:'^0.3.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:['ui.contribute','storage.read','storage.write'].map(id=>({id,purpose:'测试设置',required:true})),contributions:[{id:'example.settingprobe.read',kind:'command',title:'读取测试设置'},{id:'example.settingprobe.settings',kind:'settings',title:'测试设置',fields}],data:{readMin:1,readMax:1,write:1}};
 const archive=path.join(parent,'settings-probe.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});
 await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await call('grant',{hash:record.contentHash,permissions:manifest.permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 const button=`[...document.querySelectorAll('[data-package-id="example.settingprobe"] button')].find(b=>b.textContent==='设置：测试设置')`;
 await wait(()=>page.js(`!!(${button})`),'plugin settings button');await page.js(`(${button}).click();true`);
 await wait(()=>page.js(`!![...document.querySelectorAll('[role=dialog] label')].find(x=>x.textContent.includes('显示文字'))`),'settings dialog');
 check('declared settings open as bounded host-drawn fields',await page.js(`(()=>{const d=document.querySelector('[role=dialog]');return d.querySelector('input[type=checkbox]').checked&&[...d.querySelectorAll('input')].some(i=>i.value==='默认');})()`));
 await page.js(`(()=>{const d=document.querySelector('[role=dialog]'),label=t=>[...d.querySelectorAll('label')].find(e=>e.textContent.includes(t)).querySelector('input'),set=(el,value)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));};label('启用测试').click();set(label('显示文字'),'用户修改');set(label('测试数量'),'7');[...d.querySelectorAll('button')].find(b=>b.textContent==='保存插件设置').click();return true;})()`);
 await wait(()=>page.js(`[...document.querySelectorAll('[data-sonner-toast] [data-title]')].some(node=>node.textContent==='插件设置已保存。')`),'settings saved');
 const saved=await call('plugin-command',{hash:record.contentHash,command:'example.settingprobe.read'});check('saved settings reach the plugin with the correct types',saved.enabled===false&&saved.label==='用户修改'&&saved.count===7);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});await wait(()=>page.js(`!(${button})`),'settings button removed');
 view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});const read=await call('plugin-settings-read',{hash:record.contentHash,id:'example.settingprobe.settings'});
 check('settings persist across plugin restart',read.values.enabled===false&&read.values.label==='用户修改'&&read.values.count===7);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});let denied=false;try{await call('plugin-settings-save',{hash:record.contentHash,id:read.id,revision:read.revision,values:read.values});}catch{denied=true;}check('stale settings cannot save after deactivation',denied);
};
