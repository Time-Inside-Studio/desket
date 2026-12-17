// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs'),{PackagePluginHost}=require('../../dist/runtime/platform/package-plugin-host.cjs'),Author=require('../../dist/runtime/platform/package-author.cjs'),B=require('../../dist/runtime/platform/package-plugin-backup-contract.cjs'),{restoreOne}=require('../../dist/runtime/platform/package-plugin-backup-restore.cjs');
async function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'plugin-backup-restore-')),registry=new PackageRegistry(path.join(root,'data'),{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry),pair=crypto.generateKeyPairSync('ed25519'),source=path.join(root,'source');
 t.after(async()=>{await host.close().catch(()=>{});assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});});
 host.addPublisher({keyId:'test.key',publisherId:'test.author',publicKey:pair.publicKey.export({format:'pem',type:'spki'})});fs.mkdirSync(source);fs.writeFileSync(path.join(source,'main.js'),`import {commands,storage} from '@pet/sdk';export function start(){commands.register('test.plugin.read',()=>storage.get('value'));}`);
 const manifest={packageType:'function-plugin',packageId:'test.plugin',publisherId:'test.author',version:'1.0.0',name:'备份测试',license:'MIT',host:'*',sdk:'^0.1.0',contentKind:'plugin',entrypoint:'payload/main.js',dependencies:[],permissions:[{id:'storage.read',purpose:'读取',required:true},{id:'ui.contribute',purpose:'命令',required:true}],contributions:[{kind:'command',id:'test.plugin.read',title:'读取'}],data:{readMin:1,readMax:1,write:1}},output=path.join(root,'plugin.petpkg');
 await Author.pack({source,manifest,output,signing:{keyId:'test.key',privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})}});const preview=await registry.preview([output]);await registry.install(preview.token);const record=registry.state.records[0],data={format:'pet-package-manager-plugin-data',version:1,dataVersion:1,entries:[['value',{saved:'原有值'}]],settings:{}};
 const archive=B.create([{packageId:manifest.packageId,publisherId:manifest.publisherId,contentHash:record.contentHash,data}]);return {root,registry,host,record,archive,data,pair,output};
}
const identities=()=>({profileIds:[],characterIds:[]});
test('production restore preserves an existing candidate directory on reference collision',async t=>{
 const f=await fixture(t),R=require('../../dist/runtime/platform/package-plugin-backup-restore.cjs'),ref='12345678-1234-4123-8123-123456789abc',dir=path.join(f.registry.root,'plugin-data',ref),original=Buffer.from('existing private candidate'),random=crypto.randomUUID,generation=f.registry.state.generation;
 fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'store.json'),original);
 try{crypto.randomUUID=()=>ref;await assert.rejects(R.restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation,identities}),/EEXIST/);}finally{crypto.randomUUID=random;}
 assert.deepEqual(fs.readFileSync(path.join(dir,'store.json')),original);assert.deepEqual(fs.readdirSync(dir),['store.json']);f.registry.load();assert.equal(f.registry.state.generation,generation);assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);
 await R.restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation,identities});assert.deepEqual(fs.readFileSync(path.join(dir,'store.json')),original);assert.deepEqual(fs.readdirSync(dir),['store.json']);
});
test('temporary registry restore retains private values without activating or granting plugin',async t=>{
 const f=await fixture(t),result=await restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation:f.registry.state.generation,identities});assert.equal(result.ok,true);assert.deepEqual(f.registry.state.active,{});assert.equal(f.host.grants.size,0);
 const ref=f.registry.state.pluginData['function-plugin:test.plugin'];assert.equal(f.registry.state.pluginDataOwners['function-plugin:test.plugin'],'test.author');assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(ref),'utf8')),f.data);await assert.rejects(f.host.activate(f.record.contentHash,f.registry.state.generation),/pkg-permission-required/);
 await f.host.grant(f.record.contentHash,{permissions:['storage.read','ui.contribute']});await f.host.activate(f.record.contentHash,f.registry.state.generation);assert.deepEqual(await f.host.command(f.record.contentHash,'test.plugin.read',{}),{saved:'原有值'});
});
test('existing data and stale generation cannot be overwritten',async t=>{
 const f=await fixture(t),args={registry:f.registry,archive:f.archive,packageId:'test.plugin',generation:f.registry.state.generation,identities};await restoreOne(args);const ref=f.registry.state.pluginData['function-plugin:test.plugin'],before=fs.readFileSync(f.host.dataFile(ref));await assert.rejects(restoreOne({...args,generation:f.registry.state.generation}),/existing-data/);await assert.rejects(restoreOne(args),/pkg-revision-conflict/);assert.deepEqual(fs.readFileSync(f.host.dataFile(ref)),before);
});
test('precommit failure retains original registry and committed-but-unacknowledged data is not deleted',async t=>{
 for(const phase of ['prepared','committed']){const f=await fixture(t),generation=f.registry.state.generation;f.registry.hooks.phase=where=>{if(where===phase)throw Error('synthetic '+phase);};await assert.rejects(restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation,identities}),/synthetic/);f.registry.hooks.phase=null;f.registry.load();const ref=f.registry.state.pluginData?.['function-plugin:test.plugin'];if(phase==='prepared'){assert.equal(ref,undefined);assert.equal(f.registry.state.generation,generation);}else{assert.ok(ref);assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(ref),'utf8')),f.data);}}
});
test('role and primary profile are rechecked before publication and data survives registry reopen',async t=>{
 const f=await fixture(t),profiles=new(require('../../dist/runtime/platform/profile-repository.cjs').ProfileRepository)(path.join(f.root,'profiles')),profile=profiles.ensurePrimary('example.role').profile.profileId;
 const data={...f.data,scopedEntries:[['character:example.role',[['role','角色值']]],['profile:'+profile,[['profile','档案值']]]]},archive=B.create([{...f.archive.items[0],data}]),args={registry:f.registry,archive,packageId:'test.plugin',generation:f.registry.state.generation};
 let checks=0;await assert.rejects(restoreOne({...args,identities:()=>({characterIds:['example.role'],profileIds:++checks<3?[profile]:[]})}),/missing-profile/);f.registry.load();assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);
 await restoreOne({...args,identities:()=>({characterIds:['example.role'],profileIds:profiles.listPrimary().map(row=>row.profile.profileId)})});
 const reopened=new PackageRegistry(path.join(f.root,'data'),{hostVersion:'0.3.0-preview.8'}),ref=reopened.state.pluginData['function-plugin:test.plugin'];assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(ref),'utf8')),data);assert.deepEqual(reopened.state.active,{});assert.equal(f.host.grants.size,0);
});
test('profile removed during generation preparation prevents publishing restored data',async t=>{
 const f=await fixture(t),profile=crypto.randomUUID(),data={...f.data,scopedEntries:[['profile:'+profile,[['value','saved']]]]},archive=B.create([{...f.archive.items[0],data}]);let present=true;
 f.registry.hooks.phase=phase=>{if(phase==='generation')present=false;};const generation=f.registry.state.generation;
 const args={registry:f.registry,archive,packageId:'test.plugin',generation,identities:()=>({characterIds:[],profileIds:present?[profile]:[]})};
 await assert.rejects(restoreOne(args),/missing-profile/);f.registry.hooks.phase=null;f.registry.load();assert.equal(f.registry.state.generation,generation);assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);
 present=true;await restoreOne(args);assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(f.registry.state.pluginData['function-plugin:test.plugin']),'utf8')),data);
});
test('repository profile writer is excluded during pointer publication and lock is released',async t=>{
 const f=await fixture(t),{ProfileRepository}=require('../../dist/runtime/platform/profile-repository.cjs'),{fromRepositories}=require('../../dist/runtime/platform/package-plugin-backup-identities.cjs'),root=path.dirname(f.registry.root),profiles=new ProfileRepository(root),identities=fromRepositories({registry:f.registry,builtinRoot:path.resolve(__dirname,'../../docs/package-examples/character/payload')});
 const withDatabase=f.registry.withDatabase,lock=path.join(root,'platform-profiles.json.lock');let attempted=false;
 try{f.registry.withDatabase=function(action,options){return withDatabase.call(this,repository=>{if(options?.readonly===false){attempted=true;assert.ok(fs.existsSync(lock));assert.throws(()=>profiles.ensurePrimary('example.other'),/档案身份索引正被使用/);}return action(repository);},options);};await restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation:f.registry.state.generation,identities});}finally{f.registry.withDatabase=withDatabase;}
 assert.equal(attempted,true);assert.equal(fs.existsSync(lock),false);assert.ok(profiles.ensurePrimary('example.other'));assert.ok(f.registry.state.pluginData['function-plugin:test.plugin']);
});
test('profile publication lock contention and pointer failure leave data uncommitted and release owned lock',async t=>{
 const f=await fixture(t),{fromRepositories}=require('../../dist/runtime/platform/package-plugin-backup-identities.cjs'),root=path.dirname(f.registry.root),identities=fromRepositories({registry:f.registry,builtinRoot:path.resolve(__dirname,'../../docs/package-examples/character/payload')}),lock=path.join(root,'platform-profiles.json.lock'),args={registry:f.registry,archive:f.archive,packageId:'test.plugin',generation:f.registry.state.generation,identities};
 fs.writeFileSync(lock,'other');await assert.rejects(restoreOne(args),/档案身份索引正被使用/);assert.equal(fs.readFileSync(lock,'utf8'),'other');fs.unlinkSync(lock);
 const withDatabase=f.registry.withDatabase;try{f.registry.withDatabase=function(action,options){if(options?.readonly===false)throw Error('synthetic pointer failure');return withDatabase.call(this,action,options);};await assert.rejects(restoreOne(args),/synthetic pointer failure/);}finally{f.registry.withDatabase=withDatabase;}
 assert.equal(fs.existsSync(lock),false);f.registry.load();assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);await restoreOne(args);assert.ok(f.registry.state.pluginData['function-plugin:test.plugin']);
});
test('partial data write failure leaves no registered value and can be retried',async t=>{
 const f=await fixture(t),args={registry:f.registry,archive:f.archive,packageId:'test.plugin',generation:f.registry.state.generation,identities},write=fs.writeFileSync,open=fs.openSync;let dataFd,fired=false;
 try{fs.openSync=function(file,...rest){const fd=open.call(fs,file,...rest);if(typeof file==='string'&&file.endsWith(path.join('plugin-data',path.basename(path.dirname(file)),'store.json')))dataFd=fd;return fd;};fs.writeFileSync=function(file,value,...rest){if(file===dataFd&&!fired){fired=true;write.call(fs,file,Buffer.from('partial'));throw Error('synthetic partial data write');}return write.call(fs,file,value,...rest);};await assert.rejects(restoreOne(args),/synthetic partial/);}finally{fs.openSync=open;fs.writeFileSync=write;}
 assert.equal(fired,true);f.registry.load();assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);await restoreOne(args);const ref=f.registry.state.pluginData['function-plugin:test.plugin'];assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(ref),'utf8')),f.data);
});
test('isolated export and import round trip into a separate registry without transferring grants',async t=>{
 const f=await fixture(t),files=require('../../dist/runtime/platform/package-plugin-backup.cjs');await restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation:f.registry.state.generation,identities});
 const file=path.join(f.root,'export.pet-plugin-data-backup'),exported=await files.exportOne({registry:f.registry,host:f.host,hash:f.record.contentHash,generation:f.registry.state.generation,file});assert.ok(exported.bytes>0);const archive=files.read(file);assert.deepEqual(archive.items[0].data,f.data);
 await assert.rejects(files.exportOne({registry:f.registry,host:f.host,hash:f.record.contentHash,generation:f.registry.state.generation,file}),/EEXIST/);const before=fs.readFileSync(file);
 const other=new PackageRegistry(path.join(f.root,'other'),{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(other);t.after(()=>host.close());host.addPublisher({keyId:'test.key',publisherId:'test.author',publicKey:f.pair.publicKey.export({format:'pem',type:'spki'})});const preview=await other.preview([f.output]);await other.install(preview.token);
 await restoreOne({registry:other,archive,packageId:'test.plugin',generation:other.state.generation,identities});assert.equal(host.grants.size,0);assert.deepEqual(other.state.active,{});assert.deepEqual(JSON.parse(fs.readFileSync(host.dataFile(other.state.pluginData['function-plugin:test.plugin']),'utf8')),f.data);assert.deepEqual(fs.readFileSync(file),before);
});
test('export failures preserve existing data, clean partial output and reject damaged backup',async t=>{
 const f=await fixture(t),files=require('../../dist/runtime/platform/package-plugin-backup.cjs');await restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation:f.registry.state.generation,identities});
 const file=path.join(f.root,'failed.pet-plugin-data-backup'),args={registry:f.registry,host:f.host,hash:f.record.contentHash,generation:f.registry.state.generation,file},open=fs.openSync,sync=fs.fsyncSync,ref=f.registry.state.pluginData['function-plugin:test.plugin'],before=fs.readFileSync(f.host.dataFile(ref));let targetFd,fired=false;
 try{fs.openSync=function(target,...rest){const fd=open.call(fs,target,...rest);if(target===file)targetFd=fd;return fd;};fs.fsyncSync=function(fd){if(fd===targetFd){fired=true;throw Error('synthetic export sync failure');}return sync.call(fs,fd);};await assert.rejects(files.exportOne(args),/synthetic export sync/);}finally{fs.openSync=open;fs.fsyncSync=sync;}
 assert.equal(fired,true);assert.equal(fs.existsSync(file),false);assert.deepEqual(fs.readFileSync(f.host.dataFile(ref)),before);await files.exportOne(args);
 const changed=JSON.parse(fs.readFileSync(file,'utf8'));changed.items[0].data.entries[0][1].saved='篡改';fs.writeFileSync(file,JSON.stringify(changed));assert.throws(()=>files.read(file),/摘要/);assert.deepEqual(fs.readFileSync(f.host.dataFile(ref)),before);
 await f.host.grant(f.record.contentHash,{permissions:['storage.read','ui.contribute']});await f.host.activate(f.record.contentHash,f.registry.state.generation);await assert.rejects(files.exportOne({...args,file:path.join(f.root,'active.pet-plugin-data-backup'),generation:f.registry.state.generation}),/pkg-plugin-active/);
});
test('isolated identity snapshots use fresh installed roles and primary profiles and reject disappearance or damage',async t=>{
 const f=await fixture(t),{ProfileRepository}=require('../../dist/runtime/platform/profile-repository.cjs'),{fromRepositories}=require('../../dist/runtime/platform/package-plugin-backup-identities.cjs'),root=path.dirname(f.registry.root),profiles=new ProfileRepository(root),role='example.companion',profile=profiles.ensurePrimary(role).profile.profileId;
 const orphan=profiles.ensurePrimary('missing.role').profile.profileId,identities=fromRepositories({registry:f.registry,builtinRoot:path.resolve(__dirname,'../../docs/package-examples/character/payload')}),snapshot=identities();assert.ok(snapshot.characterIds.includes(role));assert.ok(snapshot.profileIds.includes(profile));assert.ok(!snapshot.profileIds.includes(orphan));
 const data={...f.data,scopedEntries:[['character:'+role,[['role','角色值']]],['profile:'+profile,[['profile','档案值']]]]},archive=B.create([{...f.archive.items[0],data}]);
 const verify=f.registry.verifyObject.bind(f.registry);f.registry.verifyObject=async record=>{await verify(record);fs.writeFileSync(profiles.file,JSON.stringify({format:'pet-platform-profiles',schemaVersion:1,profiles:[]}));};
 await assert.rejects(restoreOne({registry:f.registry,archive,packageId:'test.plugin',generation:f.registry.state.generation,identities}),/missing-profile/);f.registry.verifyObject=verify;f.registry.load();assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);
 const libraryFile=path.join(root,'character-library','registry.json');fs.mkdirSync(path.dirname(libraryFile),{recursive:true});fs.writeFileSync(libraryFile,'{broken');assert.throws(identities,/角色资料库无法确认/);fs.unlinkSync(libraryFile);
 fs.writeFileSync(profiles.file,'{broken');assert.throws(identities,/档案身份索引无法读取/);
});
test('forced process termination exposes retained candidates before and after pointer commit',async t=>{
 const {fork}=require('node:child_process'),{inspectPending,retryPending}=require('../../dist/runtime/platform/package-plugin-backup-restore.cjs');
 for(const phase of ['prepared','committed']){
  const f=await fixture(t);fs.writeFileSync(path.join(f.root,'archive.json'),JSON.stringify(f.archive));fs.writeFileSync(path.join(f.root,'public.pem'),f.pair.publicKey.export({format:'pem',type:'spki'}));
  const child=fork(path.resolve(__dirname,'../fixtures/plugin-backup-crash.cts'),[f.root,phase],{silent:true});let stderr='';child.stderr.on('data',b=>stderr+=b);t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('phase timeout '+stderr)),15000);child.once('message',value=>{clearTimeout(timer);value.phase===phase?resolve():reject(Error('unexpected phase'));});child.once('exit',(code,signal)=>{clearTimeout(timer);reject(Error('early exit '+code+' '+signal+' '+stderr));});});
  const exit=new Promise(resolve=>child.once('exit',resolve));child.kill();await exit;
  const pending=inspectPending(f.registry);assert.equal(pending.length,1);assert.equal(pending[0].referenced,phase==='committed');assert.equal(pending[0].integrity,'complete');assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(pending[0].reference),'utf8')),f.data);
  assert.deepEqual(inspectPending(f.registry),pending);assert.deepEqual(f.registry.state.active,{});assert.equal(f.host.grants.size,0);
  const args={registry:f.registry,reference:pending[0].reference,generation:f.registry.state.generation,expectedSha256:pending[0].sha256,identities};
  if(phase==='prepared'){
   await assert.rejects(retryPending({...args,generation:args.generation-1}),/pkg-revision-conflict/);
   const markerFile=path.join(path.dirname(f.host.dataFile(pending[0].reference)),'restore.pet-plugin-data-backup'),markerBytes=fs.readFileSync(markerFile);fs.writeFileSync(markerFile,'{broken');await assert.rejects(retryPending(args));assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);fs.writeFileSync(markerFile,markerBytes);
   const partial=Buffer.from('{partial');fs.writeFileSync(f.host.dataFile(pending[0].reference),partial);assert.equal(inspectPending(f.registry)[0].integrity,'different');await retryPending(args);const ref=f.registry.state.pluginData['function-plugin:test.plugin'];assert.notEqual(ref,pending[0].reference);assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(ref),'utf8')),f.data);assert.deepEqual(fs.readFileSync(f.host.dataFile(pending[0].reference)),partial);await assert.rejects(retryPending({...args,generation:f.registry.state.generation}),/existing-data/);
  }
  else await assert.rejects(retryPending(args),/pkg-plugin-data-referenced/);
  const marker=path.join(path.dirname(f.host.dataFile(pending[0].reference)),'restore.pet-plugin-data-backup');fs.writeFileSync(marker,'{broken');const damaged=inspectPending(f.registry);assert.equal(damaged[0].integrity,'invalid');assert.ok(fs.existsSync(f.host.dataFile(pending[0].reference)));if(phase==='committed')assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(pending[0].reference),'utf8')),f.data);if(phase==='prepared')await assert.rejects(retryPending({...args,generation:f.registry.state.generation}));
 }
});
test('production recovery detects forced termination before and after pointer publication',async t=>{
 const {fork}=require('node:child_process'),R=require('../../dist/runtime/platform/package-plugin-backup-restore.cjs');
 for(const phase of ['prepared','committed']){
  const f=await fixture(t);fs.writeFileSync(path.join(f.root,'archive.json'),JSON.stringify(f.archive));fs.writeFileSync(path.join(f.root,'public.pem'),f.pair.publicKey.export({format:'pem',type:'spki'}));
  const child=fork(path.resolve(__dirname,'../fixtures/plugin-backup-crash.cts'),[f.root,phase],{silent:true});t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('phase timeout')),15000);child.once('message',value=>{clearTimeout(timer);value.phase===phase?resolve():reject(Error('unexpected phase'));});child.once('exit',()=>{clearTimeout(timer);reject(Error('early exit'));});});const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;
  const [item]=R.inspectPending(f.registry);assert.equal(item.referenced,phase==='committed');assert.equal(item.integrity,'complete');assert.equal(item.packageId,'test.plugin');
  if(phase==='prepared'){await R.retryPending({registry:f.registry,reference:item.reference,generation:f.registry.state.generation,expectedSha256:item.sha256,identities});assert.notEqual(f.registry.state.pluginData['function-plugin:test.plugin'],item.reference);assert.ok(fs.existsSync(f.host.dataFile(item.reference)));}else await assert.rejects(R.retryPending({registry:f.registry,reference:item.reference,generation:f.registry.state.generation,expectedSha256:item.sha256,identities}),/pkg-plugin-data-referenced/);
 }
});
test('production recovery preserves marked candidates after write and commit errors',async t=>{
 const R=require('../../dist/runtime/platform/package-plugin-backup-restore.cjs');
 for(const phase of ['prepared','committed']){
  const f=await fixture(t),generation=f.registry.state.generation;f.registry.hooks.phase=where=>{if(where===phase)throw Error('synthetic '+phase);};
  await assert.rejects(R.restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation,identities}),/synthetic/);f.registry.hooks.phase=null;const [item]=R.inspectPending(f.registry);assert.equal(item.integrity,'complete');assert.equal(item.referenced,phase==='committed');assert.deepEqual(JSON.parse(fs.readFileSync(f.host.dataFile(item.reference),'utf8')),f.data);
  if(phase==='prepared'){await R.retryPending({registry:f.registry,reference:item.reference,generation:f.registry.state.generation,expectedSha256:item.sha256,identities});assert.ok(fs.existsSync(f.host.dataFile(item.reference)));}else assert.equal(f.registry.state.pluginData['function-plugin:test.plugin'],item.reference);
 }
 const f=await fixture(t),io=require('../../dist/runtime/platform/package-files.cjs').fs,write=io.writeFileSync,open=io.openSync;let dataFd;
 try{io.openSync=function(file,...rest){const fd=open.call(this,file,...rest);if(typeof file==='string'&&path.basename(file)==='store.json')dataFd=fd;return fd;};io.writeFileSync=function(file,...rest){if(file===dataFd)throw Error('synthetic store failure');return write.call(this,file,...rest);};await assert.rejects(R.restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation:f.registry.state.generation,identities}),/synthetic store failure/);}finally{io.openSync=open;io.writeFileSync=write;}
 const [item]=R.inspectPending(f.registry);assert.equal(item.integrity,'missing');await R.retryPending({registry:f.registry,reference:item.reference,generation:f.registry.state.generation,expectedSha256:item.sha256,identities});assert.equal(f.registry.state.pluginDataOwners['function-plugin:test.plugin'],'test.author');
});
test('production retry refuses a candidate marker changed before publication',async t=>{
 const f=await fixture(t),R=require('../../dist/runtime/platform/package-plugin-backup-restore.cjs'),generation=f.registry.state.generation;
 f.registry.hooks.phase=phase=>{if(phase==='prepared')throw Error('stop before publication');};
 await assert.rejects(R.restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation,identities}),/stop before publication/);f.registry.hooks.phase=null;
 const [item]=R.inspectPending(f.registry),marker=path.join(path.dirname(f.host.dataFile(item.reference)),'restore.pet-plugin-data-backup'),original=fs.readFileSync(marker),changed=Buffer.from('{changed during retry');
 f.registry.hooks.phase=phase=>{if(phase==='generation')fs.writeFileSync(marker,changed);};
 try{await assert.rejects(R.retryPending({registry:f.registry,reference:item.reference,generation,expectedSha256:item.sha256,identities}));}finally{f.registry.hooks.phase=null;}
 assert.deepEqual(fs.readFileSync(marker),changed);f.registry.load();assert.equal(f.registry.state.generation,generation);assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);
 fs.writeFileSync(marker,original);await R.retryPending({registry:f.registry,reference:item.reference,generation,expectedSha256:item.sha256,identities});assert.ok(f.registry.state.pluginData['function-plugin:test.plugin']);
});
test('production recovery refuses publication when the profile lock identity changes',async t=>{
 const f=await fixture(t),R=require('../../dist/runtime/platform/package-plugin-backup-restore.cjs'),{fromRepositories}=require('../../dist/runtime/platform/package-plugin-backup-identities.cjs');
 const read=fromRepositories({registry:f.registry,builtinRoot:path.resolve(__dirname,'../../assets')}),acquire=read.lockForPublication,lock=path.join(path.dirname(f.registry.root),'platform-profiles.json.lock'),lstat=fs.lstatSync;let held=false;
 read.lockForPublication=()=>{const release=acquire();held=true;return release;};
 fs.lstatSync=function(file,...args){const stat=lstat.call(this,file,...args);if(held&&file===lock)return Object.assign(Object.create(Object.getPrototypeOf(stat)),stat,{ino:typeof stat.ino==='bigint'?stat.ino+1n:1});return stat;};
 const generation=f.registry.state.generation;
 try{await assert.rejects(R.restoreOne({registry:f.registry,archive:f.archive,packageId:'test.plugin',generation,identities:read}),/锁已变化/);}finally{fs.lstatSync=lstat;}
 assert.equal(fs.existsSync(lock),true);f.registry.load();assert.equal(f.registry.state.generation,generation);assert.equal(f.registry.state.pluginData?.['function-plugin:test.plugin'],undefined);
 const pending=R.inspectPending(f.registry);assert.equal(pending.length,1);assert.equal(pending[0].integrity,'complete');assert.equal(pending[0].referenced,false);
});
