// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs');
const {ManagedCharacterLibrary,ManagedContentLibrary}=require('../../dist/runtime/platform/package-library.cjs');
const {createLifecycle}=require('../../dist/runtime/platform/package-lifecycle.cjs');
const {SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-managed-library-'));t.after(()=>{assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(root,{recursive:true,force:true});});
 const image=path.join(root,'image.png');fs.writeFileSync(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
 const role=path.join(root,'role');require('../../tools/create-character-pack.cts').createStaticPack({root:role,image,name:'测试伙伴',characterId:'test.companion'});
 const data=path.join(root,'data'),manager=new PackageRegistry(data,{hostVersion:'0.3.0-preview.8'}),library=new ManagedCharacterLibrary(data,{builtinRoot:null},manager);
 manager.available=()=>library.externalCandidates();manager.validateContent=(...args)=>library.validateManaged(...args);
 return {root,image,role,data,manager,library};
}
test('legacy folder imports through registry, resolves real role resources and preserves selection on restart',async t=>{
 const f=fixture(t),before=fs.readFileSync(path.join(f.role,'character-pack.json'));
 const p=await f.library.preview(f.role);assert.equal(p.info.characterId,'test.companion');await f.library.install(p.token);
 assert.equal(f.library.view().items.length,1);f.library.select('test.companion','1.0.0');assert.equal(f.library.selected().manifest.characterId,'test.companion');
 assert.deepEqual(fs.readFileSync(path.join(f.role,'character-pack.json')),before);assert.equal(fs.existsSync(path.join(f.data,'character-library/registry.json')),false);
 const m=new PackageRegistry(f.data,{hostVersion:'0.3.0-preview.8'}),again=new ManagedCharacterLibrary(f.data,{builtinRoot:null},m);assert.equal(again.selected().manifest.characterId,'test.companion');
 const duplicate=await again.preview(f.role);assert.equal(duplicate.duplicate,true);assert.equal((await again.install(duplicate.token)).duplicate,true);
});
test('media binds to installed role, uses checked content protocol and can be deactivated and uninstalled',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);
 const settings=new SettingsRepository(f.data,{library:f.library,safeStorage:{}}),content=new ManagedContentLibrary({settings,library:f.library},f.manager),media=path.join(f.root,'media');fs.mkdirSync(media);fs.copyFileSync(f.image,path.join(media,'scene.png'));
 const p=await content.preview(media,{scope:'role',characterId:'test.companion',version:'1.0.0',name:'背景'});await content.install(p.token);
 const asset=content.view().items.find(a=>a.managed);assert.ok(asset);const choice=content.choice('test.companion',asset.id+'|scene.png');assert.ok(fs.existsSync(content.file('test.companion',choice.url)));
 assert.throws(()=>content.file('test.other',choice.url));
 const record=f.manager.state.records.find(r=>r.manifest.contentKind==='media'),life=createLifecycle(f.manager);await life.deactivate(record.contentHash,f.manager.state.generation);assert.equal(content.view().items.some(a=>a.managed),false);
 const result=await life.uninstall(record.contentHash,f.manager.state.generation);assert.equal(result.dataRetained,true);assert.equal(f.manager.state.records.length,1);
});
test('active usage and reverse dependencies block unsafe package removal',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);const role=f.manager.state.records[0],life=createLifecycle(f.manager);
 f.manager.inUse=()=>[{instanceId:'live'}];await assert.rejects(life.uninstall(role.contentHash,f.manager.state.generation),/pkg-in-use/);f.manager.inUse=()=>[];
 const settings=new SettingsRepository(f.data,{library:f.library,safeStorage:{}}),content=new ManagedContentLibrary({settings,library:f.library},f.manager),media=path.join(f.root,'media');fs.mkdirSync(media);fs.copyFileSync(f.image,path.join(media,'scene.png'));
 await content.install((await content.preview(media,{scope:'role',characterId:'test.companion',version:'1.0.0',name:'背景'})).token);
 await assert.rejects(life.uninstall(role.contentHash,f.manager.state.generation),/pkg-required-by-installed/);
});
test('listing and portrait reads verify only displayed resources and preserve the full summary',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);
 const id='test.companion',version='1.0.0',root=f.library.versionRoot(id,version);
 const expected=new (require('../../dist/runtime/character-pack.cjs').CharacterPack)(root).summary();
 const cold=new ManagedCharacterLibrary(f.data,{builtinRoot:null},f.manager);
 fs.writeFileSync(path.join(root,'appearance.json'),'changed');
 assert.deepEqual(cold.view().items,[{...expected,version,builtin:false,current:true}]);
 assert.deepEqual(cold.portrait(id,version,2048).data,fs.readFileSync(f.image));
 assert.equal(cold.portrait(id,version,1),null);
 assert.throws(()=>cold.resolve(id,version),/pkg-object-changed/);
 fs.writeFileSync(path.join(root,'body.png'),'changed');
 assert.throws(()=>cold.portrait(id,version,2048),/pkg-object-changed/);
});
test('managed summary refuses altered metadata and invalidates cached profile features',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);
 const root=f.library.versionRoot('test.companion','1.0.0');
 assert.equal(f.library.view().items.length,1);
 for(const name of ['profile.json','character-pack.json']){
  const file=path.join(root,name),original=fs.readFileSync(file);
  fs.writeFileSync(file,'{}');
  const view=f.library.view();
  assert.equal(view.items.length,0);
  assert.match(view.errors[0].error,/pkg-object-changed/);
  fs.writeFileSync(file,original);
  assert.equal(f.library.view().items.length,1);
 }
});
test('installed role payload tampering fails before role startup',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);const record=f.manager.state.records[0];f.library.resolve('test.companion','1.0.0');fs.writeFileSync(path.join(f.manager.objectRoot(record.contentHash),'payload/body.png'),'changed');assert.throws(()=>f.library.resolve('test.companion','1.0.0'),/pkg-object-changed/);
});
test('invalid content identity never commits a usable role',async t=>{
 const f=fixture(t);const original=f.manager.validateContent;f.manager.validateContent=async()=>{throw Error('invalid-content');};const p=await f.library.preview(f.role);await assert.rejects(f.library.install(p.token),/invalid-content/);assert.equal(f.manager.view().records.length,0);f.manager.validateContent=original;
});

