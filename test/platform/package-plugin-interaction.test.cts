// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs'),{PackagePluginHost}=require('../../dist/runtime/platform/package-plugin-host.cjs'),Author=require('../../dist/runtime/platform/package-author.cjs'),C=require('../../dist/runtime/platform/package-contract.cjs');
function fixture(t,options={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-provider-test-')),pair=crypto.generateKeyPairSync('ed25519'),registry=new PackageRegistry(path.join(root,'data'),{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry,options);
 host.addPublisher({keyId:'provider.test.key',publisherId:'test.author',publicKey:pair.publicKey.export({type:'spki',format:'pem'})});
 t.after(async()=>{await host.close().catch(()=>{});const base=fs.realpathSync(os.tmpdir()),real=fs.realpathSync(root),rel=path.relative(base,real);assert.ok(rel.startsWith('pet-provider-test-')&&!rel.includes(path.sep));fs.rmSync(real,{recursive:true,force:true});});
 return {root,pair,registry,host};
}
async function install(f,{id,permissions,contributions,dependencies=[],sdk='^0.5.0',code}){
 const source=path.join(f.root,id);fs.mkdirSync(source);fs.writeFileSync(path.join(source,'main.js'),code);
 const manifest={packageType:'function-plugin',packageId:id,publisherId:'test.author',version:'1.0.0',name:id,license:'MIT',host:'*',sdk,dependencies,contentKind:'plugin',entrypoint:'payload/main.js',permissions:permissions.map(p=>({id:p,purpose:'测试',required:true})),contributions,data:{readMin:1,readMax:1,write:1}};
 const archive=path.join(f.root,id+'.petpkg');await Author.pack({source,manifest,output:archive,signing:{keyId:'provider.test.key',privateKey:f.pair.privateKey.export({format:'pem',type:'pkcs8'})}});
 await f.registry.install((await f.registry.preview([archive])).token);return f.registry.state.records.find(r=>r.manifest.packageId===id);
}
async function start(f,r,permissions,targets=[]){await f.host.grant(r.contentHash,{permissions,targets});await f.host.activate(r.contentHash,f.registry.state.generation);}

const {createWorldCoordinator}=require('../../dist/runtime/platform/world-coordinator.cjs');
function worldFixture(t,count=2){
 const world=createWorldCoordinator({autoTick:false}),rows=[],spoken=[];
 for(let i=0;i<count;i++){const row={name:'角色'+i,characterId:'role.'+i,bounds:{x:40+i*200,y:200,width:140,height:180},shape:{x:20,y:20,width:80,height:100},area:{x:0,y:0,width:1200,height:600},displayId:'1',visible:true,enabled:true,busy:false,locked:false,dragging:false,sleeping:false};rows.push(row);row.handle=world.register('r'+i,{read:()=>row,apply:()=>{},say:async({text,source})=>{if(!source?.startsWith('world-'))return {status:'deferred'};spoken.push(text);return {status:'presented'};}});}
 t.after(()=>world.close());return {world,rows,spoken};
}
const delay=()=>new Promise(r=>setTimeout(r,10));
async function until(predicate){for(let i=0;i<300;i++){if(predicate())return;await delay();}throw Error('timed out');}
const contrib=[{kind:'interaction',id:'test.interact.hello',title:'对话'}];
async function plugin(f,code,extra=[]){return install(f,{id:'test.interact',permissions:['interaction.handle',...extra],contributions:contrib,code});}
test('authorized interaction speaks selected turns and releases leases',async t=>{
 const f=fixture(t),w=worldFixture(t),r=await plugin(f,`import {interactions} from '@pet/sdk';export function start(){interactions.register('test.interact.hello',({participants})=>({turns:participants.map(p=>({instanceId:p.instanceId,text:'你好 '+p.name}))}));}`);
 await start(f,r,['interaction.handle'],['character:role.0','character:role.1']);await f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world);
 await until(()=>[...w.world.sessions.values()][0]?.phase==='speaking');
 for(let i=0;i<100&&w.world.sessions.size;i++){w.world.tick();await delay();}
 assert.deepEqual(w.spoken,['你好 角色0','你好 角色1']);assert.equal(w.world.locks.size,0);assert.equal(w.world.history[0].phase,'completed');
});
test('four-role interaction requires every target grant and releases all leases',async t=>{
 const f=fixture(t),w=worldFixture(t,4),r=await plugin(f,`import {interactions} from '@pet/sdk';export function start(){interactions.register('test.interact.hello',({participants})=>({turns:participants.map(p=>({instanceId:p.instanceId,text:'你好 '+p.name}))}));}`);
 const ids=['r0','r1','r2','r3'],targets=['character:role.0','character:role.1','character:role.2'];await start(f,r,['interaction.handle'],targets);
 await assert.rejects(f.host.startInteraction(r.contentHash,'test.interact.hello',ids,w.world),/pkg-target-denied/);assert.equal(w.world.locks.size,0);assert.equal(w.world.sessions.size,0);
 await f.host.grant(r.contentHash,{permissions:['interaction.handle'],targets:[...targets,'character:role.3']});await f.host.activate(r.contentHash,f.registry.state.generation);
 await f.host.startInteraction(r.contentHash,'test.interact.hello',ids,w.world);await until(()=>[...w.world.sessions.values()][0]?.phase==='speaking');
 for(let i=0;i<100&&w.world.sessions.size;i++){w.world.tick();await delay();}
 assert.deepEqual(w.spoken,['你好 角色0','你好 角色1','你好 角色2','你好 角色3']);assert.equal(w.world.locks.size,0);assert.equal(w.world.history.at(-1).phase,'completed');
});
test('authorized interaction preempts a task but denied targets leave it running',async t=>{
 let release,ready;const waiting=new Promise(r=>ready=r),f=fixture(t,{readState:()=>{ready();return new Promise(r=>release=r);}}),w=worldFixture(t);
 const r=await install(f,{id:'test.interact',permissions:['interaction.handle','task.run','state.read','storage.write'],contributions:[...contrib,{kind:'task',id:'test.interact.tick',title:'任务',intervalMs:60000}],code:`import {interactions,tasks,state,storage} from '@pet/sdk';export function start(){tasks.register('test.interact.tick',async()=>{await state.read('gate');await storage.set('late','bad')});interactions.register('test.interact.hello',({participants})=>({turns:[{instanceId:participants[0].instanceId,text:'你好'}]}));}`});
 await start(f,r,['interaction.handle','task.run','state.read','storage.write'],['character:role.0','gate']);
 const old=f.host.live.get('function-plugin:test.interact'),task=f.host.runTask(old,'test.interact.tick');task.catch(()=>{});await waiting;
 await assert.rejects(f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world),/pkg-target-denied/);assert.equal(f.host.live.get('function-plugin:test.interact'),old);assert.equal(old.taskBusy,true);
 // Update the current grant to exercise the same running task without restarting it.
 f.host.grants.get(r.contentHash).targets.push('character:role.1');
 await f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world);release({});await task.catch(()=>{});
 const current=f.host.live.get('function-plugin:test.interact');assert.notEqual(current,old);await until(()=>[...w.world.sessions.values()][0]?.phase==='speaking');
 for(let i=0;i<100&&w.world.sessions.size;i++){w.world.tick();await delay();}
 assert.deepEqual(w.spoken,['你好']);assert.equal(new Map(current.data.entries).get('late'),undefined);assert.equal(w.world.locks.size,0);
});
test('interaction rechecks the selected character after task preemption',async t=>{
 let release,ready;const waiting=new Promise(r=>ready=r),f=fixture(t,{readState:()=>{ready();return new Promise(r=>release=r);}}),w=worldFixture(t);
 const r=await install(f,{id:'test.interact',permissions:['interaction.handle','task.run','state.read'],contributions:[...contrib,{kind:'task',id:'test.interact.tick',title:'任务',intervalMs:60000}],code:`import {interactions,tasks,state} from '@pet/sdk';export function start(){tasks.register('test.interact.tick',()=>state.read('gate'));interactions.register('test.interact.hello',({participants})=>({turns:[{instanceId:participants[0].instanceId,text:'你好'}]}));}`});
 await start(f,r,['interaction.handle','task.run','state.read'],['character:role.0','character:role.1','gate']);
 const old=f.host.live.get('function-plugin:test.interact'),task=f.host.runTask(old,'test.interact.tick');task.catch(()=>{});await waiting;
 const preempt=f.host.preemptTask.bind(f.host);f.host.preemptTask=async context=>{const replacement=await preempt(context);w.rows[1].characterId='role.changed';return replacement;};
 await assert.rejects(f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world),/pkg-target-denied/);release({});await task.catch(()=>{});
 assert.notEqual(f.host.live.get('function-plugin:test.interact'),old);assert.equal(w.world.sessions.size,0);assert.equal(w.world.locks.size,0);assert.deepEqual(w.spoken,[]);
});
test('targets, declarations and malformed results fail closed',async t=>{
 const f=fixture(t),w=worldFixture(t),r=await plugin(f,`import {interactions} from '@pet/sdk';export function start(){interactions.register('test.interact.hello',()=>({turns:[{instanceId:'outsider',text:'bad'}]}));}`);
 await start(f,r,['interaction.handle'],['character:role.0']);
 for(const ids of [['r0','r1'],['r0','r0'],['r0','missing']])await assert.rejects(f.host.startInteraction(r.contentHash,'test.interact.hello',ids,w.world));
 assert.equal(w.world.locks.size,0);await f.host.grant(r.contentHash,{permissions:['interaction.handle'],targets:['character:role.0','character:role.1']});await f.host.activate(r.contentHash,f.registry.state.generation);
 await assert.rejects(f.host.startInteraction(r.contentHash,'test.interact.unknown',['r0','r1'],w.world));
 await f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world);await until(()=>w.world.sessions.size===0);assert.equal(w.world.locks.size,0);assert.equal(w.spoken.length,0);assert.equal(w.world.history[0].phase,'failed');
});
test('interruption cancels pending handler, late writes and restores plugin',async t=>{
 let release,ready;const waiting=new Promise(r=>ready=r),f=fixture(t,{readState:()=>{ready();return new Promise(r=>release=r);}}),w=worldFixture(t);
 const r=await plugin(f,`import {interactions,state,storage} from '@pet/sdk';export function start(){interactions.register('test.interact.hello',async({participants})=>{await state.read('gate');await storage.set('late','bad');return {turns:[{instanceId:participants[0].instanceId,text:'late'}]}});}`,['state.read','storage.write']);
 await start(f,r,['interaction.handle','state.read','storage.write'],['character:role.0','character:role.1','gate']);const old=f.host.live.get('function-plugin:test.interact');await f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world);await waiting;
 w.rows[0].handle.interrupt('用户拖动');assert.equal(w.world.locks.size,0);release({});await until(()=>{const current=f.host.live.get('function-plugin:test.interact');return current&&current!==old;});const current=f.host.live.get('function-plugin:test.interact');assert.equal(new Map(current.data.entries).get('late'),undefined);assert.equal(w.spoken.length,0);
});
test('interrupted interaction cannot commit late scoped storage writes',async t=>{
 let release,ready;const waiting=new Promise(r=>ready=r),f=fixture(t,{scopeCatalogue:()=>[{target:'platform',label:'platform',generation:'run'}],readState:()=>{ready();return new Promise(r=>release=r);}}),w=worldFixture(t);
 const permissions=['interaction.handle','state.read','storage.read','storage.write'],r=await install(f,{id:'test.interact',sdk:'^0.10.0',permissions,contributions:contrib,code:`import {interactions,state,storage} from '@pet/sdk';export function start(){interactions.register('test.interact.hello',async({participants})=>{const s=(await storage.scopes())[0];await storage.scopedSet(s.handle,'before','kept');await state.read('gate');await storage.scopedSet(s.handle,'late','bad');return {turns:[{instanceId:participants[0].instanceId,text:'late'}]};});}`});
 await f.host.grant(r.contentHash,{permissions,targets:['character:role.0','character:role.1','gate'],storageTargets:['platform']});await f.host.activate(r.contentHash,f.registry.state.generation);
 const old=f.host.live.get('function-plugin:test.interact');await f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world);await waiting;
 const meta={operationId:old.interactionSession.operationId},handle=[...old.scopeHandles.tokens.keys()][0];w.rows[0].handle.interrupt('用户拖动');assert.equal(w.world.locks.size,0);
 await assert.rejects(f.host.rpc(old,'storage.scopedSet',{handle,key:'late',value:'bad'},meta),/pkg-permission-denied/);release({});
 await until(()=>{const current=f.host.live.get('function-plugin:test.interact');return current&&current!==old;});const current=f.host.live.get('function-plugin:test.interact'),rows=new Map(current.data.scopedEntries),entries=new Map(rows.get('platform'));
 assert.equal(entries.get('before'),'kept');assert.equal(entries.has('late'),false);assert.equal(w.spoken.length,0);
});
test('SDK 0.5 is required for interaction permission',()=>{
 const m=structuredClone(require('../../docs/package-examples/counter/manifest.json'));m.packageFormatVersion=3;m.fileIndex={path:'files.json',sha256:'a'.repeat(64)};m.sdk='^0.5.0';m.permissions.push({id:'interaction.handle',purpose:'测试',required:true});m.contributions.push({kind:'interaction',id:m.packageId+'.hello',title:'对话'});C.manifest(m);assert.throws(()=>C.compatible(m,{hostVersion:'0.3.0-preview.8',platform:'win32',sdkVersion:['0.4.0']}),/pkg-sdk-incompatible/);m.sdk='^0.4.0';assert.throws(()=>C.manifest(m),/pkg-contribution/);
});

