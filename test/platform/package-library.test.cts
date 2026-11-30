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
test('installed role payload tampering fails before role startup',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);const record=f.manager.state.records[0];f.library.resolve('test.companion','1.0.0');fs.writeFileSync(path.join(f.manager.objectRoot(record.contentHash),'payload/body.png'),'changed');assert.throws(()=>f.library.resolve('test.companion','1.0.0'),/pkg-object-changed/);
});
test('invalid content identity never commits a usable role',async t=>{
 const f=fixture(t);const original=f.manager.validateContent;f.manager.validateContent=async()=>{throw Error('invalid-content');};const p=await f.library.preview(f.role);await assert.rejects(f.library.install(p.token),/invalid-content/);assert.equal(f.manager.view().records.length,0);f.manager.validateContent=original;
});

test('profile-only read verifies managed payload integrity',async t=>{
 const f=fixture(t);await f.library.install((await f.library.preview(f.role)).token);const record=f.manager.state.records[0],original=f.library.readProfile('test.companion','1.0.0');original.name='mutated';assert.notEqual(f.library.readProfile('test.companion','1.0.0').name,'mutated');fs.writeFileSync(path.join(f.manager.objectRoot(record.contentHash),'payload/body.png'),'changed');assert.throws(()=>f.library.readProfile('test.companion','1.0.0'),/pkg-object-changed/);
});
