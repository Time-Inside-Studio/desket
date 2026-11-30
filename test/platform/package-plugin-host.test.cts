// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs'),{PackagePluginHost}=require('../../dist/runtime/platform/package-plugin-host.cjs');
const Author=require('../../dist/runtime/platform/package-author.cjs');
function fixture(t,options={}){const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-plugin-host-')),pair=crypto.generateKeyPairSync('ed25519'),data=path.join(root,'data'),registry=new PackageRegistry(data,{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry,options);
 t.after(async()=>{await host.close().catch(()=>{});assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(root,{recursive:true,force:true});});
 host.addPublisher({keyId:'test.key',publisherId:'test.author',publicKey:pair.publicKey.export({format:'pem',type:'spki'})});return {root,pair,data,registry,host};}
const source='import {commands,storage,state,network} from "@pet/sdk";export async function start(){const count=await storage.get("count")||0;await storage.set("count",count+1);commands.register("test.plugin.read",()=>storage.get("count"));commands.register("test.plugin.state",args=>state.read(args.target));commands.register("test.plugin.network",args=>network.request(args.url));}';
async function install(f,{version='1.0.0',code=source,dataVersion=1,permissions,dependencies=[],contributions,sdk='^0.1.0',publisher='test.author',keyId='test.key',pair=f.pair}={}){
 const folder=path.join(f.root,'source-'+version+'-'+publisher);fs.mkdirSync(folder);fs.writeFileSync(path.join(folder,'main.js'),code);
 const manifest={packageType:'function-plugin',packageId:'test.plugin',publisherId:publisher,version,name:'独立离线插件',license:'MIT',host:'*',sdk,contentKind:'plugin',entrypoint:'payload/main.js',dependencies,
 permissions:permissions||[{id:'storage.read',purpose:'读取私有计数',required:true},{id:'storage.write',purpose:'保存私有计数',required:true},{id:'ui.contribute',purpose:'提供命令',required:true},{id:'state.read',purpose:'读取批准目标',required:false},{id:'network.request',purpose:'访问批准服务',required:false,origins:['https://example.invalid']}],
 contributions:contributions||['read','state','network'].map(n=>({kind:'command',id:'test.plugin.'+n,title:n})),data:{readMin:dataVersion,readMax:dataVersion,write:dataVersion}};
 const output=path.join(f.root,version+'-'+publisher+'.petpkg');await Author.pack({source:folder,manifest,output,signing:{keyId,privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})}});
 const p=await f.registry.preview([output]);await f.registry.install(p.token);return f.registry.state.records.find(r=>r.manifest.version===version);
}
const baseGrant={permissions:['storage.read','storage.write','ui.contribute'],targets:[]};
test('plugin data export requires an inactive plugin and never overwrites a destination',async t=>{
 const f=fixture(t),record=await install(f),exportOne=require('../../dist/runtime/platform/package-plugin-backup.cjs').exportOne,contract=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs'),file=path.join(f.root,'backup.pet-plugin-data-backup');
 await f.host.grant(record.contentHash,baseGrant);await f.host.activate(record.contentHash,f.registry.state.generation);let args={registry:f.registry,host:f.host,hash:record.contentHash,generation:f.registry.state.generation,file};await assert.rejects(exportOne(args),/pkg-plugin-active/);assert.equal(fs.existsSync(file),false);
 await f.host.deactivate(record.contentHash,f.registry.state.generation);args={...args,generation:f.registry.state.generation};await assert.rejects(exportOne({...args,guard:()=>{throw Error('cancelled');}}),/cancelled/);assert.equal(fs.existsSync(file),false);
 const result=await exportOne(args),before=fs.readFileSync(file),archive=contract.verify(JSON.parse(before));assert.equal(result.ok,true);assert.equal(archive.items[0].packageId,'test.plugin');assert.equal(archive.items[0].data.entries.find(row=>row[0]==='count')[1],1);assert.equal(JSON.stringify(archive).includes('permissions'),false);
 await assert.rejects(exportOne(args));assert.deepEqual(fs.readFileSync(file),before);await assert.rejects(exportOne({...args,file:path.join(f.root,'other.pet-plugin-data-backup'),generation:0}),/pkg-revision-conflict/);
});
test('persistent task backup preserves records but restores with a fresh schedule',async t=>{
 const timers=new Set(),f=fixture(t,{now:()=>100000,setTimer:(fn,ms)=>{const timer={fn,ms,unref(){}};timers.add(timer);return timer;},clearTimer:timer=>timers.delete(timer)});
 const permissions=['task.run','storage.read','storage.write'].map(id=>({id,purpose:'测试',required:true})),contributions=[{kind:'task',id:'test.plugin.tick',title:'测试任务',intervalMs:60000,schedule:'persistent'}];
 const record=await install(f,{sdk:'^0.7.0',permissions,contributions,code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async()=>{});}`});await f.host.grant(record.contentHash,{permissions:permissions.map(p=>p.id),targets:[]});await f.host.activate(record.contentHash,f.registry.state.generation);await f.host.deactivate(record.contentHash,f.registry.state.generation);
 const ref=f.registry.state.pluginData['function-plugin:test.plugin'],store=f.host.dataFile(ref),before=fs.readFileSync(store),data=JSON.parse(before),file=path.join(f.root,'task-backup.pet-plugin-data-backup'),B=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs');assert.equal(data.taskSchedules.length,1);
 await require('../../dist/runtime/platform/package-plugin-backup.cjs').exportOne({registry:f.registry,host:f.host,hash:record.contentHash,generation:f.registry.state.generation,file});const archive=B.verify(JSON.parse(fs.readFileSync(file)));assert.equal(archive.version,2);assert.deepEqual(archive.items[0].data.taskSchedules,data.taskSchedules);assert.deepEqual(fs.readFileSync(store),before);
 await f.registry.mutate(f.registry.state.generation,next=>{delete next.pluginData['function-plugin:test.plugin'];delete next.pluginDataOwners['function-plugin:test.plugin'];});const service={registry:f.registry,plugins:f.host,library:{builtin:null},operation:fn=>fn()},controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[file]})},window:()=>null}),preview=await controller('plugin-data-preview');assert.equal(preview.reason,'ready');assert.equal(preview.resetTaskSchedules,true);await controller('plugin-data-restore',{token:preview.token,ack:true});
 const restored=f.host.dataFile(f.registry.state.pluginData['function-plugin:test.plugin']);assert.equal(JSON.parse(fs.readFileSync(restored)).taskSchedules,undefined);assert.deepEqual(fs.readFileSync(store),before);assert.deepEqual(f.registry.state.active,{});assert.equal(timers.size,0);
 await f.host.activate(record.contentHash,f.registry.state.generation);assert.equal([...timers][0].ms,60000);assert.equal(f.host.live.get('function-plugin:test.plugin').data.taskSchedules[0].nextDue,160000);
});
test('plugin backup controller rechecks file and requires acknowledgement without granting or replacing data',async t=>{
 const f=fixture(t),record=await install(f),B=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs'),archive=B.create([{packageId:'test.plugin',publisherId:'test.author',contentHash:record.contentHash,data:{format:'pet-package-manager-plugin-data',version:1,dataVersion:1,entries:[['count',7]],settings:{}}}]),file=path.join(f.root,'restore.pet-plugin-data-backup');fs.writeFileSync(file,JSON.stringify(archive));
 const service={registry:f.registry,plugins:f.host,library:{builtin:null},operation:fn=>fn()},dialog={showOpenDialog:async()=>({canceled:false,filePaths:[file]})},controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog,window:()=>null});
 let preview=await controller('plugin-data-preview');assert.equal(preview.reason,'ready');assert.equal(JSON.stringify(preview).includes(f.root),false);await assert.rejects(controller('plugin-data-restore',{token:preview.token,ack:false}),/pkg-input/);
 const changed=structuredClone(archive.items);changed[0].data.entries[0][1]=8;fs.writeFileSync(file,JSON.stringify(B.create(changed)));await assert.rejects(controller('plugin-data-restore',{token:preview.token,ack:true}),/pkg-source-changed/);assert.equal(f.registry.state.pluginData,undefined);fs.writeFileSync(file,JSON.stringify(archive));preview=await controller('plugin-data-preview');await controller('plugin-data-restore',{token:preview.token,ack:true});assert.equal(f.registry.state.pluginDataOwners['function-plugin:test.plugin'],'test.author');assert.equal(f.host.grants.size,0);assert.deepEqual(f.registry.state.active,{});assert.equal(JSON.parse(fs.readFileSync(f.host.dataFile(f.registry.state.pluginData['function-plugin:test.plugin']))).entries[0][1],7);
 await assert.rejects(controller('plugin-data-restore',{token:preview.token,ack:true}),/pkg-selection-expired/);preview=await controller('plugin-data-preview');assert.equal(preview.reason,'existing-data');await assert.rejects(controller('plugin-data-restore',{token:preview.token,ack:true}),/existing-data/);
});
test('plugin backup controller refuses a source changed during restore before publication',async t=>{
 const f=fixture(t),record=await install(f),B=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs'),archive=B.create([{packageId:'test.plugin',publisherId:'test.author',contentHash:record.contentHash,data:{format:'pet-package-manager-plugin-data',version:1,dataVersion:1,entries:[['count',7]],settings:{}}}]),file=path.join(f.root,'restore.pet-plugin-data-backup');fs.writeFileSync(file,JSON.stringify(archive));
 const service={registry:f.registry,plugins:f.host,library:{builtin:null},operation:fn=>fn()},controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[file]})},window:()=>null}),preview=await controller('plugin-data-preview'),generation=f.registry.state.generation,changed=structuredClone(archive.items);changed[0].data.entries[0][1]=8;const replacement=JSON.stringify(B.create(changed));
 f.registry.hooks.phase=phase=>{if(phase==='generation')fs.writeFileSync(file,replacement);};try{await assert.rejects(controller('plugin-data-restore',{token:preview.token,ack:true}),/pkg-source-changed/);}finally{f.registry.hooks.phase=null;}
 assert.equal(fs.readFileSync(file,'utf8'),replacement);f.registry.load();assert.equal(f.registry.state.generation,generation);assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);
});
test('plugin backup restoration preserves a replaced recovery marker after publication',async t=>{
 const f=fixture(t),record=await install(f),B=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs'),archive=B.create([{packageId:'test.plugin',publisherId:'test.author',contentHash:record.contentHash,data:{format:'pet-package-manager-plugin-data',version:1,dataVersion:1,entries:[['count',7]],settings:{}}}]),file=path.join(f.root,'restore.pet-plugin-data-backup');fs.writeFileSync(file,JSON.stringify(archive));
 const service={registry:f.registry,plugins:f.host,library:{builtin:null},operation:fn=>fn()},controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[file]})},window:()=>null}),preview=await controller('plugin-data-preview');let marker;
 f.registry.hooks.phase=phase=>{if(phase==='committed'){marker=path.join(f.registry.root,'plugin-data',f.registry.state.pluginData['function-plugin:test.plugin'],'restore.pet-plugin-data-backup');fs.renameSync(marker,marker+'.original');fs.writeFileSync(marker,'replacement owned by another writer');}};
 try{await controller('plugin-data-restore',{token:preview.token,ack:true});}finally{f.registry.hooks.phase=null;}
 assert.equal(fs.readFileSync(marker,'utf8'),'replacement owned by another writer');assert.deepEqual(B.verify(JSON.parse(fs.readFileSync(marker+'.original'))),archive);assert.equal(JSON.parse(fs.readFileSync(f.host.dataFile(f.registry.state.pluginData['function-plugin:test.plugin']))).entries[0][1],7);
});
test('interrupted backup candidates require confirmation and retain the original on retry',async t=>{
 const f=fixture(t),record=await install(f),B=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs'),ref=crypto.randomUUID(),dir=path.join(f.registry.root,'plugin-data',ref),data={format:'pet-package-manager-plugin-data',version:1,dataVersion:1,entries:[['count',9]],settings:{}},archive=B.create([{packageId:'test.plugin',publisherId:'test.author',contentHash:record.contentHash,data}]);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'restore.pet-plugin-data-backup'),JSON.stringify(archive));fs.writeFileSync(path.join(dir,'store.json'),'{partial');
 const service={registry:f.registry,plugins:f.host,library:{builtin:null},operation:fn=>fn()},controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog:{},window:()=>null});let pending=(await controller('plugin-data-pending')).items;assert.equal(pending.length,1);assert.equal(pending[0].integrity,'different');assert.equal(JSON.stringify(pending).includes(ref),false);await assert.rejects(controller('plugin-data-retry',{token:pending[0].token,ack:false}),/pkg-input/);
 const altered=structuredClone(archive.items);altered[0].data.entries[0][1]=10;fs.writeFileSync(path.join(dir,'restore.pet-plugin-data-backup'),JSON.stringify(B.create(altered)));await assert.rejects(controller('plugin-data-retry',{token:pending[0].token,ack:true}),/pkg-source-changed/);assert.equal(f.registry.state.pluginData,undefined);fs.writeFileSync(path.join(dir,'restore.pet-plugin-data-backup'),JSON.stringify(archive));pending=(await controller('plugin-data-pending')).items;await controller('plugin-data-retry',{token:pending[0].token,ack:true});assert.notEqual(f.registry.state.pluginData['function-plugin:test.plugin'],ref);assert.equal(fs.readFileSync(path.join(dir,'store.json'),'utf8'),'{partial');assert.deepEqual(f.registry.state.active,{});assert.equal(f.host.grants.size,0);
});
test('interrupted task backup retry preserves its marker and resets pending retries',async t=>{
 const f=fixture(t),record=await install(f),B=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs'),ref=crypto.randomUUID(),dir=path.join(f.registry.root,'plugin-data',ref),data={format:'pet-package-manager-plugin-data',version:1,dataVersion:1,entries:[['count',9]],settings:{},taskSchedules:[{id:'test.plugin.tick',contentHash:record.contentHash,intervalMs:60000,nextDue:100000,retry:{runId:crypto.randomUUID(),attempt:2,due:101000}}]},archive=B.create([{packageId:'test.plugin',publisherId:'test.author',contentHash:record.contentHash,data}]);fs.mkdirSync(dir,{recursive:true});const marker=path.join(dir,'restore.pet-plugin-data-backup'),store=path.join(dir,'store.json');fs.writeFileSync(marker,JSON.stringify(archive));fs.writeFileSync(store,require('../../dist/runtime/platform/package-contract.cjs').bytes(B.restoreData(archive,'test.plugin').data));const original=fs.readFileSync(marker);
 const service={registry:f.registry,plugins:f.host,library:{builtin:null},operation:fn=>fn()},controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog:{},window:()=>null}),pending=(await controller('plugin-data-pending')).items;assert.equal(pending.length,1);assert.equal(pending[0].integrity,'complete');assert.equal(pending[0].resetTaskSchedules,true);await controller('plugin-data-retry',{token:pending[0].token,ack:true});
 assert.deepEqual(fs.readFileSync(marker),original);assert.notEqual(f.registry.state.pluginData['function-plugin:test.plugin'],ref);const recovered=JSON.parse(fs.readFileSync(f.host.dataFile(f.registry.state.pluginData['function-plugin:test.plugin'])));assert.equal(recovered.taskSchedules,undefined);assert.deepEqual(recovered.entries,data.entries);assert.deepEqual(f.registry.state.active,{});assert.equal(f.host.grants.size,0);
});
test('task backup contract rejects malformed schedules, version changes and tampering',()=>{
 const B=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs'),row={packageId:'test.plugin',publisherId:'test.author',contentHash:'a'.repeat(64),data:{format:'pet-package-manager-plugin-data',version:1,dataVersion:1,entries:[['count',1]],settings:{},taskSchedules:[{id:'test.plugin.tick',contentHash:'a'.repeat(64),intervalMs:60000,nextDue:100000,retry:{runId:crypto.randomUUID(),attempt:2,due:101000}}]}};
 const archive=B.create([row]);assert.equal(archive.version,2);assert.deepEqual(B.verify(archive),archive);let bad=structuredClone(archive);bad.items[0].data.taskSchedules[0].nextDue++;assert.throws(()=>B.verify(bad));bad=structuredClone(archive);bad.version=1;assert.throws(()=>B.verify(bad));bad=structuredClone(row);bad.data.taskSchedules.push(structuredClone(bad.data.taskSchedules[0]));assert.throws(()=>B.create([bad]));bad=structuredClone(row);bad.data.taskSchedules[0].retry.attempt=1;assert.throws(()=>B.create([bad]));
});
test('pending inventory counts unmarked unreferenced stores without exposing or changing them',async t=>{
 const f=fixture(t),record=await install(f);await f.host.grant(record.contentHash,baseGrant);await f.host.activate(record.contentHash,f.registry.state.generation);await f.host.deactivate(record.contentHash,f.registry.state.generation);
 const activeRef=f.registry.state.pluginData['function-plugin:test.plugin'],root=path.join(f.registry.root,'plugin-data'),unknown=path.join(root,crypto.randomUUID());fs.mkdirSync(unknown);const privateFile=path.join(unknown,'store.json');fs.writeFileSync(privateFile,'private test value');
 const service={registry:f.registry,plugins:f.host,library:{builtin:null},operation:fn=>fn()},controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog:{},window:()=>null}),result=await controller('plugin-data-pending');assert.ok(result.unmarked>=1);assert.equal(JSON.stringify(result).includes('private test value'),false);assert.equal(JSON.stringify(result).includes(activeRef),false);assert.equal(fs.readFileSync(privateFile,'utf8'),'private test value');assert.ok(fs.existsSync(f.host.dataFile(activeRef)));
});
test('pending inventory counts interrupted or active store temp files without reading or modifying them',async t=>{
 const f=fixture(t),record=await install(f);await f.host.grant(record.contentHash,baseGrant);await f.host.activate(record.contentHash,f.registry.state.generation);
 const ref=f.registry.state.pluginData['function-plugin:test.plugin'],folder=path.dirname(f.host.dataFile(ref)),root=path.dirname(folder),orphan=path.join(root,crypto.randomUUID());fs.mkdirSync(orphan);
 const first=path.join(folder,'store.json.tmp-'+crypto.randomUUID()),second=path.join(orphan,'store.json.tmp-'+crypto.randomUUID());fs.writeFileSync(first,'private fragment');fs.writeFileSync(second,'other fragment');fs.writeFileSync(path.join(folder,'store.json.tmp-invalid'),'ignored');fs.mkdirSync(path.join(folder,'store.json.tmp-'+crypto.randomUUID()));
 const service={registry:f.registry,plugins:f.host,library:{builtin:null},operation:fn=>fn()},controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog:{},window:()=>null});
 const result=await controller('plugin-data-pending');assert.equal(result.temporaryWrites,2);assert.ok(result.unmarked>=1);assert.doesNotMatch(JSON.stringify(result),/private fragment|other fragment/);assert.equal(fs.readFileSync(first,'utf8'),'private fragment');assert.equal(fs.readFileSync(second,'utf8'),'other fragment');
 fs.unlinkSync(first);fs.unlinkSync(second);assert.equal((await controller('plugin-data-pending')).temporaryWrites,0);
});
test('uninstalled plugin data remains bound to its publisher across restart and reinstall',async t=>{
 const f=fixture(t),first=await install(f);await f.host.grant(first.contentHash,baseGrant);await f.host.activate(first.contentHash,f.registry.state.generation);
 const reference=f.registry.state.pluginData['function-plugin:test.plugin'],before=fs.readFileSync(f.host.dataFile(reference));await f.host.deactivate(first.contentHash,f.registry.state.generation);
 // Simulate a legacy registry whose installed plugin data predates owner metadata.
 await f.registry.mutate(f.registry.state.generation,next=>{delete next.pluginDataOwners;});
 await require('../../dist/runtime/platform/package-lifecycle.cjs').createLifecycle(f.registry).uninstall(first.contentHash,f.registry.state.generation);
 const reopened=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'});assert.equal(reopened.state.pluginData['function-plugin:test.plugin'],reference);assert.equal(reopened.state.pluginDataOwners['function-plugin:test.plugin'],'test.author');
 const other=crypto.generateKeyPairSync('ed25519');f.host.addPublisher({keyId:'other.key',publisherId:'other.author',publicKey:other.publicKey.export({format:'pem',type:'spki'})});
 await assert.rejects(install(f,{version:'2.0.0',publisher:'other.author',keyId:'other.key',pair:other}),/pkg-publisher-conflict/);assert.deepEqual(fs.readFileSync(f.host.dataFile(reference)),before);
 const again=await install(f,{version:'1.1.0'});await f.host.grant(again.contentHash,baseGrant);await f.host.activate(again.contentHash,f.registry.state.generation);assert.equal(await f.host.command(again.contentHash,'test.plugin.read',{}),2);
});
test('legacy orphaned data with unknown owner is preserved and cannot be reassigned',async t=>{
 const f=fixture(t),first=await install(f);await f.host.grant(first.contentHash,baseGrant);await f.host.activate(first.contentHash,f.registry.state.generation);const key='function-plugin:test.plugin',ref=f.registry.state.pluginData[key],before=fs.readFileSync(f.host.dataFile(ref));await f.host.deactivate(first.contentHash,f.registry.state.generation);
 await f.registry.mutate(f.registry.state.generation,next=>{next.records=[];delete next.pluginDataOwners;});const generation=f.registry.state.generation;
 await assert.rejects(install(f,{version:'1.1.0'}),/pkg-plugin-data-owner-unknown/);assert.equal(f.registry.state.generation,generation);assert.deepEqual(fs.readFileSync(f.host.dataFile(ref)),before);
});
test('explicit orphan recovery binds only a rechecked trusted package without granting or starting it',async t=>{
 const f=fixture(t),first=await install(f);await f.host.grant(first.contentHash,baseGrant);await f.host.activate(first.contentHash,f.registry.state.generation);const key='function-plugin:test.plugin',ref=f.registry.state.pluginData[key],file=f.host.dataFile(ref),before=fs.readFileSync(file);await f.host.deactivate(first.contentHash,f.registry.state.generation);
 await f.host.revoke(first.contentHash);await f.registry.mutate(f.registry.state.generation,next=>{next.records=[];delete next.pluginDataOwners;});
 const recovery=require('../../dist/runtime/platform/package-plugin-owner-recovery.cjs'),archive=path.join(f.root,'1.0.0-test.author.petpkg'),plan=await recovery.preview(f.registry,f.host,archive);assert.equal(plan.packageId,'test.plugin');assert.equal(plan.publisherId,'test.author');assert.equal(plan.dataHash,crypto.createHash('sha256').update(before).digest('hex'));
 const changed=JSON.parse(before);changed.entries.push(['changed','value']);fs.writeFileSync(file,JSON.stringify(changed));await assert.rejects(recovery.confirm(f.registry,f.host,plan),/pkg-plugin-data-owner-changed/);assert.equal(f.registry.state.pluginDataOwners?.[key],undefined);fs.writeFileSync(file,before);
 const generation=f.registry.state.generation;await f.registry.mutate(generation,()=>{});await assert.rejects(recovery.confirm(f.registry,f.host,plan),/pkg-revision-conflict/);
 const fresh=await recovery.preview(f.registry,f.host,archive);await recovery.confirm(f.registry,f.host,fresh);assert.equal(f.registry.state.pluginDataOwners[key],'test.author');assert.deepEqual(fs.readFileSync(file),before);assert.deepEqual(f.registry.state.active,{});assert.equal(f.host.live.size,0);assert.equal(f.host.grants.size,0);
 const installed=await f.registry.preview([archive]);await f.registry.install(installed.token);assert.equal(f.registry.state.pluginData[key],ref);
});
test('orphan recovery refuses untrusted, revoked and changed signed archives',async t=>{
 const f=fixture(t),first=await install(f);await f.host.grant(first.contentHash,baseGrant);await f.host.activate(first.contentHash,f.registry.state.generation);await f.host.deactivate(first.contentHash,f.registry.state.generation);await f.registry.mutate(f.registry.state.generation,next=>{next.records=[];delete next.pluginDataOwners;});
 const recovery=require('../../dist/runtime/platform/package-plugin-owner-recovery.cjs'),archive=path.join(f.root,'1.0.0-test.author.petpkg'),plan=await recovery.preview(f.registry,f.host,archive);f.registry.options.revokedKeyIds.add('test.key');await assert.rejects(recovery.confirm(f.registry,f.host,plan),/pkg-untrusted-publisher/);f.registry.options.revokedKeyIds.delete('test.key');
 const trusted=f.registry.options.trustedKeys.get('test.key');f.registry.options.trustedKeys.delete('test.key');await assert.rejects(recovery.preview(f.registry,f.host,archive),/pkg-untrusted-publisher/);f.registry.options.trustedKeys.set('test.key',trusted);
 fs.appendFileSync(archive,'changed');await assert.rejects(recovery.confirm(f.registry,f.host,plan),/pkg-plugin-data-owner-changed|pkg-archive/);assert.equal(f.registry.state.pluginDataOwners,undefined);
});
test('orphan recovery rechecks revocation and cancellation immediately before publishing',async t=>{
 const f=fixture(t),first=await install(f);await f.host.grant(first.contentHash,baseGrant);await f.host.activate(first.contentHash,f.registry.state.generation);await f.host.deactivate(first.contentHash,f.registry.state.generation);await f.registry.mutate(f.registry.state.generation,next=>{next.records=[];delete next.pluginDataOwners;});
 const recovery=require('../../dist/runtime/platform/package-plugin-owner-recovery.cjs'),archive=path.join(f.root,'1.0.0-test.author.petpkg'),plan=await recovery.preview(f.registry,f.host,archive),generation=f.registry.state.generation;
 f.registry.hooks.phase=async phase=>{if(phase==='generation')f.registry.options.revokedKeyIds.add('test.key');};
 await assert.rejects(recovery.confirm(f.registry,f.host,plan),/pkg-untrusted-publisher/);assert.equal(f.registry.state.generation,generation);assert.equal(f.registry.state.pluginDataOwners,undefined);
 f.registry.hooks.phase=undefined;f.registry.options.revokedKeyIds.delete('test.key');const fresh=await recovery.preview(f.registry,f.host,archive);let calls=0;
 await assert.rejects(recovery.confirm(f.registry,f.host,fresh,()=>{if(++calls===1)throw new Error('cancelled');}),/cancelled/);assert.equal(f.registry.state.pluginDataOwners,undefined);
});
test('orphan recovery controller requires acknowledgement and consumes its private selection',async t=>{
 const f=fixture(t),first=await install(f);await f.host.grant(first.contentHash,baseGrant);await f.host.activate(first.contentHash,f.registry.state.generation);await f.host.deactivate(first.contentHash,f.registry.state.generation);await f.registry.mutate(f.registry.state.generation,next=>{next.records=[];delete next.pluginDataOwners;});
 const archive=path.join(f.root,'1.0.0-test.author.petpkg'),service={registry:f.registry,plugins:f.host,operation:fn=>fn()},dialog={showOpenDialog:async()=>({canceled:false,filePaths:[archive]})};
 const controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service,dialog,window:()=>null});const preview=await controller('plugin-owner-preview');
 assert.equal(JSON.stringify(preview).includes(f.root),false);assert.equal(preview.dataHash,undefined);await assert.rejects(controller('plugin-owner-confirm',{token:preview.token,ack:false}),/pkg-input/);assert.equal(f.registry.state.pluginDataOwners,undefined);
 await controller('plugin-owner-confirm',{token:preview.token,ack:true});await assert.rejects(controller('plugin-owner-confirm',{token:preview.token,ack:true}),/pkg-selection-expired/);assert.equal(f.registry.state.pluginDataOwners['function-plugin:test.plugin'],'test.author');
});
test('duplicate plugin data references and inconsistent owners are rejected without changing registry',async t=>{
 const f=fixture(t),first=await install(f);await f.host.grant(first.contentHash,baseGrant);await f.host.activate(first.contentHash,f.registry.state.generation);const key='function-plugin:test.plugin',ref=f.registry.state.pluginData[key],generation=f.registry.state.generation;
 await assert.rejects(f.registry.mutate(generation,next=>{next.pluginData['function-plugin:other.plugin']=ref;}),/pkg-registry-damaged/);
 await assert.rejects(f.registry.mutate(generation,next=>{next.pluginDataOwners[key]='other.author';}),/pkg-registry-damaged/);
 assert.equal(f.registry.state.generation,generation);assert.equal(new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}).state.pluginData[key],ref);
});
for(const phase of ['prepared','committed'])test('forced termination during plugin uninstall preserves data and owner at '+phase,async t=>{
 const {fork}=require('node:child_process'),f=fixture(t),first=await install(f);await f.host.grant(first.contentHash,baseGrant);await f.host.activate(first.contentHash,f.registry.state.generation);const key='function-plugin:test.plugin',ref=f.registry.state.pluginData[key],bytes=fs.readFileSync(f.host.dataFile(ref));await f.host.deactivate(first.contentHash,f.registry.state.generation);
 await f.registry.mutate(f.registry.state.generation,next=>{delete next.pluginDataOwners;});
 const child=fork(path.resolve(__dirname,'../../mvp/plugin-data-backup-20261119/owner-crash-fixture.cjs'),[f.data,first.contentHash,phase],{silent:true});let stderr='';child.stderr.on('data',value=>stderr+=value);t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('phase timeout '+stderr)),15000);child.once('message',value=>{clearTimeout(timer);value.phase===phase?resolve():reject(Error('unexpected phase'));});child.once('exit',(code,signal)=>{clearTimeout(timer);reject(Error('early exit '+code+' '+signal+' '+stderr));});});
 const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;
 const reopened=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'});assert.equal(reopened.error,null);assert.equal(reopened.state.pluginData[key],ref);assert.deepEqual(fs.readFileSync(f.host.dataFile(ref)),bytes);
 if(phase==='prepared'){assert.ok(reopened.state.records.some(r=>r.contentHash===first.contentHash));assert.equal(reopened.state.pluginDataOwners?.[key],undefined);await require('../../dist/runtime/platform/package-lifecycle.cjs').createLifecycle(reopened).uninstall(first.contentHash,reopened.state.generation);}
 else assert.ok(!reopened.state.records.some(r=>r.contentHash===first.contentHash));
 assert.equal(reopened.state.pluginDataOwners[key],'test.author');assert.equal(new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}).state.pluginDataOwners[key],'test.author');
});
for(const phase of ['before','after'])for(const scope of ['platform','character:test.role','profile:11111111-1111-4111-8111-111111111111'])test(`forced host termination ${phase} scoped store publication preserves complete values for ${scope}`,async t=>{
 const {fork}=require('node:child_process'),rows=[{target:'platform',label:'平台',generation:'run'},{target:'character:test.role',label:'角色',generation:'run'},{target:'profile:11111111-1111-4111-8111-111111111111',label:'档案',generation:'run'}],f=fixture(t,{scopeCatalogue:()=>rows});
 const code=`import {commands,storage} from '@pet/sdk';export function start(){commands.register('test.plugin.scoped',async a=>{if(a.op==='list')return storage.scopes();if(a.op==='set')return storage.scopedSet(a.handle,'key',a.value);return storage.scopedGet(a.handle,'key');});}`;
 const r=await install(f,{sdk:'^0.10.0',contributions:[{kind:'command',id:'test.plugin.scoped',title:'范围'}],code});await f.host.grant(r.contentHash,{...baseGrant,storageTargets:rows.map(x=>x.target)});await f.host.activate(r.contentHash,f.registry.state.generation);
 const command=a=>f.host.command(r.contentHash,'test.plugin.scoped',a),handles=await command({op:'list'});for(const h of handles)await command({op:'set',handle:h.handle,value:'before'});const file=f.host.dataFile(f.registry.state.pluginData['function-plugin:test.plugin']);await f.host.close();
 const child=fork(path.resolve(__dirname,'../fixtures/scoped-storage-crash.cts'),[f.data,r.contentHash,scope,phase],{silent:true});let stderr='',stdout='';child.stderr.on('data',x=>stderr+=x);t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('publication timeout '+stderr)),15000);child.stdout.on('data',x=>{stdout+=x;if(stdout.includes('REACHED\n')){clearTimeout(timer);resolve();}});child.once('exit',(code,signal)=>{clearTimeout(timer);reject(Error('early exit '+code+' '+signal+' '+stderr));});});
 const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;
 const registry=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry,{scopeCatalogue:()=>rows});try{
  await host.restore();const call=a=>host.command(r.contentHash,'test.plugin.scoped',a),fresh=await call({op:'list'});
  for(let i=0;i<rows.length;i++)assert.equal(await call({op:'get',handle:fresh[i].handle}),rows[i].target===scope&&phase==='after'?'after':'before');
  const tmp=fs.readdirSync(path.dirname(file)).filter(name=>name.startsWith('store.json.tmp-'));assert.equal(tmp.length,phase==='before'?1:0);
  const selected=fresh[rows.findIndex(x=>x.target===scope)].handle;await call({op:'set',handle:selected,value:'retry'});assert.equal(await call({op:'get',handle:selected}),'retry');
 }finally{await host.close();}
 const reopened=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}),again=new PackagePluginHost(reopened,{scopeCatalogue:()=>rows});try{await again.restore();const call=a=>again.command(r.contentHash,'test.plugin.scoped',a),fresh=await call({op:'list'});assert.equal(await call({op:'get',handle:fresh[rows.findIndex(x=>x.target===scope)].handle}),'retry');}finally{await again.close();}
});
test('scoped storage requires distinct grants and invalidates handles when an instance changes',async t=>{
 let rows=[{target:'platform',label:'平台',generation:'p'},{target:'character:test.role',label:'角色',generation:'one'}];
 const f=fixture(t,{scopeCatalogue:()=>rows}),r=await install(f,{sdk:'^0.10.0',contributions:[{kind:'command',id:'test.plugin.scoped',title:'范围'}],code:`import {commands,storage} from '@pet/sdk';let saved;export function start(){commands.register('test.plugin.scoped',async a=>{if(a.op==='list')return storage.scopes();if(a.op==='save'){saved=a.handle;return storage.scopedSet(a.handle,'key',a.value)}if(a.op==='get')return storage.scopedGet(a.handle,'key');if(a.op==='old')return storage.scopedGet(saved,'key');});}`});
 await f.host.grant(r.contentHash,{...baseGrant,targets:['character:test.role'],storageTargets:['platform','character:test.role']});await f.host.activate(r.contentHash,f.registry.state.generation);
 const command=args=>f.host.command(r.contentHash,'test.plugin.scoped',args),scopes=await command({op:'list'});assert.equal(scopes.length,2);
 await command({op:'save',handle:scopes[0].handle,value:'platform'});await command({op:'save',handle:scopes[1].handle,value:'role'});assert.equal(await command({op:'get',handle:scopes[0].handle}),'platform');
 rows=[rows[0],{...rows[1],generation:'two'}];await assert.rejects(command({op:'old'}),/pkg-plugin-runtime/);rows=[rows[0],{...rows[1],generation:'one'}];await assert.rejects(command({op:'old'}),/pkg-plugin-runtime/);assert.equal(await command({op:'get',handle:scopes[0].handle}),'platform');
 await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);assert.deepEqual(await command({op:'list'}),[]);
 await f.host.grant(r.contentHash,{...baseGrant,storageTargets:['platform','character:test.role']});await f.host.activate(r.contentHash,f.registry.state.generation);
 const next=await command({op:'list'});assert.equal(await command({op:'get',handle:next[0].handle}),'platform');assert.equal(await command({op:'get',handle:next[1].handle}),'role');
});
test('world scope is ephemeral and failed persistent writes do not change scoped values',async t=>{
 const world='world:22222222-2222-4222-8222-222222222222',rows=[{target:'platform',label:'平台',generation:'p'},{target:world,label:'世界',generation:'w'}];
 const f=fixture(t,{scopeCatalogue:()=>rows}),r=await install(f,{sdk:'^0.10.0',contributions:[{kind:'command',id:'test.plugin.scoped',title:'范围'}],code:`import {commands,storage,capabilities} from '@pet/sdk';export function start(){commands.register('test.plugin.scoped',async a=>{if(a.op==='feature')return capabilities.supports('storage.scoped');if(a.op==='list')return storage.scopes();if(a.op==='set')return storage.scopedSet(a.handle,'key',a.value);return storage.scopedGet(a.handle,'key');});}`});
 await f.host.grant(r.contentHash,{...baseGrant,storageTargets:['platform',world]});await f.host.activate(r.contentHash,f.registry.state.generation);
 const command=a=>f.host.command(r.contentHash,'test.plugin.scoped',a);assert.equal(await command({op:'feature'}),true);const scopes=await command({op:'list'});
 await command({op:'set',handle:scopes[0].handle,value:'old'});await command({op:'set',handle:scopes[1].handle,value:'temporary'});
 const persist=f.host.persist.bind(f.host);f.host.persist=()=>{throw Error('synthetic disk failure');};try{await assert.rejects(command({op:'set',handle:scopes[0].handle,value:'new'}),/pkg-plugin-runtime/);}finally{f.host.persist=persist;}
 assert.equal(await command({op:'get',handle:scopes[0].handle}),'old');await f.host.deactivate(r.contentHash,f.registry.state.generation);await f.host.activate(r.contentHash,f.registry.state.generation);
 const next=await command({op:'list'});assert.equal(await command({op:'get',handle:next[0].handle}),'old');assert.equal(await command({op:'get',handle:next[1].handle}),null);
});
test('failed scoped removals preserve role and profile data across restart and can be retried',async t=>{
 const profile='profile:11111111-1111-4111-8111-111111111111',rows=[{target:'character:test.role',label:'角色',generation:'instance'},{target:profile,label:'档案',generation:'instance'}];
 const f=fixture(t,{scopeCatalogue:()=>rows}),r=await install(f,{sdk:'^0.10.0',contributions:[{kind:'command',id:'test.plugin.scoped',title:'范围'}],code:`import {commands,storage} from '@pet/sdk';export function start(){commands.register('test.plugin.scoped',async a=>{if(a.op==='list')return storage.scopes();if(a.op==='set')return storage.scopedSet(a.handle,'key',a.value);if(a.op==='remove')return storage.scopedRemove(a.handle,'key');return storage.scopedGet(a.handle,'key');});}`});
 await f.host.grant(r.contentHash,{...baseGrant,storageTargets:rows.map(row=>row.target)});await f.host.activate(r.contentHash,f.registry.state.generation);
 const command=args=>f.host.command(r.contentHash,'test.plugin.scoped',args);let scopes=await command({op:'list'});
 for(const [i,s] of scopes.entries())await command({op:'set',handle:s.handle,value:'old-'+i});
 const context=f.host.live.get('function-plugin:test.plugin'),file=f.host.dataFile(context.reference),io=require('../../dist/runtime/platform/package-files.cjs').fs;
 for(const [i,s] of scopes.entries()){
  const before=fs.readFileSync(file),rename=io.renameSync;let injected=false;
  io.renameSync=function(from,to){if(to===file){injected=true;throw Object.assign(Error('synthetic rename failure'),{code:'EIO'});}return rename.apply(this,arguments);};
  try{await assert.rejects(command({op:'remove',handle:s.handle}),/pkg-plugin-runtime/);}finally{io.renameSync=rename;}
  assert.equal(injected,true);assert.deepEqual(fs.readFileSync(file),before);assert.equal(await command({op:'get',handle:s.handle}),'old-'+i);
  assert.equal(fs.readdirSync(path.dirname(file)).filter(name=>name.startsWith('store.json.tmp-')).length,0);
 }
 await f.host.deactivate(r.contentHash,f.registry.state.generation);await f.host.activate(r.contentHash,f.registry.state.generation);scopes=await command({op:'list'});
 for(const [i,s] of scopes.entries())assert.equal(await command({op:'get',handle:s.handle}),'old-'+i);
 for(const s of scopes)await command({op:'remove',handle:s.handle});
 await f.host.deactivate(r.contentHash,f.registry.state.generation);await f.host.activate(r.contentHash,f.registry.state.generation);scopes=await command({op:'list'});
 for(const s of scopes)assert.equal(await command({op:'get',handle:s.handle}),null);
});
test('shared quota rejects scoped writes without losing persistent or world data',async t=>{
 const world='world:22222222-2222-4222-8222-222222222222',rows=[{target:'platform',label:'平台',generation:'p'},{target:world,label:'世界',generation:'w'}];
 const f=fixture(t,{scopeCatalogue:()=>rows}),r=await install(f,{sdk:'^0.10.0',contributions:[{kind:'command',id:'test.plugin.scoped',title:'范围'}],code:`import {commands,storage} from '@pet/sdk';export function start(){commands.register('test.plugin.scoped',async a=>{if(a.op==='list')return storage.scopes();if(a.op==='legacySet')return storage.set(a.key,a.value);if(a.op==='legacyGet')return storage.get(a.key);if(a.op==='set')return storage.scopedSet(a.handle,a.key,a.value);if(a.op==='remove')return storage.scopedRemove(a.handle,a.key);return storage.scopedGet(a.handle,a.key);});}`});
 await f.host.grant(r.contentHash,{...baseGrant,storageTargets:['platform',world]});await f.host.activate(r.contentHash,f.registry.state.generation);
 const command=a=>f.host.command(r.contentHash,'test.plugin.scoped',a),scopes=await command({op:'list'}),platform=scopes[0].handle,temporary=scopes[1].handle,value='x'.repeat(7800);
 await command({op:'legacySet',key:'legacy',value:'preserved'});
 for(let i=0;i<8;i++){await command({op:'set',handle:platform,key:'p'+i,value});await command({op:'set',handle:temporary,key:'w'+i,value});}
 for(const handle of [platform,temporary])await assert.rejects(command({op:'set',handle,key:'overflow',value}),/pkg-plugin-runtime/);
 assert.equal(await command({op:'get',handle:platform,key:'overflow'}),null);assert.equal(await command({op:'get',handle:temporary,key:'overflow'}),null);
 assert.equal(await command({op:'get',handle:platform,key:'p0'}),value);assert.equal(await command({op:'get',handle:temporary,key:'w0'}),value);assert.equal(await command({op:'legacyGet',key:'legacy'}),'preserved');
 await command({op:'remove',handle:platform,key:'p0'});await command({op:'set',handle:temporary,key:'retry',value});assert.equal(await command({op:'get',handle:temporary,key:'retry'}),value);
 await f.host.deactivate(r.contentHash,f.registry.state.generation);await f.host.activate(r.contentHash,f.registry.state.generation);
 const next=await command({op:'list'});assert.equal(await command({op:'get',handle:next[0].handle,key:'p0'}),null);assert.equal(await command({op:'get',handle:next[0].handle,key:'p1'}),value);assert.equal(await command({op:'get',handle:next[1].handle,key:'retry'}),null);assert.equal(await command({op:'legacyGet',key:'legacy'}),'preserved');
});
test('scoped data survives upgrade and failed trial writes do not overwrite committed values',async t=>{
 const rows=[{target:'platform',label:'平台',generation:'run'}],f=fixture(t,{scopeCatalogue:()=>rows});
 const contributions=[{kind:'command',id:'test.plugin.scoped',title:'范围'}];
 const code=`import {commands,storage} from '@pet/sdk';export async function start(){commands.register('test.plugin.scoped',async a=>{const h=(await storage.scopes())[0].handle;if(a.op==='set')return storage.scopedSet(h,'key',a.value);return storage.scopedGet(h,'key');});}`;
 const r1=await install(f,{version:'1.0.0',sdk:'^0.10.0',contributions,code});
 const grant={...baseGrant,storageTargets:['platform']};await f.host.grant(r1.contentHash,grant);await f.host.activate(r1.contentHash,f.registry.state.generation);
 const command=(r,args)=>f.host.command(r.contentHash,'test.plugin.scoped',args);await command(r1,{op:'set',value:'original'});
 const r2=await install(f,{version:'1.1.0',sdk:'^0.10.0',contributions,code});await f.host.grant(r2.contentHash,grant);await f.host.activate(r2.contentHash,f.registry.state.generation);
 assert.equal(await command(r2,{op:'get'}),'original');await command(r2,{op:'set',value:'upgraded'});
 const failed=`import {storage} from '@pet/sdk';export async function start(){const h=(await storage.scopes())[0].handle;await storage.scopedSet(h,'key','trial-only');throw Error('failed trial');}`;
 const r3=await install(f,{version:'1.2.0',sdk:'^0.10.0',contributions,code:failed});await f.host.grant(r3.contentHash,grant);await assert.rejects(f.host.activate(r3.contentHash,f.registry.state.generation));
 assert.equal(await command(r2,{op:'get'}),'upgraded');await f.host.activate(r1.contentHash,f.registry.state.generation);assert.equal(await command(r1,{op:'get'}),'upgraded');
});
test('failed upgrade candidate writes preserve committed scoped data and remove incomplete candidate files',async t=>{
 const profile='profile:11111111-1111-4111-8111-111111111111',rows=[{target:'character:test.role',label:'角色',generation:'instance'},{target:profile,label:'档案',generation:'instance'}],f=fixture(t,{scopeCatalogue:()=>rows});
 const contributions=[{kind:'command',id:'test.plugin.scoped',title:'范围'}],code=`import {commands,storage} from '@pet/sdk';export function start(){commands.register('test.plugin.scoped',async a=>{if(a.op==='list')return storage.scopes();if(a.op==='set')return storage.scopedSet(a.handle,'key',a.value);return storage.scopedGet(a.handle,'key');});}`;
 const first=await install(f,{version:'1.0.0',sdk:'^0.10.0',contributions,code}),grant={...baseGrant,storageTargets:rows.map(row=>row.target)};await f.host.grant(first.contentHash,grant);await f.host.activate(first.contentHash,f.registry.state.generation);
 const command=(r,args)=>f.host.command(r.contentHash,'test.plugin.scoped',args);let handles=await command(first,{op:'list'});for(const [i,h]of handles.entries())await command(first,{op:'set',handle:h.handle,value:'original-'+i});
 const key='function-plugin:test.plugin',reference=f.registry.state.pluginData[key],original=fs.readFileSync(f.host.dataFile(reference)),second=await install(f,{version:'1.1.0',sdk:'^0.10.0',contributions,code});await f.host.grant(second.contentHash,grant);
 const io=require('../../dist/runtime/platform/package-files.cjs').fs;
 for(const stage of ['write','sync']){const open=io.openSync,write=io.writeFileSync,sync=io.fsyncSync;let fd,candidate;try{
  io.openSync=function(file,flags,...args){const result=open.call(this,file,flags,...args);if(flags==='wx'&&String(file).includes('plugin-data')&&path.basename(file)==='store.json'){fd=result;candidate=file;}return result;};
  io.writeFileSync=function(target,...args){if(stage==='write'&&target===fd){io.writeSync(fd,Buffer.from('partial'));throw Error('synthetic candidate write');}return write.call(this,target,...args);};
  io.fsyncSync=function(target){if(stage==='sync'&&target===fd)throw Error('synthetic candidate sync');return sync.call(this,target);};
  await assert.rejects(f.host.activate(second.contentHash,f.registry.state.generation),/synthetic candidate/);
 }finally{io.openSync=open;io.writeFileSync=write;io.fsyncSync=sync;}
 assert.ok(candidate);assert.equal(fs.existsSync(candidate),false);assert.equal(f.registry.state.active[key],first.contentHash);assert.equal(f.registry.state.pluginData[key],reference);assert.deepEqual(fs.readFileSync(f.host.dataFile(reference)),original);handles=await command(first,{op:'list'});for(const [i,h]of handles.entries())assert.equal(await command(first,{op:'get',handle:h.handle}),'original-'+i);
 }
 await f.host.activate(second.contentHash,f.registry.state.generation);handles=await command(second,{op:'list'});for(const [i,h]of handles.entries())assert.equal(await command(second,{op:'get',handle:h.handle}),'original-'+i);
});
test('revocation is persisted before waiting for a running plugin to close',async t=>{
 for(const action of ['grant','publisher']){
  const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);
  let release,started;const waiting=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve),close=f.host.closeContext.bind(f.host);
  f.host.closeContext=async(...args)=>{started();await gate;return close(...args);};
  const revoking=action==='grant'?f.host.revoke(r.contentHash):f.host.revokePublisher('test.key');
  await waiting;
  try{const registry=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry);try{
   assert.throws(()=>host.authority(registry.state.records.find(row=>row.contentHash===r.contentHash)),action==='grant'?/pkg-permission-required/:/pkg-untrusted-publisher/);
   await host.restore();assert.equal(host.live.size,0);
  }finally{await host.close();}}finally{release();await revoking;}
 }
});
test('publisher revocation write failure closes the plugin and remains denied in memory',async t=>{
 const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);
 const save=f.host.saveTrust.bind(f.host);f.host.saveTrust=()=>{throw Error('synthetic trust failure');};
 await assert.rejects(f.host.revokePublisher('test.key'),/synthetic trust failure/);assert.equal(f.host.live.size,0);assert.throws(()=>f.host.authority(r),/pkg-untrusted-publisher/);
 f.host.saveTrust=save;await f.host.revokePublisher('test.key');const registry=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry);
 try{assert.throws(()=>host.authority(registry.state.records.find(row=>row.contentHash===r.contentHash)),/pkg-untrusted-publisher/);}finally{await host.close();}
});
test('failed revocation stays denied until a new grant is durably saved',async t=>{
 const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);
 const save=f.host.saveGrants.bind(f.host);f.host.saveGrants=()=>{throw Error('synthetic disk failure');};
 await assert.rejects(f.host.revoke(r.contentHash),/synthetic disk failure/);assert.throws(()=>f.host.authority(r),/pkg-permission-denied/);
 await assert.rejects(f.host.grant(r.contentHash,baseGrant),/synthetic disk failure/);assert.throws(()=>f.host.authority(r),/pkg-permission-denied/);
 f.host.saveGrants=save;await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);assert.equal(await f.host.command(r.contentHash,'test.plugin.read'),2);
 await f.host.close();const host=new PackagePluginHost(f.registry);try{await host.restore();assert.equal(await host.command(r.contentHash,'test.plugin.read'),3);}finally{await host.close();}
});
test('authorization cannot be used while a grant change waits for the previous instance to close',async t=>{
 const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);
 let release,started;const waiting=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve),close=f.host.closeContext.bind(f.host);
 f.host.closeContext=async(...args)=>{started();await gate;return close(...args);};const changing=f.host.grant(r.contentHash,baseGrant);await waiting;
 await assert.rejects(f.host.activate(r.contentHash,f.registry.state.generation),/pkg-permission-denied/);await assert.rejects(f.host.revoke(r.contentHash),/pkg-permission-changing/);
 release();await changing;await f.host.activate(r.contentHash,f.registry.state.generation);assert.equal(await f.host.command(r.contentHash,'test.plugin.read'),2);
});
test('reduced target grants are persisted before waiting for the old instance to close',async t=>{
 const f=fixture(t,{readState:async target=>({target})}),r=await install(f),permissions=[...baseGrant.permissions,'state.read'];
 await f.host.grant(r.contentHash,{permissions,targets:['role-a','role-b']});await f.host.activate(r.contentHash,f.registry.state.generation);
 let release,started;const waiting=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve),close=f.host.closeContext.bind(f.host);
 f.host.closeContext=async(...args)=>{started();await gate;return close(...args);};const changing=f.host.grant(r.contentHash,{permissions,targets:['role-a']});await waiting;
 try{const registry=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry,{readState:async target=>({target})});try{
  await host.restore();assert.deepEqual(await host.command(r.contentHash,'test.plugin.state',{target:'role-a'}),{target:'role-a'});await assert.rejects(host.command(r.contentHash,'test.plugin.state',{target:'role-b'}),/pkg-plugin-runtime/);
 }finally{await host.close();}}finally{release();await changing;}
});
test('failed grant change retains the saved grant and closes its old instance',async t=>{
 const f=fixture(t),r=await install(f),old={permissions:[...baseGrant.permissions,'state.read'],targets:['role-a','role-b']};await f.host.grant(r.contentHash,old);await f.host.activate(r.contentHash,f.registry.state.generation);
 const save=f.host.saveGrants.bind(f.host);f.host.saveGrants=()=>{throw Error('synthetic grant failure');};await assert.rejects(f.host.grant(r.contentHash,{permissions:old.permissions,targets:['role-a']}),/synthetic grant failure/);
 assert.equal(f.host.live.size,0);assert.deepEqual(f.host.grants.get(r.contentHash).targets,old.targets);f.host.saveGrants=save;
 const registry=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry);try{assert.deepEqual(host.grants.get(r.contentHash).targets,old.targets);}finally{await host.close();}
});
test('authorization changes during startup prevent a trial instance from being committed or published',async t=>{
 for(const action of ['revoke','grant','publisher']){
  const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);let release,started;const waiting=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve),spawn=f.host.spawn.bind(f.host);let candidate;
  f.host.spawn=async(...args)=>{candidate=await spawn(...args);started();await gate;return candidate;};
  const activating=f.host.activate(r.contentHash,f.registry.state.generation).then(()=>null,e=>e);await waiting;
  if(action==='revoke')await f.host.revoke(r.contentHash);else if(action==='grant')await f.host.grant(r.contentHash,baseGrant);else await f.host.revokePublisher('test.key');
  release();assert.ok(await activating);assert.equal(candidate.process.closed,true);assert.equal(f.host.live.size,0);assert.equal(f.registry.state.active['function-plugin:test.plugin'],undefined);
 }
});
test('revocation during a committed activation closes the candidate without publishing it',async t=>{
 const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);let release,started;const waiting=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve);
 f.registry.hooks.phase=async phase=>{if(phase==='committed'){started();await gate;}};
 const activating=f.host.activate(r.contentHash,f.registry.state.generation).then(()=>null,e=>e);await waiting;await f.host.revoke(r.contentHash);release();const error=await activating;
 assert.equal(error.code,'pkg-plugin-committed-recovery-required');assert.equal(f.host.live.size,0);assert.equal(f.registry.state.active['function-plugin:test.plugin'],r.contentHash);assert.ok(f.host.view().errors.some(e=>e.reason==='pkg-permission-changed'));
});
test('revocation during restore cannot publish the starting instance',async t=>{
 const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);await f.host.close();
 const host=new PackagePluginHost(f.registry);let release,started,candidate;const waiting=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve),spawn=host.spawn.bind(host);
 host.spawn=async(...args)=>{candidate=await spawn(...args);started();await gate;return candidate;};try{const restoring=host.restore();await waiting;await host.revoke(r.contentHash);release();await restoring;assert.equal(candidate.process.closed,true);assert.equal(host.live.size,0);}finally{await host.close();}
});
test('plugin exception text is not exposed through host error details',async t=>{
 const f=fixture(t),permissions=[{id:'ui.contribute',purpose:'测试',required:true}],marker='private-plugin-value-6729';
 const r=await install(f,{permissions,contributions:[{kind:'command',id:'test.plugin.fail',title:'失败'}],code:`import {commands} from '@pet/sdk';export function start(){commands.register('test.plugin.fail',()=>{throw Error(${JSON.stringify(marker)});});}`});
 await f.host.grant(r.contentHash,{permissions:['ui.contribute'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 await assert.rejects(f.host.command(r.contentHash,'test.plugin.fail'),error=>{assert.equal(error.code,'pkg-plugin-runtime');assert.equal(error.details,undefined);assert.ok(!JSON.stringify(error).includes(marker));return true;});
});
test('declarative settings validate values, detect stale edits, persist and revoke access',async t=>{
 const f=fixture(t),permissions=['ui.contribute','storage.read','storage.write'].map(id=>({id,purpose:'测试',required:true}));
 const fields=[{key:'enabled',title:'启用',type:'boolean',default:true},{key:'name',title:'名称',type:'string',default:'初始'},{key:'count',title:'数量',type:'integer',default:3}];
 const contributions=[{kind:'command',id:'test.plugin.write',title:'写入'},{kind:'settings',id:'test.plugin.settings',title:'设置',fields}];
 const r=await install(f,{sdk:'^0.3.0',permissions,contributions,code:`import {commands,settings} from '@pet/sdk';export function start(){commands.register('test.plugin.write',()=>settings.set({enabled:false,name:'插件更新',count:4,extra:'retained'}));}`});
 await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 let draft=f.host.settingsRead(r.contentHash,'test.plugin.settings');assert.deepEqual(draft.values,{enabled:true,name:'初始',count:3});
 assert.throws(()=>f.host.settingsSave(r.contentHash,draft.id,draft.revision,{...draft.values,count:1.5}),/pkg-plugin-settings/);
 assert.throws(()=>f.host.settingsSave(r.contentHash,draft.id,draft.revision,{...draft.values,unknown:true}),/pkg-plugin-settings/);
 await f.host.command(r.contentHash,'test.plugin.write');assert.throws(()=>f.host.settingsSave(r.contentHash,draft.id,draft.revision,draft.values),/pkg-plugin-settings-conflict/);
 draft=f.host.settingsRead(r.contentHash,draft.id);const previous=draft.revision;
 const saved=f.host.settingsSave(r.contentHash,draft.id,draft.revision,{enabled:true,name:'用户',count:9});assert.notEqual(saved.revision,previous);assert.equal(f.host.live.get('function-plugin:test.plugin').data.settings.extra,'retained');
 await f.host.deactivate(r.contentHash,f.registry.state.generation);assert.throws(()=>f.host.settingsRead(r.contentHash,draft.id),/pkg-permission-denied/);
 await f.host.activate(r.contentHash,f.registry.state.generation);const reopened=f.host.settingsRead(r.contentHash,draft.id);assert.deepEqual(reopened.values,{enabled:true,name:'用户',count:9});assert.throws(()=>f.host.settingsSave(r.contentHash,draft.id,saved.revision,saved.values),/pkg-plugin-settings-conflict/);
 await f.host.revoke(r.contentHash);assert.throws(()=>f.host.settingsRead(r.contentHash,draft.id),/pkg-permission-required|pkg-permission-denied/);
});
test('public settings example builds outside the project and runs with the public SDK',async t=>{
 const f=fixture(t),folder=path.join(f.root,'independent-settings');fs.mkdirSync(folder);fs.copyFileSync('docs/package-examples/settings/payload/main.js',path.join(folder,'main.js'));
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/settings/manifest.json','utf8'));manifest.publisherId='test.author';
 const archive=path.join(f.root,'settings.petpkg');await Author.pack({source:folder,manifest,output:archive,signing:{keyId:'test.key',privateKey:f.pair.privateKey.export({format:'pem',type:'pkcs8'})}});
 await f.registry.install((await f.registry.preview([archive])).token);const r=f.registry.state.records.find(x=>x.manifest.packageId==='example.settings');assert.ok(r);
 await f.host.grant(r.contentHash,{permissions:manifest.permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 const draft=f.host.settingsRead(r.contentHash,'example.settings.editor');f.host.settingsSave(r.contentHash,draft.id,draft.revision,{enabled:false,label:'示例',count:12});
 assert.deepEqual(await f.host.command(r.contentHash,'example.settings.read'),{enabled:false,label:'示例',count:12});
});
test('declared menu resolves only its bound command and is revoked with its instance',async t=>{
 const f=fixture(t),permissions=[{id:'ui.contribute',purpose:'菜单',required:true}],contributions=[{kind:'command',id:'test.plugin.read',title:'读取'},{kind:'menu',id:'test.plugin.menu',title:'打开读取',command:'test.plugin.read'}];
 const r=await install(f,{permissions,contributions,code:`import {commands} from '@pet/sdk';export function start(){commands.register('test.plugin.read',args=>({value:args.value}));}`});
 await f.host.grant(r.contentHash,{permissions:['ui.contribute'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 assert.equal(f.host.view().runtime[0].menus[0].id,'test.plugin.menu');assert.deepEqual(await f.host.command(r.contentHash,'test.plugin.menu',{value:7}),{value:7});
 await assert.rejects(f.host.command(r.contentHash,'test.plugin.unknown'),/pkg-command-unavailable/);
 await f.host.deactivate(r.contentHash,f.registry.state.generation);assert.equal(f.host.view().runtime.length,0);await assert.rejects(f.host.command(r.contentHash,'test.plugin.menu'),/pkg-permission-denied/);
 await f.host.activate(r.contentHash,f.registry.state.generation);await f.host.revoke(r.contentHash);await assert.rejects(f.host.command(r.contentHash,'test.plugin.menu'),/pkg-permission-required|pkg-permission-denied/);
});
test('plugin dependency locks accept immutable external roles and are rechecked on restart',async t=>{
 const f=fixture(t),external={external:true,builtin:true,contentHash:'a'.repeat(64),manifest:{packageType:'character',packageId:'test.builtin',publisherId:'local.content',version:'1.0.0',host:'*',dependencies:[]}};let candidates=[external];f.registry.available=async()=>candidates;
 const record=await install(f,{dependencies:[{packageType:'character',packageId:'test.builtin',range:'1.0.0',optional:false}]});await f.host.grant(record.contentHash,baseGrant);await f.host.activate(record.contentHash,f.registry.state.generation);assert.equal(await f.host.command(record.contentHash,'test.plugin.read'),1);await f.host.close();
 candidates=[{...external,contentHash:'b'.repeat(64)}];const restored=new PackagePluginHost(f.registry);try{await restored.restore();assert.equal(restored.view().runtime.length,0);assert.ok(restored.view().errors.some(e=>e.reason==='pkg-dependency-missing'));candidates=[external];await restored.restore();assert.equal(await restored.command(record.contentHash,'test.plugin.read'),2);}finally{await restored.close();}
});
test('malformed persisted grants fail closed and cannot add undeclared permissions',async t=>{
 const f=fixture(t),r=await install(f,{permissions:[{id:'ui.contribute',purpose:'提供命令',required:true}]});await f.host.grant(r.contentHash,{permissions:['ui.contribute'],targets:[]});f.host.grants.get(r.contentHash).permissions.push('state.read');assert.throws(()=>f.host.authority(r),/pkg-grants-damaged/);await f.host.close();
 fs.writeFileSync(path.join(f.registry.root,'grants.json'),JSON.stringify({format:'pet-package-manager-grant',version:1,entries:[{contentHash:r.contentHash,permissions:['ui.contribute','ui.contribute'],targets:[]}]}));assert.throws(()=>new PackagePluginHost(f.registry),/pkg-grants-damaged/);
});
test('signed plugin needs explicit permission, persists isolated data and revocation stops commands',async t=>{
 const f=fixture(t),r=await install(f);await assert.rejects(f.host.activate(r.contentHash,f.registry.state.generation),/pkg-permission-required/);
 await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);assert.equal(await f.host.command(r.contentHash,'test.plugin.read'),1);
 await assert.rejects(f.host.command(r.contentHash,'test.other.read'),/pkg-command-unavailable/);await f.host.revoke(r.contentHash);await assert.rejects(f.host.command(r.contentHash,'test.plugin.read'),/pkg-permission-required/);
 assert.equal(f.host.view().runtime.length,0);
});
test('upgrade failure preserves old data and running version; compatible rollback retains later data',async t=>{
 const f=fixture(t),one=await install(f);await f.host.grant(one.contentHash,baseGrant);await f.host.activate(one.contentHash,f.registry.state.generation);
 const bad=await install(f,{version:'1.1.0',code:source.replace('count+1','count+99').replace('commands.register("test.plugin.read"','throw Error("trial-failed");commands.register("test.plugin.read"')});await f.host.grant(bad.contentHash,baseGrant);
 await assert.rejects(f.host.activate(bad.contentHash,f.registry.state.generation),/pkg-plugin-runtime/);assert.equal(f.registry.state.active['function-plugin:test.plugin'],one.contentHash);assert.equal(await f.host.command(one.contentHash,'test.plugin.read'),2);
 const two=await install(f,{version:'2.0.0'});await f.host.grant(two.contentHash,baseGrant);await f.host.activate(two.contentHash,f.registry.state.generation);assert.equal(await f.host.command(two.contentHash,'test.plugin.read'),3);
 await f.host.activate(one.contentHash,f.registry.state.generation);assert.equal(await f.host.command(one.contentHash,'test.plugin.read'),4);
});
test('incompatible data rollback is blocked and current version is restored',async t=>{
 const f=fixture(t),one=await install(f),two=await install(f,{version:'2.0.0',dataVersion:2});await f.host.grant(one.contentHash,baseGrant);await f.host.grant(two.contentHash,baseGrant);await f.host.activate(two.contentHash,f.registry.state.generation);
 await assert.rejects(f.host.activate(one.contentHash,f.registry.state.generation),/pkg-data-incompatible/);assert.equal(f.registry.state.active['function-plugin:test.plugin'],two.contentHash);assert.equal(await f.host.command(two.contentHash,'test.plugin.read'),2);
});
test('state access is scoped and network origin is checked before proxy execution',async t=>{
 let reads=0,requests=0;const f=fixture(t,{readState:async()=>{reads++;return {owner:'approved'};},fetchImpl:async()=>{requests++;return new Response('ok',{status:200,headers:{'content-type':'text/plain'}});}}),r=await install(f);
 await f.host.grant(r.contentHash,{permissions:[...baseGrant.permissions,'state.read','network.request'],targets:['approved-role']});await f.host.activate(r.contentHash,f.registry.state.generation);
 assert.deepEqual(await f.host.command(r.contentHash,'test.plugin.state',{target:'approved-role'}),{owner:'approved'});await assert.rejects(f.host.command(r.contentHash,'test.plugin.state',{target:'other-role'}),/pkg-plugin-runtime/);assert.equal(reads,1);
 await assert.rejects(f.host.command(r.contentHash,'test.plugin.network',{url:'https://other.invalid'}),/pkg-plugin-runtime/);assert.equal(requests,0);
 const response=await f.host.command(r.contentHash,'test.plugin.network',{url:'https://example.invalid/test'});assert.equal(response.body,'ok');assert.equal(requests,1);
});
test('signed plugin cannot use an explicitly declared loopback HTTPS origin',async t=>{
 const f=fixture(t),permissions=[{id:'ui.contribute',purpose:'命令',required:true},{id:'network.request',purpose:'测试',required:true,origins:['https://127.0.0.1']}];
 const r=await install(f,{permissions,contributions:[{kind:'command',id:'test.plugin.network',title:'网络'}],code:`import {commands,network} from '@pet/sdk';export function start(){commands.register('test.plugin.network',()=>network.request('https://127.0.0.1/'));}`});
 await f.host.grant(r.contentHash,{permissions:['ui.contribute','network.request'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 await assert.rejects(f.host.rpc(f.host.live.get('function-plugin:test.plugin'),'network.request',{url:'https://127.0.0.1/'}),/pkg-network-address/);
 await assert.rejects(f.host.command(r.contentHash,'test.plugin.network'),/pkg-plugin-runtime/);
});
test('persisted trust grants and data restore through a fresh registry and host',async t=>{
 const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);await f.host.close();
 const registry=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry);try{await host.restore();assert.equal(await host.command(r.contentHash,'test.plugin.read'),2);await host.revokePublisher('test.key');await assert.rejects(host.command(r.contentHash,'test.plugin.read'),/pkg-untrusted-publisher/);}finally{await host.close();}
});
test('forced close revokes authority and cancels in-flight requests before a slow close completes',async t=>{
 let resolveRead,markRead,resolveStop,signal,markFetch;
 const readStarted=new Promise(r=>{markRead=r;}),fetchStarted=new Promise(r=>{markFetch=r;});
 const f=fixture(t,{readState:()=>{markRead();return new Promise(r=>{resolveRead=r;});},fetchImpl:async(_url,options)=>{signal=options.signal;markFetch();return new Promise((_,reject)=>{signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});});}}),r=await install(f);
 await f.host.grant(r.contentHash,{permissions:[...baseGrant.permissions,'state.read','network.request'],targets:['approved-role']});await f.host.activate(r.contentHash,f.registry.state.generation);
 const key='function-plugin:test.plugin',context=f.host.live.get(key),originalClose=context.process.close;
 const pendingRead=f.host.rpc(context,'state.read',{target:'approved-role'}),pendingFetch=f.host.rpc(context,'network.request',{url:'https://example.invalid/'});
 await Promise.all([readStarted,fetchStarted]);
 context.process.close=()=>new Promise(resolve=>{resolveStop=resolve;});
 try{
  const closing=f.host.closeContext(context);
  assert.equal(context.stopped,true);assert.equal(signal.aborted,true);
  await assert.rejects(f.host.rpc(context,'storage.set',{key:'late',value:'forbidden'}),/pkg-permission-denied/);
  resolveRead({private:'late'});await assert.rejects(pendingRead,/pkg-permission-denied/);await assert.rejects(pendingFetch,/aborted/);
  resolveStop();await closing;
 }finally{context.process.close=originalClose;f.host.live.delete(key);await context.process.close();}
});
test('real plugin stop hook retains SDK 0.1 storage flush behavior',async t=>{
 const f=fixture(t),r=await install(f,{code:source+'export async function stop(){try{await storage.set("count",999);}catch{}}'});
 await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);
 const context=f.host.live.get('function-plugin:test.plugin');assert.equal(await f.host.command(r.contentHash,'test.plugin.read'),1);
 await f.host.deactivate(r.contentHash,f.registry.state.generation);
 assert.equal(new Map(context.data.entries).get('count'),999);assert.equal(f.host.view().runtime.length,0);assert.equal(context.process.closed,true);
});

test('graceful stop blocks new commands while preserving existing storage access',async t=>{
 const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);
 const key='function-plugin:test.plugin',context=f.host.live.get(key),originalStop=context.process.stop;let release;
 context.process.stop=()=>{context.process.stopOperationId=77;context.process.pending.set(77,{});return new Promise(resolve=>{release=resolve;});};
 try{const closing=f.host.closeContext(context,{graceful:true});await assert.rejects(f.host.command(r.contentHash,'test.plugin.read'),/pkg-permission-denied|pkg-command-unavailable/);await assert.rejects(f.host.rpc(context,'storage.set',{key:'stale',value:true},{operationId:76}),/pkg-permission-denied/);await f.host.rpc(context,'storage.set',{key:'flushed',value:true},{operationId:77});release();await closing;assert.equal(context.stopped,true);}
 finally{context.process.pending.delete(77);context.process.stop=originalStop;f.host.live.delete(key);await context.process.close();}
});

test('graceful stop rejects late pre-stop state while allowing the bound stop operation',async t=>{
 let resolveRead,markRead,release;const started=new Promise(r=>{markRead=r;});
 const f=fixture(t,{readState:()=>{markRead();return new Promise(r=>{resolveRead=r;});}}),r=await install(f);
 await f.host.grant(r.contentHash,{permissions:[...baseGrant.permissions,'state.read'],targets:['approved-role']});await f.host.activate(r.contentHash,f.registry.state.generation);
 const key='function-plugin:test.plugin',context=f.host.live.get(key),originalStop=context.process.stop;
 context.process.pending.set(12,{});const old=f.host.rpc(context,'state.read',{target:'approved-role'},{operationId:12});await started;
 context.process.stop=()=>{context.process.stopOperationId=13;context.process.pending.set(13,{});return new Promise(resolve=>{release=resolve;});};
 try{const closing=f.host.closeContext(context,{graceful:true});resolveRead({late:true});await assert.rejects(old,/pkg-permission-denied/);await f.host.rpc(context,'storage.set',{key:'stop-flush',value:1},{operationId:13});release();await closing;}
 finally{context.process.pending.delete(12);context.process.pending.delete(13);context.process.stop=originalStop;f.host.live.delete(key);await context.process.close();}
});
test('command completion after graceful stop starts is rejected',async t=>{
 const f=fixture(t),r=await install(f);await f.host.grant(r.contentHash,baseGrant);await f.host.activate(r.contentHash,f.registry.state.generation);
 const key='function-plugin:test.plugin',context=f.host.live.get(key),oldCommand=context.process.command,oldStop=context.process.stop;let finishCommand,finishStop;
 context.process.command=()=>new Promise(resolve=>{finishCommand=resolve;});context.process.stop=()=>new Promise(resolve=>{finishStop=resolve;});
 try{const pending=f.host.command(r.contentHash,'test.plugin.read');const closing=f.host.closeContext(context,{graceful:true});finishCommand('late');await assert.rejects(pending,/pkg-permission-denied/);finishStop();await closing;}
 finally{context.process.command=oldCommand;context.process.stop=oldStop;f.host.live.delete(key);await context.process.close();}
});
test('signed SDK 0.2 task runs only after grant and commit, and stops on deactivation',async t=>{
 const timers=new Set(),setTimer=(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer=item=>timers.delete(item);
 const f=fixture(t,{setTimer,clearTimer}),code=`import {tasks,storage} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async()=>{await storage.set('ticks',(await storage.get('ticks')||0)+1)});}`;
 const perms=[{id:'storage.read',purpose:'读测试',required:true},{id:'storage.write',purpose:'写测试',required:true},{id:'task.run',purpose:'定期执行',required:true}],contributions=[{kind:'task',id:'test.plugin.tick',title:'测试任务',intervalMs:60000}];
 const r=await install(f,{sdk:'^0.2.0',code,permissions:perms,contributions});
 await f.host.grant(r.contentHash,{permissions:['storage.read','storage.write'],targets:[]});await assert.rejects(f.host.activate(r.contentHash,f.registry.state.generation),/pkg-permission-required/);assert.equal(timers.size,0);
 await f.host.grant(r.contentHash,{permissions:perms.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);assert.equal(timers.size,1);
 const context=f.host.live.get('function-plugin:test.plugin');assert.equal(new Map(context.data.entries).get('ticks'),undefined);
 const first=[...timers][0];assert.equal(first.ms,60000);timers.delete(first);first.fn();
 for(let i=0;i<200&&new Map(context.data.entries).get('ticks')!==1;i++)await new Promise(r=>setTimeout(r,10));assert.equal(new Map(context.data.entries).get('ticks'),1);
 for(let i=0;i<200&&!timers.size;i++)await new Promise(r=>setTimeout(r,10));assert.equal(timers.size,1);
 await f.host.deactivate(r.contentHash,f.registry.state.generation);assert.equal(timers.size,0);await assert.rejects(f.host.runTask(context,'test.plugin.tick'),/pkg-permission-denied/);
 await f.host.activate(r.contentHash,f.registry.state.generation);assert.equal(timers.size,1);await f.host.revoke(r.contentHash);assert.equal(timers.size,0);
 await f.host.grant(r.contentHash,{permissions:perms.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);await f.host.close();assert.equal(timers.size,0);
 const restored=new PackagePluginHost(f.registry,{setTimer,clearTimer});try{await restored.restore();assert.equal(timers.size,1);assert.equal(restored.view().runtime[0].tasks[0].scheduled,true);}finally{await restored.close();}assert.equal(timers.size,0);
});
test('persistent task restores its deadline and coalesces offline intervals',async t=>{
 let now=100000;const timers=new Set(),options={now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)};
 const f=fixture(t,options),permissions=['task.run','storage.read','storage.write'].map(id=>({id,purpose:'测试',required:true})),contributions=[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent'}];
 const r=await install(f,{sdk:'^0.7.0',permissions,contributions,code:`import {tasks,storage} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async()=>storage.set('ticks',(await storage.get('ticks')||0)+1));}`});
 await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);assert.equal(await f.host.rpc(f.host.live.get('function-plugin:test.plugin'),'capabilities.has',{permission:'task.run'}),true);assert.equal([...timers][0].ms,60000);await f.host.close();
 now=400000;const restored=new PackagePluginHost(f.registry,options);try{
  await restored.restore();const timer=[...timers][0];assert.equal(timer.ms,0);timers.delete(timer);timer.fn();
  for(let i=0;i<300&&(!timers.size||new Map(restored.live.get('function-plugin:test.plugin').data.entries).get('ticks')!==1);i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(new Map(restored.live.get('function-plugin:test.plugin').data.entries).get('ticks'),1);assert.equal([...timers][0].ms,60000);await restored.close();
  now=400001;const again=new PackagePluginHost(f.registry,options);try{await again.restore();assert.equal([...timers][0].ms,59999);assert.equal(new Map(again.live.get('function-plugin:test.plugin').data.entries).get('ticks'),1);}finally{await again.close();}
 }finally{await restored.close();}
});
test('persistent task does not run if claiming its deadline cannot be saved',async t=>{
 let now=100000;const timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)}),permissions=['task.run','storage.write'].map(id=>({id,purpose:'测试',required:true}));
 const r=await install(f,{sdk:'^0.7.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent'}],code:`import {tasks,storage} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>storage.set('ran',true));}`});
 await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);const context=f.host.live.get('function-plugin:test.plugin'),before=structuredClone(context.data.taskSchedules),persist=f.host.persist.bind(f.host);f.host.persist=()=>{throw Error('disk failure');};
 now=160000;const timer=[...timers][0];timers.delete(timer);timer.fn();await new Promise(resolve=>setTimeout(resolve,50));f.host.persist=persist;
 assert.deepEqual(context.data.taskSchedules,before);assert.equal(new Map(context.data.entries).has('ran'),false);assert.equal(timers.size,0);assert.ok(f.host.view().errors.some(e=>e.id==='function-plugin:test.plugin'&&e.reason==='pkg-task-schedule-failed'));
});
test('a task stops scheduling when publisher authority is revoked before its timer fires',async t=>{
 for(const persistent of [false,true]){
  let now=100000;const timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)}),permissions=[{id:'task.run',purpose:'测试',required:true}];
  const r=await install(f,{sdk:persistent?'^0.7.0':'^0.2.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,...(persistent?{schedule:'persistent'}:{})}],code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>{});}`});
  await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);const context=f.host.live.get('function-plugin:test.plugin'),before=structuredClone(context.data);now=160000;
  f.registry.options.revokedKeyIds.add(r.trust.keyId);const timer=[...timers][0];timers.delete(timer);timer.fn();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(timers.size,0);assert.deepEqual(context.data,before);assert.ok(f.host.view().errors.some(e=>e.reason==='pkg-untrusted-publisher'));await f.host.close();
 }
});
test('persistent task waits while busy and schedules a later interval after handler failure',async t=>{
 let now=100000;const timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)}),permissions=[{id:'task.run',purpose:'测试',required:true}];
 const r=await install(f,{sdk:'^0.7.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent'}],code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>{throw Error('handler failure')});}`});
 await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);const context=f.host.live.get('function-plugin:test.plugin');
 now=160000;context.taskBusy=true;let timer=[...timers][0];timers.delete(timer);timer.fn();await new Promise(resolve=>setTimeout(resolve,20));assert.equal([...timers][0].ms,1000);assert.equal(context.data.taskSchedules[0].nextDue,160000);
 context.taskBusy=false;now=161000;timer=[...timers][0];timers.delete(timer);timer.fn();assert.equal([...timers][0].ms,0);timer=[...timers][0];timers.delete(timer);timer.fn();
 for(let i=0;i<300&&!timers.size;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(context.data.taskSchedules[0].nextDue,221000);assert.equal([...timers][0].ms,60000);assert.ok(f.host.view().errors.some(e=>e.id==='function-plugin:test.plugin'));
});
test('persistent task claim survives an abrupt worker exit without replay',async t=>{
 let now=100000,started,release;const waiting=new Promise(resolve=>started=resolve),timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item),readState:()=>{started();return new Promise(resolve=>release=resolve);}});
 const permissions=['task.run','state.read','storage.write'].map(id=>({id,purpose:'测试',required:true})),r=await install(f,{sdk:'^0.7.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent'}],code:`import {tasks,state,storage} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async()=>{await state.read('gate');await storage.set('late',true)});}`});
 await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:['gate']});await f.host.activate(r.contentHash,f.registry.state.generation);const old=f.host.live.get('function-plugin:test.plugin');now=160000;const timer=[...timers][0];timers.delete(timer);timer.fn();await waiting;assert.equal(old.data.taskSchedules[0].nextDue,220000);
 old.process.child.kill();await old.process.exited;await Promise.resolve();release({});await f.host.restore();const current=f.host.live.get('function-plugin:test.plugin');assert.notEqual(current,old);assert.equal([...timers][0].ms,60000);assert.equal(current.data.taskSchedules[0].nextDue,220000);assert.equal(new Map(current.data.entries).has('late'),false);
});
test('persistent schedule resets for changed package content and returns only after authorization',async t=>{
 let now=100000;const timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)}),permissions=[{id:'task.run',purpose:'测试',required:true}],contributions=[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent'}],code=`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>{});}`;
 const first=await install(f,{version:'1.0.0',sdk:'^0.7.0',permissions,contributions,code});await f.host.grant(first.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(first.contentHash,f.registry.state.generation);assert.equal([...timers][0].ms,60000);
 now=200000;const second=await install(f,{version:'1.1.0',sdk:'^0.7.0',permissions,contributions,code});await f.host.grant(second.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(second.contentHash,f.registry.state.generation);assert.equal([...timers][0].ms,60000);assert.equal(f.host.live.get('function-plugin:test.plugin').data.taskSchedules[0].contentHash,second.contentHash);
 await f.host.revoke(second.contentHash);assert.equal(timers.size,0);now=300000;await f.host.restore();assert.equal(timers.size,0);assert.equal(f.host.live.has('function-plugin:test.plugin'),false);
 await f.host.grant(second.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(second.contentHash,f.registry.state.generation);assert.equal([...timers][0].ms,0);
 now=310000;await f.host.activate(first.contentHash,f.registry.state.generation);assert.equal([...timers][0].ms,60000);assert.equal(f.host.live.get('function-plugin:test.plugin').data.taskSchedules[0].contentHash,first.contentHash);
});
test('damaged persistent deadlines are retained and do not dispatch on restore',async t=>{
 const timers=new Set(),options={setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)},f=fixture(t,options),permissions=[{id:'task.run',purpose:'测试',required:true}],r=await install(f,{sdk:'^0.7.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent'}],code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>{});}`});
 await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);const file=f.host.dataFile(f.host.live.get('function-plugin:test.plugin').reference);await f.host.close();const data=JSON.parse(fs.readFileSync(file,'utf8'));data.taskSchedules[0].nextDue=-1;const damaged=JSON.stringify(data);fs.writeFileSync(file,damaged);
 const restored=new PackagePluginHost(f.registry,options);try{await restored.restore();assert.equal(timers.size,0);assert.equal(fs.readFileSync(file,'utf8'),damaged);assert.ok(restored.view().errors.some(e=>e.id==='function-plugin:test.plugin'&&e.reason==='pkg-task-schedule-damaged'));}finally{await restored.close();}
});
test('declared task retries preserve run ID and attempt across a host restart',async t=>{
 let now=100000;const timers=new Set(),options={now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)},f=fixture(t,options),permissions=['task.run','storage.read','storage.write'].map(id=>({id,purpose:'测试',required:true}));
 const r=await install(f,{sdk:'^0.9.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent',retry:{maxAttempts:3,delayMs:1000}}],code:`import {tasks,storage} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async input=>{const history=await storage.get('history')||[];history.push(input);await storage.set('history',history);if(input.attempt<3)throw Error('retryable');});}`});
 await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);now=160000;let timer=[...timers][0];timers.delete(timer);timer.fn();let context=f.host.live.get('function-plugin:test.plugin');
 for(let i=0;i<300&&!context.data.taskSchedules[0].retry;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(context.data.taskSchedules[0].retry.attempt,2);assert.equal([...timers][0].ms,1000);const runId=context.data.taskSchedules[0].retry.runId;await f.host.close();
 now=161000;const restored=new PackagePluginHost(f.registry,options);try{await restored.restore();context=restored.live.get('function-plugin:test.plugin');assert.equal([...timers][0].ms,0);timer=[...timers][0];timers.delete(timer);timer.fn();
  for(let i=0;i<300&&context.data.taskSchedules[0].retry?.attempt!==3;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(context.data.taskSchedules[0].retry.runId,runId);assert.equal([...timers][0].ms,1000);
  now=162000;timer=[...timers][0];timers.delete(timer);timer.fn();for(let i=0;i<300&&(!timers.size||(new Map(context.data.entries).get('history')||[]).length<3);i++)await new Promise(resolve=>setTimeout(resolve,10));
  const history=new Map(context.data.entries).get('history');assert.deepEqual(history.map(v=>v.attempt),[1,2,3]);assert.ok(history.every(v=>v.runId===runId));assert.equal(context.data.taskSchedules[0].retry,undefined);assert.equal([...timers][0].ms,58000);
 }finally{await restored.close();}
});
test('revoking a plugin suspends its pending task retry until authorization returns',async t=>{
 let now=100000;const timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)}),permissions=[{id:'task.run',purpose:'测试',required:true}];
 const r=await install(f,{sdk:'^0.9.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent',retry:{maxAttempts:2,delayMs:1000}}],code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>{throw Error('failure')});}`});await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);now=160000;const timer=[...timers][0];timers.delete(timer);timer.fn();const context=f.host.live.get('function-plugin:test.plugin');for(let i=0;i<300&&!context.data.taskSchedules[0].retry;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(context.data.taskSchedules[0].retry);const runId=context.data.taskSchedules[0].retry.runId;await f.host.revoke(r.contentHash);assert.equal(timers.size,0);now=170000;await f.host.restore();assert.equal(timers.size,0);assert.equal(f.host.live.has('function-plugin:test.plugin'),false);await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);assert.equal([...timers][0].ms,0);assert.equal(f.host.live.get('function-plugin:test.plugin').data.taskSchedules[0].retry.runId,runId);
});
test('task retry stops at its declared attempt limit',async t=>{
 let now=100000;const timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)}),permissions=['task.run','storage.read','storage.write'].map(id=>({id,purpose:'测试',required:true}));
 const r=await install(f,{sdk:'^0.9.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent',retry:{maxAttempts:2,delayMs:1000}}],code:`import {tasks,storage} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async input=>{const history=await storage.get('history')||[];history.push(input);await storage.set('history',history);throw Error('failure');});}`});await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);const context=f.host.live.get('function-plugin:test.plugin');now=160000;let timer=[...timers][0];timers.delete(timer);timer.fn();for(let i=0;i<300&&!context.data.taskSchedules[0].retry;i++)await new Promise(resolve=>setTimeout(resolve,10));now=161000;timer=[...timers][0];timers.delete(timer);timer.fn();for(let i=0;i<300&&(!timers.size||(new Map(context.data.entries).get('history')||[]).length<2);i++)await new Promise(resolve=>setTimeout(resolve,10));const history=new Map(context.data.entries).get('history');assert.deepEqual(history.map(v=>v.attempt),[1,2]);assert.equal(history[0].runId,history[1].runId);assert.equal(context.data.taskSchedules[0].retry,undefined);assert.equal([...timers][0].ms,59000);
});
test('failed retry persistence stops scheduling without changing the claimed deadline',async t=>{
 let now=100000;const timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)}),permissions=[{id:'task.run',purpose:'测试',required:true}];
 const r=await install(f,{sdk:'^0.9.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent',retry:{maxAttempts:2,delayMs:1000}}],code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>{throw Error('failure')});}`});await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);const context=f.host.live.get('function-plugin:test.plugin'),save=f.host.saveTaskSchedule.bind(f.host);f.host.saveTaskSchedule=(ctx,task,row)=>{if(row.retry)throw Error('disk failure');return save(ctx,task,row);};now=160000;const timer=[...timers][0];timers.delete(timer);timer.fn();for(let i=0;i<300&&!f.host.view().errors.some(e=>e.reason==='pkg-task-schedule-failed');i++)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(context.data.taskSchedules[0].nextDue,220000);assert.equal(context.data.taskSchedules[0].retry,undefined);assert.equal(timers.size,0);assert.ok(f.host.view().errors.some(e=>e.reason==='pkg-task-schedule-failed'));
});
test('task timeout does not create an automatic retry',async t=>{
 let now=100000;const timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)}),permissions=[{id:'task.run',purpose:'测试',required:true}];
 const r=await install(f,{sdk:'^0.9.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent',retry:{maxAttempts:2,delayMs:1000}}],code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>new Promise(()=>{}));}`});await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);const old=f.host.live.get('function-plugin:test.plugin');now=160000;const timer=[...timers][0];timers.delete(timer);timer.fn();await old.process.exited;await Promise.resolve();assert.equal(old.data.taskSchedules[0].retry,undefined);await f.host.restore();const current=f.host.live.get('function-plugin:test.plugin');assert.equal(current.data.taskSchedules[0].nextDue,220000);assert.equal(current.data.taskSchedules[0].retry,undefined);assert.equal([...timers][0].ms,60000);
});
test('a claimed retry is not replayed after worker termination',async t=>{
 let now=100000,started,release;const waiting=new Promise(resolve=>started=resolve),timers=new Set(),f=fixture(t,{now:()=>now,setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item),readState:()=>{started();return new Promise(resolve=>release=resolve);}}),permissions=['task.run','state.read'].map(id=>({id,purpose:'测试',required:true}));
 const r=await install(f,{sdk:'^0.9.0',permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000,schedule:'persistent',retry:{maxAttempts:3,delayMs:1000}}],code:`import {tasks,state} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async input=>{if(input.attempt===1)throw Error('failure');await state.read('gate');});}`});await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:['gate']});await f.host.activate(r.contentHash,f.registry.state.generation);const old=f.host.live.get('function-plugin:test.plugin');now=160000;let timer=[...timers][0];timers.delete(timer);timer.fn();for(let i=0;i<300&&!old.data.taskSchedules[0].retry;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(old.data.taskSchedules[0].retry.attempt,2);now=161000;timer=[...timers][0];timers.delete(timer);timer.fn();await waiting;assert.equal(old.data.taskSchedules[0].retry,undefined);old.process.child.kill();await old.process.exited;await Promise.resolve();release({});await f.host.restore();const current=f.host.live.get('function-plugin:test.plugin');assert.equal(current.data.taskSchedules[0].retry,undefined);assert.equal([...timers][0].ms,59000);
});
test('deactivation terminates an uncooperative scheduled task and removes its timer',async t=>{
 const timers=new Set(),f=fixture(t,{setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)});
 const perms=[{id:'task.run',purpose:'周期任务',required:true}],contributions=[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000}];
 const r=await install(f,{sdk:'^0.2.0',permissions:perms,contributions,code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async()=>await new Promise(()=>{}));}`});
 await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 const context=f.host.live.get('function-plugin:test.plugin'),pending=f.host.runTask(context,'test.plugin.tick').then(()=>null,e=>e);
 for(let i=0;i<100&&!context.taskBusy;i++)await new Promise(r=>setTimeout(r,5));assert.equal(context.taskBusy,true);
 await f.host.deactivate(r.contentHash,f.registry.state.generation);assert.ok(await pending);assert.equal(timers.size,0);assert.equal(context.process.closed,true);assert.equal(f.registry.state.active['function-plugin:test.plugin'],undefined);
});
test('user command preempts a running task, rejects late work and preserves committed data',async t=>{
 const timers=new Set();let readStarted,finishRead;const reading=new Promise(resolve=>readStarted=resolve);
 const f=fixture(t,{setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item),readState:()=>{readStarted();return new Promise(resolve=>finishRead=resolve);}});
 const permissions=['ui.contribute','storage.read','storage.write','state.read','task.run'].map(id=>({id,purpose:'测试',required:true}));
 const contributions=[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000},{kind:'command',id:'test.plugin.read',title:'读取'}];
 const code=`import {tasks,commands,storage,state} from '@pet/sdk';export async function start(){if(await storage.get('saved')===null)await storage.set('saved','kept');tasks.register('test.plugin.tick',async()=>{const v=await state.read('test.target');await storage.set('late',v)});commands.register('test.plugin.read',async()=>({saved:await storage.get('saved'),late:await storage.get('late')}));}`;
 const r=await install(f,{sdk:'^0.2.0',permissions,contributions,code});await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:['test.target']});await f.host.activate(r.contentHash,f.registry.state.generation);
 const key='function-plugin:test.plugin',old=f.host.live.get(key),pending=f.host.runTask(old,'test.plugin.tick').then(()=>null,e=>e);await reading;
 assert.deepEqual(await f.host.command(r.contentHash,'test.plugin.read'),{saved:'kept',late:null});assert.ok(await pending);assert.notEqual(f.host.live.get(key),old);assert.equal(old.process.closed,true);assert.equal(timers.size,1);
 finishRead('too late');await new Promise(resolve=>setTimeout(resolve,30));assert.deepEqual(await f.host.command(r.contentHash,'test.plugin.read'),{saved:'kept',late:null});
});
test('revocation during task preemption prevents publishing a replacement',async t=>{
 let markSpawn,resumeSpawn;const spawning=new Promise(resolve=>markSpawn=resolve),gate=new Promise(resolve=>resumeSpawn=resolve);
 const f=fixture(t),permissions=['ui.contribute','task.run'].map(id=>({id,purpose:'测试',required:true})),contributions=[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000},{kind:'command',id:'test.plugin.read',title:'读取'}];
 const r=await install(f,{sdk:'^0.2.0',permissions,contributions,code:`import {tasks,commands} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>new Promise(()=>{}));commands.register('test.plugin.read',()=>1);}`});
 await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 const key='function-plugin:test.plugin',old=f.host.live.get(key),task=f.host.runTask(old,'test.plugin.tick').then(()=>null,e=>e);assert.equal(old.taskBusy,true);
 const original=f.host.spawn.bind(f.host);f.host.spawn=async(record,options)=>{if(!options.trial){markSpawn();await gate;}return original(record,options);};
 const command=f.host.command(r.contentHash,'test.plugin.read').then(()=>null,e=>e);await spawning;await f.host.revoke(r.contentHash);resumeSpawn();assert.ok(await command);assert.ok(await task);assert.equal(f.host.live.has(key),false);
});
test('public task example packages outside the project and runs through the installed host',async t=>{
 const f=fixture(t),folder=path.join(f.root,'independent-task');fs.mkdirSync(folder);fs.copyFileSync(path.resolve('docs/package-examples/task/payload/main.js'),path.join(folder,'main.js'));
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/task/manifest.json','utf8'));manifest.publisherId='test.author';
 const archive=path.join(f.root,'task.petpkg');await Author.pack({source:folder,manifest,output:archive,signing:{keyId:'test.key',privateKey:f.pair.privateKey.export({format:'pem',type:'pkcs8'})}});
 await f.registry.install((await f.registry.preview([archive])).token);const r=f.registry.state.records.find(x=>x.manifest.packageId==='example.task');assert.ok(r);
 await f.host.grant(r.contentHash,{permissions:manifest.permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 const context=f.host.live.get('function-plugin:example.task');assert.deepEqual(await f.host.command(r.contentHash,'example.task.read'),{count:0});
 assert.equal((await f.host.runTask(context,'example.task.tick')).status,'completed');assert.deepEqual(await f.host.command(r.contentHash,'example.task.read'),{count:1});
 await assert.rejects(f.host.runTask(context,'example.task.undeclared'),/pkg-task-unavailable/);await f.host.deactivate(r.contentHash,f.registry.state.generation);
});
for(const sdk of ['^0.7.0','^0.8.0'])test('task invocation context follows negotiated SDK '+sdk,async t=>{
 const f=fixture(t),permissions=['task.run','storage.read','storage.write'].map(id=>({id,purpose:'测试',required:true})),r=await install(f,{sdk,permissions,contributions:[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000}],code:`import {tasks,storage} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async function(input){await storage.set('args',arguments.length);await storage.set('input',input||null)});}`});
 await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);const context=f.host.live.get('function-plugin:test.plugin');await f.host.runTask(context,'test.plugin.tick');const first=new Map(context.data.entries);
 if(sdk==='^0.7.0'){assert.equal(first.get('args'),0);assert.equal(first.get('input'),null);}else{assert.equal(first.get('args'),1);assert.match(first.get('input').runId,/^[a-f0-9-]{36}$/);assert.equal(first.get('input').attempt,1);await f.host.runTask(context,'test.plugin.tick');assert.notEqual(new Map(context.data.entries).get('input').runId,first.get('input').runId);}
});
test('stopping an executing timer prevents late results and does not rearm it',async t=>{
 const timers=new Set(),f=fixture(t,{setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)});
 const permissions=[{id:'task.run',purpose:'测试',required:true}],contributions=[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000}];
 const r=await install(f,{sdk:'^0.2.0',permissions,contributions,code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async()=>await new Promise(()=>{}));}`});
 await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 const context=f.host.live.get('function-plugin:test.plugin'),timer=[...timers][0];timers.delete(timer);timer.fn();
 for(let i=0;i<100&&!context.taskBusy;i++)await new Promise(r=>setTimeout(r,5));assert.ok(context.taskBusy);
 assert.equal((await f.host.runTask(context,'test.plugin.tick')).status,'busy');await f.host.deactivate(r.contentHash,f.registry.state.generation);
 await new Promise(r=>setTimeout(r,50));assert.equal(timers.size,0);assert.equal(context.process.closed,true);
});
test('unexpected worker exit cancels host work and timers, and restore creates one fresh scheduler',async t=>{
 const timers=new Set();let started,finishRead;const reading=new Promise(resolve=>started=resolve);
 const f=fixture(t,{setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item),readState:()=>{started();return new Promise(resolve=>finishRead=resolve);}});
 const permissions=[{id:'task.run',purpose:'定期执行',required:true},{id:'ui.contribute',purpose:'命令',required:true},{id:'state.read',purpose:'读取',required:true}];
 const contributions=[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000},{kind:'command',id:'test.plugin.read',title:'读取'}];
 const r=await install(f,{sdk:'^0.2.0',permissions,contributions,code:`import {tasks,commands,state} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',()=>{});commands.register('test.plugin.read',()=>state.read('test.target'));}`});
 await f.host.grant(r.contentHash,{permissions:permissions.map(p=>p.id),targets:['test.target']});await f.host.activate(r.contentHash,f.registry.state.generation);
 const key='function-plugin:test.plugin',old=f.host.live.get(key),pending=f.host.command(r.contentHash,'test.plugin.read').then(()=>null,e=>e);
 await reading;assert.equal(timers.size,1);old.process.child.kill();await old.process.exited;await Promise.resolve();
 assert.ok(await pending);assert.equal(old.abort.signal.aborted,true);assert.equal(timers.size,0);assert.equal(f.host.live.has(key),false);assert.ok(f.host.view().errors.some(e=>e.id===key&&e.reason==='pkg-plugin-exited'));
 finishRead('late');await f.host.restore();assert.notEqual(f.host.live.get(key),old);assert.equal(timers.size,1);assert.equal(f.host.view().errors.some(e=>e.id===key),false);
 await f.host.restore();assert.equal(timers.size,1);
});
test('worker exit during a scheduled task cannot rearm its old timer after restore',async t=>{
 const timers=new Set(),f=fixture(t,{setTimer:(fn,ms)=>{const item={fn,ms,unref(){}};timers.add(item);return item;},clearTimer:item=>timers.delete(item)});
 const permissions=[{id:'task.run',purpose:'测试',required:true}],contributions=[{kind:'task',id:'test.plugin.tick',title:'任务',intervalMs:60000}];
 const r=await install(f,{sdk:'^0.2.0',permissions,contributions,code:`import {tasks} from '@pet/sdk';export function start(){tasks.register('test.plugin.tick',async()=>await new Promise(()=>{}));}`});
 await f.host.grant(r.contentHash,{permissions:['task.run'],targets:[]});await f.host.activate(r.contentHash,f.registry.state.generation);
 const key='function-plugin:test.plugin',old=f.host.live.get(key),timer=[...timers][0];timers.delete(timer);timer.fn();
 for(let i=0;i<100&&!old.taskBusy;i++)await new Promise(r=>setTimeout(r,5));assert.equal(old.taskBusy,true);
 old.process.child.kill();await old.process.exited;await Promise.resolve();await f.host.restore();
 await new Promise(r=>setTimeout(r,30));assert.notEqual(f.host.live.get(key),old);assert.equal(timers.size,1);assert.equal(f.host.view().errors.some(e=>e.id===key),false);
});