for(const action of ['pause','revoke'])test(action+' cancels pending interaction and prevents late output',async t=>{
 let release,ready;const waiting=new Promise(r=>ready=r),f=fixture(t,{readState:()=>{ready();return new Promise(r=>release=r);}}),w=worldFixture(t);
 const r=await plugin(f,`import {interactions,state} from '@pet/sdk';export function start(){interactions.register('test.interact.hello',async({participants})=>{await state.read('gate');return {turns:[{instanceId:participants[0].instanceId,text:'late'}]}});}`,['state.read']);
 await start(f,r,['interaction.handle','state.read'],['character:role.0','character:role.1','gate']);await f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world);await waiting;
 if(action==='pause')w.world.pause();else await f.host.revoke(r.contentHash);assert.equal(w.world.locks.size,0);assert.equal(w.world.sessions.size,0);if(action==='pause'){await f.host.close();assert.equal(f.host.backgroundRestarts.size,0);}release({});await delay();assert.equal(w.spoken.length,0);if(action==='revoke')assert.equal(f.host.live.has('function-plugin:test.interact'),false);
});

test('public interaction example packages and runs with real SDK',async t=>{
 const f=fixture(t),w=worldFixture(t),dir=path.resolve(__dirname,'../../docs/package-examples/interaction');
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')),archive=path.join(f.root,'public.petpkg');manifest.publisherId='test.author';
 await Author.pack({source:path.join(dir,'payload'),manifest,output:archive,signing:{keyId:'provider.test.key',privateKey:f.pair.privateKey.export({format:'pem',type:'pkcs8'})}});
 await f.registry.install((await f.registry.preview([archive])).token);const r=f.registry.state.records.find(x=>x.manifest.packageId===manifest.packageId);await start(f,r,['interaction.handle'],['character:role.0','character:role.1']);
 await f.host.startInteraction(r.contentHash,'example.interaction.hello',['r0','r1'],w.world);await until(()=>[...w.world.sessions.values()][0]?.phase==='speaking');for(let i=0;i<100&&w.world.sessions.size;i++){w.world.tick();await delay();}assert.equal(w.spoken.length,2);assert.equal(w.world.history[0].phase,'completed');
});
test('capability queries reject invalid arguments and stop with the interaction scope',async t=>{
 let release,ready;const waiting=new Promise(r=>ready=r),f=fixture(t,{readState:()=>{ready();return new Promise(r=>release=r);}}),w=worldFixture(t);
 const r=await install(f,{id:'test.interact',sdk:'^0.6.0',permissions:['interaction.handle','state.read'],contributions:contrib,code:`import {interactions,state} from '@pet/sdk';export function start(){interactions.register('test.interact.hello',async()=>{await state.read('gate');return {turns:[]}});}`});
 await start(f,r,['interaction.handle','state.read'],['character:role.0','character:role.1','gate','platform']);await f.host.startInteraction(r.contentHash,'test.interact.hello',['r0','r1'],w.world);await waiting;
 const context=f.host.live.get('function-plugin:test.interact'),meta={operationId:context.interactionSession.operationId};
 assert.equal(await f.host.rpc(context,'capabilities.has',{permission:'interaction.handle',target:'character:role.0'},meta),true);
 assert.equal(await f.host.rpc(context,'capabilities.has',{permission:'interaction.handle',target:'platform'},meta),false);
 await assert.rejects(f.host.rpc(context,'capabilities.has',{permission:'unknown'},meta),/pkg-capability-query/);
 await assert.rejects(f.host.rpc(context,'capabilities.has',{permission:'storage.read',target:'gate'},meta),/pkg-capability-query/);
 w.rows[0].handle.interrupt('用户拖动');await assert.rejects(f.host.rpc(context,'capabilities.has',{permission:'state.read'},meta),/pkg-permission-denied/);release({});
});