test('profile-only read verifies managed payload integrity',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);const record=f.manager.state.records[0],original=f.library.readProfile('test.companion','1.0.0');original.name='mutated';assert.notEqual(f.library.readProfile('test.companion','1.0.0').name,'mutated');fs.writeFileSync(path.join(f.manager.objectRoot(record.contentHash),'payload/body.png'),'changed');assert.throws(()=>f.library.readProfile('test.companion','1.0.0'),/pkg-object-changed/);
});

test('scoped role reads and batch saves reuse indexed package data and commit once',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);
 const repo=new SettingsRepository(f.data,{library:f.library}),id='test.companion',version='1.0.0';
 const first=repo.role(id,version,'desktop'),file=path.join(f.data,'characters',id,'profile-settings.json');
 const initial=fs.readFileSync(file);
 f.library.check=()=>assert.fail('scoped settings must not traverse the package');
 f.library.view=()=>assert.fail('scoped settings must not scan the role library');
 repo.roleWorldbook=()=>assert.fail('desktop and persona do not need a worldbook');
 assert.equal(repo.role(id,version,'desktop').effective.height,390);
 assert.equal(repo.role(id,version,'persona').meta.character.address,'');
 const input={characterId:id,version,profileId:first.profileId,revision:first.revision,platformRevision:first.platformRevision};
 const changes={character:{character:{address:'朋友'}},behavior:{autoSleep:false}};
 assert.throws(()=>repo.saveRole({...input,changes:{...changes,behavior:{autoSleep:55}}}),/无效/);
 assert.deepEqual(fs.readFileSync(file),initial);
 assert.equal(fs.existsSync(file+'.bak'),false);
 const saved=repo.saveRole({...input,changes});
 assert.equal(saved.meta.character.address,'朋友');assert.equal(saved.meta.behavior.autoSleep,false);
 assert.deepEqual(fs.readFileSync(file+'.bak'),initial);
 assert.throws(()=>repo.saveRole({...input,changes}),/重新载入/);
 const unchanged=repo.saveRole({...input,revision:saved.revision,changes}, {},()=>assert.fail('unchanged settings must not be written'));
 assert.equal(unchanged.revision,saved.revision);
});
