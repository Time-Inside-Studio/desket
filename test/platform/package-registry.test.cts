const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const Author=require('../../dist/runtime/platform/package-author.cjs');
const {PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs');
const C=require('../../dist/runtime/platform/package-contract.cjs');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-registry-test-'));t.after(()=>{assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(root,{recursive:true,force:true});});return root;}
async function pack(root,{version='1.0.0',id='test.role',publisher='test.author',body='first',dependencies=[],sharedPrefix=false}={}){
 const source=path.join(root,'source-'+version+'-'+body+'-'+id);fs.mkdirSync(source);fs.writeFileSync(path.join(source,'character-pack.json'),JSON.stringify({name:body}));
 if(sharedPrefix){
  fs.mkdirSync(path.join(source,'portrait'));
  fs.writeFileSync(path.join(source,'portrait','frame.png'),'frame');
  fs.writeFileSync(path.join(source,'portrait.png'),'cover');
 }
 const output=path.join(root,version+'-'+body+'-'+id+'.petpkg');await Author.pack({source,output,manifest:{packageType:'character',packageId:id,publisherId:publisher,version,name:'样包',license:'MIT',host:'>=0.3.0-0 <0.4.0',contentKind:'character',contentManifest:'payload/character-pack.json',dependencies}});return output;
}
const options={hostVersion:'0.3.0-preview.8'};
test('installed record metadata must still match the signed or indexed immutable metadata',async t=>{
 const root=fixture(t),archive=await pack(root),registry=new PackageRegistry(root,options);await registry.install((await registry.preview([archive])).token);const record=registry.state.records[0];await registry.verifyObject(record);const manifest=record.manifest;record.manifest={...manifest,name:'changed registry metadata'};await assert.rejects(registry.verifyObject(record),/pkg-object-changed/);record.manifest=manifest;const index=record.index;record.index=[{...index[0],sha256:'0'.repeat(64)}];await assert.rejects(registry.verifyObject(record),/pkg-object-changed/);record.index=index;await registry.verifyObject(record);
});
test('install is previewed, immutable, idempotent and persists after reopening',async t=>{
 const root=fixture(t),archive=await pack(root),registry=new PackageRegistry(root,options);assert.equal(registry.view().readOnly,false);
 const preview=await registry.preview([archive]);assert.equal(preview.packages[0].duplicate,false);assert.equal(registry.view().records.length,0);
 const result=await registry.install(preview.token);assert.equal(result.ok,true);assert.equal(registry.view().records.length,1);assert.equal(registry.view().records[0].activation,'inactive');
 const reopened=new PackageRegistry(root,options),again=await reopened.preview([archive]);assert.equal(again.packages[0].duplicate,true);assert.equal((await reopened.install(again.token)).duplicate,true);assert.equal(reopened.view().generation,1);
 await reopened.verifyObject(reopened.state.records[0]);
});
test('installed payload checks by path when a file and folder share a name prefix',async t=>{
 const root=fixture(t),archive=await pack(root,{sharedPrefix:true}),registry=new PackageRegistry(root,options);
 await registry.install((await registry.preview([archive])).token);
 const reopened=new PackageRegistry(root,options),record=reopened.state.records[0];
 await reopened.verifyObject(record);
 const duplicate=await reopened.preview([archive]);
 assert.equal((await reopened.install(duplicate.token)).duplicate,true);
 // Changing bytes without changing length must still be caught.
 fs.writeFileSync(path.join(reopened.objectRoot(record.contentHash),'payload','portrait.png'),'other');
 await assert.rejects(reopened.verifyObject(record),{code:'pkg-object-changed',details:{check:'installed-payload'}});
});
test('package diagnostics identify the damaged installed resource within its operation trace',async t=>{
 const {createSystemLogger}=require('../../dist/runtime/platform/system-logger.cjs');
 const root=fixture(t),archive=await pack(root,{sharedPrefix:true}),diagnostics=createSystemLogger({root});
 t.after(()=>diagnostics.close());
 const registry=new PackageRegistry(root,{...options,diagnostics});
 await diagnostics.operation('package','install',async()=>registry.install((await registry.preview([archive])).token));
 const record=registry.state.records[0];fs.writeFileSync(path.join(registry.objectRoot(record.contentHash),'payload','portrait.png'),'other');
 await assert.rejects(diagnostics.operation('package','verify',()=>registry.verifyObject(record)),{code:'pkg-object-changed'});
 const result=await diagnostics.query({code:'package.resource.failed'}),failure=result.events[0];
 assert.equal(failure.details.resource,'payload/portrait.png');assert.equal(failure.packageId,'test.role');assert.equal(failure.error.code,'pkg-object-changed');
 const trace=await diagnostics.query({traceId:failure.traceId});assert.ok(trace.events.some(row=>row.code==='operation.finished'&&row.status==='failed'));
});
test('package import accepts only petpkg file lists and copy uses the verified details',async()=>{
 const {createPackageController}=require('../../dist/runtime/platform/package-controller.cjs');
 const record={contentHash:'sample',locks:[],manifest:{packageId:'sample.role'},diagnostic:{code:'pkg-object-changed'}};
 let copied;
 const controller=createPackageController({
  service:{preview:files=>files,view:()=>({records:[record]})},copyText:text=>{copied=text;}
 });
 for(const paths of [[],['folder'],['file.zip'],['role.petpkg','extras.zip'],[{folder:'legacy'}]]){
  await assert.rejects(controller('preview',{paths}),{code:'pkg-input'});
 }
 const paths=['sample.PETPKG','extras.petpkg'];
 assert.deepEqual(await controller('preview',{paths}),paths);
 const details=await controller('package-details',{hash:record.contentHash});
 assert.deepEqual(JSON.parse(details.text).diagnostic,record.diagnostic);
 await assert.rejects(controller('copy-package-details',{...details,text:'unrelated'}),{code:'pkg-revision-conflict'});
 assert.equal(copied,undefined);
 await controller('copy-package-details',details);
 assert.equal(copied,details.text);
});
test('package import diagnostics track outcomes and copy only bounded structured records',async t=>{
 const root=fixture(t),archive=await pack(root,{sharedPrefix:true}),registry=new PackageRegistry(root,options);
 const {createPackageController}=require('../../dist/runtime/platform/package-controller.cjs');
 let copied;
 const controller=createPackageController({
  service:{preview:files=>registry.preview(files),install:token=>registry.install(token),verify:()=>registry.verifyObject(registry.state.records[0])},
  dialog:{showOpenDialog:async()=>({canceled:true})},window:()=>null,copyText:text=>{copied=text;}
 });
 await controller('select-import-files');
 const plan=await controller('preview',{paths:[archive]});
 await controller('install',{token:plan.token});
 const record=registry.state.records[0];
 fs.writeFileSync(path.join(registry.objectRoot(record.contentHash),'payload','portrait.png'),'other');
 await assert.rejects(controller('verify',{hash:record.contentHash}),{code:'pkg-object-changed'});
 const {entries}=await controller('diagnostic-log');
 assert.deepEqual(entries.map(({command,status})=>[command,status]),[
  ['verify','failed'],['install','succeeded'],['preview','succeeded'],['select-import-files','cancelled']
 ]);
 assert.equal(entries[0].code,'pkg-object-changed');
 assert.equal(entries[0].check,'installed-payload');
 assert.deepEqual(entries[2].packages,[{id:'test.role',version:'1.0.0',duplicate:false}]);
 await controller('copy-diagnostic-log',{text:'renderer text'});
 assert.deepEqual(JSON.parse(copied),entries);
 for(const privateValue of [path.basename(archive),root,plan.token,record.contentHash,'renderer text'])assert.equal(copied.includes(privateValue),false);
 for(let i=0;i<45;i++)await controller('select-import-files');
 assert.equal((await controller('diagnostic-log')).entries.length,40);
});
test('registry view fails closed on a hard-linked SQLite database',async t=>{
 const root=fixture(t),registry=new PackageRegistry(root,options);await registry.mutate(0,()=>{});
 const hard=path.join(root,'registry-hardlink.db');
 fs.linkSync(registry.databaseFile,hard);
 const view=registry.view();
 assert.equal(view.readOnly,true);
 assert.ok(['pkg-filesystem','update-link'].includes(view.error));
});
test('committed registry remains current if publication cleanup fails',async t=>{
 const root=fixture(t),registry=new PackageRegistry(root,options);
 await assert.rejects(registry.mutate(0,()=>{},()=>()=>{throw Error('synthetic cleanup failure');}),/synthetic cleanup failure/);
 assert.equal(registry.state.generation,1);assert.equal(registry.view().generation,1);const reopened=new PackageRegistry(root,options);assert.equal(reopened.view().generation,1);assert.equal(reopened.view().readOnly,false);
 await registry.mutate(1,()=>{});assert.equal(registry.view().generation,2);
});
test('same version changed bytes, publisher takeover and source changes are rejected',async t=>{
 const root=fixture(t),a=await pack(root),registry=new PackageRegistry(root,options);await registry.install((await registry.preview([a])).token);
 const changed=await pack(root,{body:'changed'});
 await assert.rejects(registry.preview([changed]),{code:'pkg-version-conflict',details:{packageId:'test.role',version:'1.0.0'}});
 const publisher=await pack(root,{version:'2.0.0',publisher:'other.author'});await assert.rejects(registry.preview([publisher]),/pkg-publisher-conflict/);
 const newer=await pack(root,{version:'1.1.0'}),p=await registry.preview([newer]);fs.appendFileSync(newer,'changed');await assert.rejects(registry.install(p.token),/pkg-source-changed/);assert.equal(registry.view().records.length,1);
});
test('ten character updates can cross the single metadata file limit without replacing older versions',async t=>{
 const root=fixture(t),registry=new PackageRegistry(root,options);
 const ids=Array.from({length:10},(_,position)=>`test.actor${position}`);
 const batch=version=>Promise.all(ids.map(id=>pack(root,{id,version})));
 const originals=await registry.preview(await batch('1.0.0'));
 await registry.install(originals.token);
 await registry.mutate(registry.state.generation,next=>{
  const available=C.LIMITS.metadata-C.bytes(next).length;
  const file={path:'payload/frame-0000.png',bytes:1024,sha256:'a'.repeat(64)};
  const perRole=Math.floor(available/((C.bytes(file).length)*ids.length));
  for(const record of next.records){
   for(let position=0;position<perRole;position++)record.index.push({...file,path:`payload/frame-${String(position).padStart(4,'0')}.png`});
  }
 });
 assert.ok(C.bytes(registry.state).length<=C.LIMITS.metadata);
 const files=await batch('2.0.0'),updates=await registry.preview(files);
 await registry.install(updates.token);
 const reopened=new PackageRegistry(root,options);
 assert.equal(reopened.view().records.length,20);
 assert.ok(C.bytes(reopened.state).length>C.LIMITS.metadata);
 assert.ok(updates.packages.every(item=>item.installedVersion==='1.0.0'&&item.update&&!item.duplicate));
 assert.ok((await reopened.preview(files)).packages.every(item=>item.duplicate&&!item.update));
 const older=await reopened.preview([await pack(root,{id:ids[0],version:'1.9.0'})]);
 assert.equal(older.packages[0].installedVersion,'2.0.0');
 assert.equal(older.packages[0].update,false);
 await assert.rejects(reopened.mutate(reopened.state.generation,next=>{next.extra='界'.repeat(C.LIMITS.metadata/2);}),/pkg-registry-capacity/);
 assert.equal(reopened.view().records.length,20);
});
test('one import can pin different dependencies for two versions of a character',async t=>{
 const root=fixture(t),registry=new PackageRegistry(root,options),files=[];
 for(const version of ['1.0.0','2.0.0']){
  files.push(await pack(root,{id:'test.actor',version,dependencies:[{packageType:'character',packageId:'test.other',range:version,optional:false}]}));
  files.push(await pack(root,{id:'test.other',version}));
 }
 const plan=await registry.preview(files);
 assert.equal(plan.locks.length,4);
 await registry.install(plan.token);
 const records=registry.view().records;
 assert.equal(records.length,4);
 for(const record of records.filter(item=>item.manifest.packageId==='test.actor')){
  assert.equal(record.locks.length,1);
  assert.equal(record.locks[0].version,record.manifest.version);
 }
});
test('multi-package dependency plan commits together and stale plans cannot commit',async t=>{
 const root=fixture(t),a=await pack(root,{id:'test.a',dependencies:[{packageType:'character',packageId:'test.b',range:'^1.0.0',optional:false}]}),b=await pack(root,{id:'test.b'}),registry=new PackageRegistry(root,options);
 await assert.rejects(registry.preview([a]),/pkg-dependency-missing/);
 const both=await registry.preview([a,b]);assert.equal(both.locks.length,2);await registry.install(both.token);assert.equal(registry.view().records.length,2);
 const other=await pack(root,{id:'test.c'}),p=await registry.preview([other]);await registry.mutate(registry.state.generation,()=>{});await assert.rejects(registry.install(p.token),/pkg-revision-conflict/);
});
for(const phase of ['intent','prepared','generation','committed'])test('restart recovers a crash at '+phase+' without exposing half-installed records',async t=>{
 const root=fixture(t),archive=await pack(root);let once=true;
 const registry=new PackageRegistry(root,{...options,hooks:{phase:async at=>{if(at===phase&&once){once=false;throw C.fault('pkg-test-crash');}}}});
 const preview=await registry.preview([archive]);await assert.rejects(registry.install(preview.token),/pkg-test-crash/);
 const reopened=new PackageRegistry(root,options);assert.equal(reopened.view().readOnly,false);assert.equal(reopened.view().records.length,phase==='committed'?1:0);
 const retry=await reopened.preview([archive]);await reopened.install(retry.token);assert.equal(reopened.view().records.length,1);
 const transactions=path.join(root,'package-manager/sqlite-transactions');for(const dir of fs.readdirSync(transactions)){const result=JSON.parse(fs.readFileSync(path.join(transactions,dir,'result.json')));assert.ok(['committed','aborted'].includes(result.phase));}
});
test('corrupt SQLite registry fails closed and preserves the original file',async t=>{
 const root=fixture(t),archive=await pack(root),registry=new PackageRegistry(root,options);await registry.install((await registry.preview([archive])).token);
 fs.writeFileSync(registry.databaseFile,'broken');
 const reopened=new PackageRegistry(root,options);assert.equal(reopened.view().readOnly,true);assert.equal(fs.readFileSync(registry.databaseFile,'utf8'),'broken');await assert.rejects(reopened.preview([archive]),/pkg-registry-damaged/);
});
test('the development command imports verified v4 objects into the SQLite registry once',async t=>{
 const root=fixture(t),archive=await pack(root),source=new PackageRegistry(root,options);
 await source.install((await source.preview([archive])).token);
 const [record]=source.state.records, key=C.key(record.manifest);
 const target=path.join(root,'migration'),manager=path.join(target,'package-manager'),id=require('node:crypto').randomUUID();
 const generation=C.bytes({...source.state,active:{[key]:record.contentHash}});
 fs.mkdirSync(path.join(manager,'generations'),{recursive:true});
 fs.cpSync(source.objectRoot(record.contentHash),path.join(manager,'objects',record.contentHash),{recursive:true});
 fs.writeFileSync(path.join(target,'platform-profiles.json'),JSON.stringify({format:'pet-platform-profiles',schemaVersion:1,profiles:[]}));
 const pointer=path.join(manager,'registry.json');
 fs.writeFileSync(pointer,C.bytes({format:'pet-package-manager-pointer',id,sha256:C.digest(generation)}));
 fs.writeFileSync(path.join(manager,'generations',id+'.json'),generation);
 const {migratePackageRegistry}=require('../../tools/migrate-profile-to-sqlite.cts');
 assert.deepEqual(new PackageRegistry(target,options).state.records,[]);
 await migratePackageRegistry(target);
 fs.writeFileSync(pointer,'old registry retired');
 const reopened=new PackageRegistry(target,options);
 assert.deepEqual(reopened.state.records,[record]);
 assert.deepEqual(reopened.state.active,{[key]:record.contentHash});
 await assert.rejects(migratePackageRegistry(target),/pkg-revision-conflict/);
 const lifecycle=require('../../dist/runtime/platform/package-lifecycle.cjs').createLifecycle(reopened);
 await lifecycle.uninstall(record.contentHash,reopened.state.generation);
 const after=new PackageRegistry(target,options);
 assert.deepEqual(after.state.active,{});
 assert.deepEqual(after.state.records,[]);
});
test('tampered installed object is rejected before adapter use',async t=>{
 const root=fixture(t),archive=await pack(root),registry=new PackageRegistry(root,options);await registry.install((await registry.preview([archive])).token);
 const record=registry.state.records[0];fs.writeFileSync(path.join(registry.objectRoot(record.contentHash),'payload/character-pack.json'),'changed');await assert.rejects(registry.verifyObject(record),/pkg-object-changed/);
});
test('duplicate and mixed imports reject damaged installed objects without committing or replacing them',async t=>{
 const root=fixture(t),archive=await pack(root),other=await pack(root,{id:'test.other'}),registry=new PackageRegistry(root,options);await registry.install((await registry.preview([archive])).token);
 const record=registry.state.records[0],file=path.join(registry.objectRoot(record.contentHash),'payload/character-pack.json'),original=fs.readFileSync(file),generation=registry.state.generation;fs.writeFileSync(file,'damaged');
 for(const sources of [[archive],[archive,other]]){const preview=await registry.preview(sources);await assert.rejects(registry.install(preview.token),/pkg-object-changed/);assert.equal(fs.readFileSync(file,'utf8'),'damaged');assert.equal(registry.view().generation,generation);assert.equal(registry.view().records.length,1);}
 fs.writeFileSync(file,original);assert.equal((await registry.install((await registry.preview([archive])).token)).duplicate,true);await registry.install((await registry.preview([archive,other])).token);assert.equal(registry.view().records.length,2);
});
