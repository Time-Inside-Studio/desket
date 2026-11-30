// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check,page,wait}){
 const parent=path.dirname(fixture.project),source=path.join(parent,'task-retry-probe');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'main.js'),`import {tasks,commands,storage} from '@pet/sdk';export function start(){tasks.register('example.taskretry.tick',async input=>{const history=await storage.get('history')||[];history.push(input);await storage.set('history',history);if(input.attempt===1)throw Error('retry');});commands.register('example.taskretry.read',()=>storage.get('history'));}`);
 const permissions=['task.run','storage.read','storage.write','ui.contribute'].map(id=>({id,purpose:'验证任务重试',required:true})),manifest={packageType:'function-plugin',packageId:'example.taskretry',publisherId:'example.author',version:'1.0.0',name:'任务重试验证',license:'MIT',host:'*',sdk:'^0.9.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions,contributions:[{kind:'task',id:'example.taskretry.tick',title:'任务',intervalMs:60000,schedule:'persistent',retry:{maxAttempts:2,delayMs:1000}},{kind:'command',id:'example.taskretry.read',title:'读取'}],data:{readMin:1,readMax:1,write:1}},archive=path.join(parent,'task-retry.petpkg');
 await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
 await page.js('[...document.querySelectorAll("#package-manager button")].find(b=>b.textContent.trim()==="刷新状态").click();true');
 await wait(()=>page.js('!!document.querySelector(\'[data-package-id="example.taskretry"]\')'),'task retry card');
 await page.js('(()=>{const card=document.querySelector(\'[data-package-id="example.taskretry"]\');[...card.querySelectorAll("button")].find(b=>b.textContent==="审核权限").click();return true;})()');
 await wait(()=>page.js('!!document.querySelector(".package-permission")'),'task permission dialog');
 await page.js('(()=>{const label=[...document.querySelectorAll(".package-permission")].find(e=>e.textContent.includes("task.run"));label.querySelector("input").click();return true;})()');
 check('task authorization discloses schedule and bounded retry',await page.js('(()=>{const e=document.querySelector(".package-task-permissions"),t=e?.textContent||"";return ["每 60 秒","重启后恢复","最多尝试 2 次（含首次）","重试间隔 1 秒"].every(s=>t.includes(s));})()'));
 await page.send('Emulation.setDeviceMetricsOverride',{width:800,height:480,deviceScaleFactor:1,mobile:false});
 check('task authorization keeps controls visible with scrollable content',await page.js('(()=>{const d=document.querySelector("[role=dialog]"),s=d.querySelector(".package-dialog-scroll"),b=[...d.querySelectorAll("button")].find(e=>e.textContent==="保存所选授权"),r=b.getBoundingClientRect();return s.scrollHeight>s.clientHeight&&r.top>=0&&r.bottom<=innerHeight&&getComputedStyle(s).overflowY==="auto";})()'));
 await page.send('Emulation.clearDeviceMetricsOverride');
 await page.js('[...document.querySelectorAll("[role=dialog] button")].find(b=>b.textContent==="取消").click();true');
 await call('grant',{hash:record.contentHash,permissions:permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});const start=Date.now();while(Date.now()-start<65000)await new Promise(resolve=>setTimeout(resolve,500));
 const history=await call('plugin-command',{hash:record.contentHash,command:'example.taskretry.read'});check('actual scheduled task retries with the same run ID and bounded attempts',Array.isArray(history)&&history.length===2&&history[0].attempt===1&&history[1].attempt===2&&/^[a-f0-9-]{36}$/.test(history[0].runId)&&history[0].runId===history[1].runId);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
};
