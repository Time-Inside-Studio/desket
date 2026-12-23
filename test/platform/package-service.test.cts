// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createApplicationData}=require('../../dist/runtime/platform/application-data.cjs'),Author=require('../../dist/runtime/platform/package-author.cjs'),Project=require('../../dist/runtime/platform/package-project.cjs'),C=require('../../dist/runtime/platform/package-contract.cjs');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-package-service-'));let service,applicationData;
 t.after(async()=>{await service?.close();applicationData?.close();assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(root,{recursive:true,force:true});});
 const data=path.join(root,'data');applicationData=createApplicationData({root:data,hostVersion:'0.3.0-preview.8',empty:true,settings:{root:data,core:()=>({data:{groups:[],assets:[]},revision:'test'})}});service=applicationData.packageService;
 const image=path.join(root,'image.png');fs.writeFileSync(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
 const role=path.join(root,'role');require('../../tools/create-character-pack.cts').createStaticPack({root:role,image,characterId:'test.companion',name:'测试伙伴'});
 return {root,data,service,role,image};
}
async function installRole(f){await f.service.install((await f.service.preview([{folder:f.role}])).token);}
function appearance(f,id,target){const source=path.join(f.root,'extension-'+id);fs.mkdirSync(source);fs.copyFileSync(f.image,path.join(source,'coat.png'));
 fs.writeFileSync(path.join(source,'character-pack.json'),JSON.stringify({formatVersion:2,packageType:'extension',packageId:id,targetCharacterId:target,packageVersion:'1.0.0',compatibleMajor:1,name:'外套',entrypoints:{appearance:'appearance.json',appearanceRules:'rules.json'}}));
 fs.writeFileSync(path.join(source,'appearance.json'),JSON.stringify({composition:{assets:{coat:{file:'coat.png',x:0,y:0,width:512,height:512,order:10}},poses:{standing:{bodies:{coat:{default:'coat'}}}}}}));fs.writeFileSync(path.join(source,'rules.json'),JSON.stringify({outfitNames:{coat:'外套'}}));return source;
}
test('activating an import switches pinned resources together only after a successful stop',async t=>{
 const f=fixture(t),extension=appearance(f,'test.coat','test.companion');
 const sources=[{folder:f.role},{folder:extension}];
 const initial=await f.service.preview(sources);
 const guard=()=>{};
 await assert.rejects(f.service.activateImport(initial.token,()=>true,guard),{code:'pkg-preview-expired'});
 await f.service.install(initial.token);
 await f.service.activateImport(initial.token,()=>assert.fail('unexpected stop'),guard);
 const original=structuredClone(f.service.registry.state.active);
 for(const {folder} of sources){
  const file=path.join(folder,'character-pack.json'),manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  manifest.packageVersion='1.1.0';
  fs.writeFileSync(file,JSON.stringify(manifest));
 }
 const update=await f.service.preview(sources);
 await f.service.install(update.token);
 await assert.rejects(f.service.activateImport(initial.token,()=>true,guard),{code:'pkg-preview-expired'});
 assert.ok((await f.service.activateImport(update.token,()=>false,guard)).cancelled);
 await assert.rejects(f.service.activateImport(update.token,()=>{throw Error('save failed');},guard),/save failed/);
 assert.deepEqual(f.service.registry.state.active,original);
 const result=await f.service.activateImport(update.token,()=>true,guard);
 assert.deepEqual(result.characters,[{characterId:'test.companion',version:'1.1.0'}]);
 for(const item of update.packages)assert.equal(f.service.registry.state.active[C.key(item.manifest)],item.contentHash);
 await f.service.activateImport(update.token,()=>assert.fail('already enabled'),guard);
});
test('enabling a legacy extension validates its target before saving the preference',async t=>{
 const f=fixture(t),Legacy=require('../../dist/runtime/character-library.cjs').CharacterLibrary,old=new Legacy(f.data,{builtinRoot:null});old.install(old.preview(f.role).token);
 const source=appearance(f,'test.coat','test.companion');old.install(old.preview(source).token);old.select('test.companion','1.0.0');old.enable('test.coat',false);
 const other=path.join(f.root,'other-role');require('../../tools/create-character-pack.cts').createStaticPack({root:other,image:f.image,characterId:'test.other',name:'其他角色'});old.install(old.preview(other).token);old.select('test.other','1.0.0');
 const roleFile=path.join(old.versionRoot('test.companion','1.0.0'),'appearance.json'),original=fs.readFileSync(roleFile),data=JSON.parse(original);data.composition.assets['test.coat.coat']=structuredClone(data.composition.assets.body);fs.writeFileSync(roleFile,JSON.stringify(data));
 const library=f.service.library;await library.enable('test.coat',false);const prefBefore=fs.readFileSync(library.selectionFile),legacyBefore=fs.readFileSync(old.file),conflicted=fs.readFileSync(roleFile);await assert.rejects(library.enable('test.coat',true),/扩展素材.*标识.*冲突/);
 assert.deepEqual(fs.readFileSync(library.selectionFile),prefBefore);assert.deepEqual(fs.readFileSync(old.file),legacyBefore);assert.deepEqual(fs.readFileSync(roleFile),conflicted);assert.equal(library.registry.packages['test.coat'].enabled,false);
 fs.writeFileSync(roleFile,original);await library.enable('test.coat',true);assert.ok(library.resolve('test.companion','1.0.0').read('appearance').composition.assets['test.coat.coat']);const reopened=new(require('../../dist/runtime/platform/package-library.cjs').ManagedCharacterLibrary)(f.data,{builtinRoot:null},f.service.registry);assert.equal(reopened.registry.packages['test.coat'].enabled,true);
});
test('a same-ID role and appearance extension cannot corrupt the managed character library',async t=>{
 const f=fixture(t);await installRole(f);const source=appearance(f,'test.companion','test.companion'),generation=f.service.registry.state.generation;
 await assert.rejects(async()=>{const preview=await f.service.preview([{folder:source}]);await f.service.install(preview.token);},/pkg-type-conflict/);
 assert.equal(f.service.registry.state.generation,generation);assert.equal(f.service.registry.state.records.length,1);assert.ok(f.service.library.view().items.some(r=>r.characterId==='test.companion'));
});
test('same-ID role and appearance conflict is rejected in a single transaction',async t=>{
 const f=fixture(t),source=appearance(f,'test.companion','test.companion'),generation=f.service.registry.state.generation;
 await assert.rejects(async()=>{const preview=await f.service.preview([{folder:f.role},{folder:source}]);await f.service.install(preview.token);},/pkg-type-conflict/);
 assert.equal(f.service.registry.state.generation,generation);assert.equal(f.service.registry.state.records.length,0);assert.equal(f.service.library.view().items.length,0);
});
test('a role cannot replace an existing same-ID appearance extension',async t=>{
 const f=fixture(t);await installRole(f);const source=appearance(f,'test.other','test.companion');await f.service.install((await f.service.preview([{folder:source}])).token);
 const role=path.join(f.root,'other-role');require('../../tools/create-character-pack.cts').createStaticPack({root:role,image:f.image,characterId:'test.other',name:'另一个伙伴'});const generation=f.service.registry.state.generation;
 await assert.rejects(async()=>{const preview=await f.service.preview([{folder:role}]);await f.service.install(preview.token);},/pkg-type-conflict/);
 assert.equal(f.service.registry.state.generation,generation);assert.equal(f.service.registry.state.records.length,2);assert.ok(f.service.library.view().items.some(r=>r.characterId==='test.companion'));
});
test('same-ID media does not shadow a legacy role or its migration',async t=>{
 const f=fixture(t),Legacy=require('../../dist/runtime/character-library.cjs').CharacterLibrary,old=new Legacy(f.data,{builtinRoot:null});old.install(old.preview(f.role).token);
 const source=path.join(f.root,'same-id-media');fs.mkdirSync(source);fs.copyFileSync(f.image,path.join(source,'scene.png'));
 const manifest={packageType:'asset-extension',packageId:'test.companion',publisherId:'local.content',version:'1.0.0',name:'同名场景',host:'*',license:'MIT',dependencies:[],contentKind:'media',target:{characterId:'test.companion'}};
 await f.service.install((await f.service.preview([{folder:source,manifest}])).token);assert.ok(f.service.library.view().items.some(r=>r.characterId==='test.companion'));assert.equal(f.service.view().legacy.find(r=>r.packageId==='test.companion').migrated,false);
 const external=await f.service.library.externalCandidates();assert.ok(external.some(r=>r.manifest.packageType==='character'&&r.manifest.packageId==='test.companion'));
 await f.service.migrate('test.companion','1.0.0');assert.equal(f.service.library.base('test.companion','1.0.0').manifest.characterId,'test.companion');assert.equal(f.service.view().legacy.find(r=>r.packageId==='test.companion').migrated,true);
 const records=f.service.registry.state.records.filter(r=>r.manifest.packageId==='test.companion');assert.equal(records.length,2);const media=records.find(r=>r.manifest.contentKind==='media');await f.service.activate(media.contentHash,f.service.registry.state.generation);
 const asset=f.service.content.available('test.companion').find(r=>r.contentHash===media.contentHash);assert.ok(asset);const url=f.service.content.choice('test.companion',asset.id+'|scene.png').url;assert.deepEqual(fs.readFileSync(f.service.content.file('test.companion',url)),fs.readFileSync(f.image));
});
test('garbage collection proves current references and preserves private data for reinstall',async t=>{
 const f=fixture(t);await installRole(f);const registry=f.service.registry,record=registry.state.records[0],privateDir=path.join(registry.root,'plugin-data','retained');fs.mkdirSync(privateDir,{recursive:true});fs.writeFileSync(path.join(privateDir,'data.json'),'{}');
 const used=await registry.garbageCollect(registry.state.generation);assert.equal(used.items.length,0);await f.service.uninstall(record.contentHash,registry.state.generation);
 const preview=await registry.garbageCollect(registry.state.generation);assert.equal(preview.items.length,1);await assert.rejects(registry.garbageCollect(registry.state.generation,{preview:false,expected:[]}),/pkg-gc-plan-changed/);
 await registry.garbageCollect(registry.state.generation,{preview:false,expected:preview.items});assert.equal(fs.existsSync(registry.objectRoot(record.contentHash)),false);assert.equal(fs.existsSync(path.join(privateDir,'data.json')),true);await installRole(f);assert.equal(registry.state.records.length,1);
});
test('configuration snapshots carry only immutable identities and require local installation and grants',async t=>{
 const f=fixture(t);await installRole(f);const record=f.service.registry.state.records[0];await f.service.activate(record.contentHash,f.service.registry.state.generation);const snapshot=f.service.snapshot();assert.equal(JSON.stringify(snapshot).includes(f.root),false);assert.deepEqual(Object.keys(snapshot).sort(),['format','packages','version']);
 await f.service.deactivate(record.contentHash,f.service.registry.state.generation);assert.equal(f.service.restorePreview(snapshot).actions.length,1);await f.service.uninstall(record.contentHash,f.service.registry.state.generation);assert.equal(f.service.restorePreview(snapshot).missing.length,1);assert.throws(()=>f.service.restorePreview({...snapshot,grants:[]}),/pkg-snapshot/);
});
test('legacy migration retains source registry and rejects changed bytes under the same version',async t=>{
 const f=fixture(t),Legacy=require('../../dist/runtime/character-library.cjs').CharacterLibrary,old=new Legacy(f.data,{builtinRoot:null});old.install(old.preview(f.role).token);const original=fs.readFileSync(old.file);assert.equal(f.service.view().legacy[0].migrated,false);
 const changed=path.join(f.root,'changed');fs.cpSync(f.role,changed,{recursive:true});fs.appendFileSync(path.join(changed,'body.png'),'changed');await assert.rejects(f.service.preview([{folder:changed}]),/pkg-legacy-version-conflict/);
 await f.service.migrate('test.companion','1.0.0');assert.deepEqual(fs.readFileSync(old.file),original);assert.equal(f.service.view().legacy[0].migrated,true);assert.equal(fs.readdirSync(path.join(f.service.registry.root,'migration-backups')).length,1);
});
test('legacy media migration keeps original references and indexes while using immutable managed bytes',async t=>{
 const f=fixture(t);await installRole(f);const id=require('node:crypto').randomUUID(),source=path.join(f.data,'platform-assets',id);fs.mkdirSync(source,{recursive:true});fs.copyFileSync(f.image,path.join(source,'image.png'));
 const inspected=require('../../dist/runtime/platform/content-library.cjs').inspect(source),asset={id,name:'旧场景',scope:'role',characterId:'test.companion',kind:'image',files:inspected.files,count:1},core={groups:[],assets:[asset]},original=C.canonical(core);f.service.settings={root:f.data,core:()=>({data:core,revision:'test'})};
 const reference=id+'|image.png',url='desket-asset://content/'+id+'/image.png';assert.equal(f.service.content.file('test.companion',url),path.join(source,'image.png'));
 await f.service.migrateMedia(id);assert.equal(C.canonical(core),original);const record=f.service.registry.state.records.find(r=>r.legacyMediaId===id);assert.ok(record);assert.equal(f.service.view().legacyMedia[0].migrated,true);
 assert.equal(f.service.content.available('test.companion').filter(a=>a.id===id).length,1);assert.equal(f.service.content.choice('test.companion',reference).url,url);assert.equal(f.service.content.file('test.companion',url),path.join(f.service.registry.objectRoot(record.contentHash),'payload/image.png'));
 fs.appendFileSync(path.join(source,'image.png'),'changed old copy');assert.deepEqual(fs.readFileSync(f.service.content.file('test.companion',url)),fs.readFileSync(f.image));fs.copyFileSync(f.image,path.join(source,'image.png'));
 await f.service.deactivate(record.contentHash,f.service.registry.state.generation);assert.equal(f.service.content.file('test.companion',url),path.join(source,'image.png'));await f.service.uninstall(record.contentHash,f.service.registry.state.generation);assert.equal(C.canonical(core),original);assert.equal(fs.existsSync(path.join(source,'image.png')),true);
});
test('legacy media migration binds its identity to the media package when a same-ID role exists',async t=>{
 const f=fixture(t);await installRole(f);const id=require('node:crypto').randomUUID(),packageId='local.media.'+id.replaceAll('-',''),role=path.join(f.root,'media-named-role');require('../../tools/create-character-pack.cts').createStaticPack({root:role,image:f.image,characterId:packageId,name:'同名角色'});await f.service.install((await f.service.preview([{folder:role}])).token);
 const source=path.join(f.data,'platform-assets',id);fs.mkdirSync(source,{recursive:true});fs.copyFileSync(f.image,path.join(source,'image.png'));const asset={id,name:'旧场景',scope:'role',characterId:'test.companion',kind:'image',files:require('../../dist/runtime/platform/content-library.cjs').inspect(source).files,count:1},core={groups:[],assets:[asset]};f.service.settings={root:f.data,core:()=>({data:core,revision:'test'})};
 await f.service.migrateMedia(id);const records=f.service.registry.state.records.filter(r=>r.manifest.packageId===packageId),roleRecord=records.find(r=>r.manifest.packageType==='character'),media=records.find(r=>r.manifest.contentKind==='media');assert.equal(records.length,2);assert.equal(roleRecord.legacyMediaId,undefined);assert.equal(media.legacyMediaId,id);assert.equal(f.service.registry.state.active[C.key(media.manifest)],media.contentHash);assert.deepEqual(fs.readFileSync(f.service.content.file('test.companion','desket-asset://content/'+id+'/image.png')),fs.readFileSync(f.image));
});
test('legacy extensions resolve exact dependencies and migration remaps locks without rewriting the old library',async t=>{
 const f=fixture(t),Legacy=require('../../dist/runtime/character-library.cjs').CharacterLibrary,old=new Legacy(f.data,{builtinRoot:null});old.install(old.preview(f.role).token);
 const extension=path.join(f.root,'extension');fs.mkdirSync(extension);fs.copyFileSync(f.image,path.join(extension,'coat.png'));
 fs.writeFileSync(path.join(extension,'character-pack.json'),JSON.stringify({formatVersion:2,packageType:'extension',packageId:'test.coat',targetCharacterId:'test.companion',packageVersion:'1.0.0',compatibleMajor:1,name:'测试外套',entrypoints:{appearance:'appearance.json',appearanceRules:'rules.json'}}));
 fs.writeFileSync(path.join(extension,'appearance.json'),JSON.stringify({composition:{assets:{coat:{file:'coat.png',x:0,y:0,width:512,height:512,order:10}},poses:{standing:{bodies:{coat:{default:'coat'}}}}}}));
 fs.writeFileSync(path.join(extension,'rules.json'),JSON.stringify({outfitNames:{coat:'外套'}}));old.install(old.preview(extension).token);const original=fs.readFileSync(old.file);
 const candidates=await f.service.library.externalCandidates(),candidate=candidates.find(r=>r.manifest.packageId==='test.coat');assert.ok(candidate.identityIndex.some(row=>row.path==='payload/coat.png'));assert.equal(candidate.manifest.target.compatibleMajor,1);
 const source=path.join(f.root,'consumer');fs.mkdirSync(source);fs.copyFileSync(f.image,path.join(source,'scene.png'));
 const manifest={packageType:'asset-extension',packageId:'test.consumer',publisherId:'local.content',version:'1.0.0',name:'扩展依赖示例',license:'MIT',host:'*',contentKind:'media',target:{characterId:'test.companion'},dependencies:[{packageType:'asset-extension',packageId:'test.coat',range:'1.0.0',optional:false}]};
 let preview=await f.service.preview([{folder:source,manifest}]);fs.appendFileSync(path.join(old.versionRoot('test.coat','1.0.0'),'coat.png'),'changed');await assert.rejects(f.service.install(preview.token),/pkg-dependency-changed/);fs.copyFileSync(f.image,path.join(old.versionRoot('test.coat','1.0.0'),'coat.png'));
 preview=await f.service.preview([{folder:source,manifest}]);await f.service.install(preview.token);const consumer=()=>f.service.registry.state.records.find(r=>r.manifest.packageId==='test.consumer');assert.ok(consumer().locks.some(l=>l.sha256===candidate.contentHash));
 await f.service.migrate('test.coat','1.0.0');const managed=f.service.registry.state.records.find(r=>r.manifest.packageId==='test.coat');assert.ok(consumer().locks.some(l=>l.sha256===managed.contentHash));assert.ok(!consumer().locks.some(l=>l.sha256===candidate.contentHash));assert.deepEqual(fs.readFileSync(old.file),original);
 assert.ok(!(await f.service.library.externalCandidates()).some(r=>r.manifest.packageId==='test.coat'));await assert.rejects(f.service.uninstall(managed.contentHash,f.service.registry.state.generation),/pkg-required-by-installed/);
});
test('media upgrades retain exact saved scene and music references and prevent removal until references are cleared',async t=>{
 const f=fixture(t);await installRole(f);
 const settings=new(require('../../dist/runtime/platform/settings-repository.cjs').SettingsRepository)(f.data,{library:f.service.library,safeStorage:{}});f.service.settings=settings;
 const source=path.join(f.root,'media');fs.mkdirSync(source);fs.copyFileSync(f.image,path.join(source,'scene.png'));fs.writeFileSync(path.join(source,'music.ogg'),'synthetic-music');
 const input={scope:'role',characterId:'test.companion',version:'1.0.0',name:'升级素材',packageId:'test.media'};
 await f.service.content.install((await f.service.content.preview(source,{...input,packageVersion:'1.0.0'})).token);const first=f.service.registry.state.records.find(r=>r.manifest.packageId==='test.media'),id='managed.'+first.contentHash;
 const location=settings.profiles.ensurePrimary('test.companion'),file=path.join(location.dataRoot,'profile-settings.json');fs.mkdirSync(location.dataRoot,{recursive:true});const meta={content:{scenes:{home:id+'|scene.png'},music:id+'|music.ogg'}};fs.writeFileSync(file,JSON.stringify(meta));
 fs.appendFileSync(path.join(source,'scene.png'),'new version');await f.service.content.install((await f.service.content.preview(source,{...input,packageVersion:'1.1.0'})).token);
 const second=f.service.registry.state.records.find(r=>r.manifest.packageId==='test.media'&&r.manifest.version==='1.1.0');assert.equal(f.service.content.view().items.filter(a=>a.managed).length,1);assert.equal(f.service.content.choice('test.companion',id+'|music.ogg').kind,'music');
 const url=f.service.content.choice('test.companion',id+'|scene.png').url;assert.deepEqual(fs.readFileSync(f.service.content.file('test.companion',url)),fs.readFileSync(f.image));assert.throws(()=>f.service.content.file('test.other',url),/pkg-asset-target/);
 await assert.rejects(f.service.uninstall(first.contentHash,f.service.registry.state.generation),/pkg-resource-referenced/);await assert.rejects(f.service.deactivate(second.contentHash,f.service.registry.state.generation),/pkg-resource-referenced/);assert.deepEqual(JSON.parse(fs.readFileSync(file)),meta);
 meta.content.scenes={};fs.writeFileSync(file,JSON.stringify(meta));await assert.rejects(f.service.uninstall(first.contentHash,f.service.registry.state.generation),/pkg-resource-referenced/);
 meta.content.music=null;fs.writeFileSync(file,JSON.stringify(meta));await f.service.uninstall(first.contentHash,f.service.registry.state.generation);await f.service.deactivate(second.contentHash,f.service.registry.state.generation);assert.equal(f.service.content.available('test.companion').some(a=>a.managed),false);
});
test('media migration rejects changed old bytes and group resources remain occupied by running members',async t=>{
 const f=fixture(t);await installRole(f);const id=require('node:crypto').randomUUID(),source=path.join(f.data,'platform-assets',id);fs.mkdirSync(source,{recursive:true});fs.copyFileSync(f.image,path.join(source,'image.png'));
 const asset={id,name:'旧分组素材',scope:'group',groupId:'ungrouped',files:require('../../dist/runtime/platform/content-library.cjs').inspect(source).files};f.service.settings={root:f.data,core:()=>({data:{groups:[],assets:[asset]},revision:'test'})};f.service.runtimeView=()=>({instances:[{instanceId:'running',characterId:'test.companion',leaseHeld:true,phase:'running'}]});
 await assert.rejects(f.service.migrateMedia(id),/pkg-in-use/);f.service.runtimeView=()=>({instances:[]});fs.appendFileSync(path.join(source,'image.png'),'changed');await assert.rejects(f.service.migrateMedia(id),/pkg-legacy-media-changed/);assert.equal(f.service.registry.state.records.length,1);
});
test('service exposes installed states and enforces actual role usage during mutations',async t=>{const f=fixture(t);await installRole(f);const r=f.service.view().records[0];assert.equal(r.activation,'inactive');f.service.runtimeView=()=>({instances:[{instanceId:'role-1',characterId:'test.companion',version:'1.0.0',leaseHeld:true,phase:'running'}]});await assert.rejects(f.service.activate(r.contentHash,f.service.registry.state.generation),/pkg-in-use/);f.service.runtimeView=()=>({instances:[]});await f.service.activate(r.contentHash,f.service.registry.state.generation);assert.equal(f.service.view().records[0].activation,'active');});
test('failed immutable verification is visible and an explicit recheck clears it after exact restoration',async t=>{
 const f=fixture(t);await installRole(f);const record=f.service.registry.state.records[0],file=path.join(f.service.registry.objectRoot(record.contentHash),'payload/body.png'),original=fs.readFileSync(file);fs.appendFileSync(file,'tampered');await assert.rejects(f.service.verify(record.contentHash),/pkg-object-changed/);
 assert.equal(f.service.view().records[0].availability,'verification-failed');assert.equal(f.service.view().records[0].diagnostic.code,'pkg-object-changed');fs.writeFileSync(file,original);await f.service.verify(record.contentHash);assert.equal(f.service.view().records[0].availability,'ready');
});
test('resource manifests keep application updates outside the content package protocol',()=>{
 const example=require('../../docs/package-examples/character/manifest.json');
 const manifest={...example,packageFormatVersion:4,fileIndex:{path:'files.json',sha256:'a'.repeat(64)}};
 assert.equal(C.manifest(manifest).packageType,'character');
 assert.throws(()=>C.manifest({...manifest,packageType:'engine-update'}),/pkg-manifest/);
});
test('standalone themes mount checked resource paths and replace previous scope owner',async t=>{
 const f=fixture(t);await installRole(f);
 for(const id of ['test.theme-a','test.theme-b']){const source=path.join(f.root,id);fs.mkdirSync(source);fs.copyFileSync(f.image,path.join(source,'image.png'));
 const theme={format:'pet-ui-theme',version:1,hostVersion:1,id,name:id,credit:'测试作者',scope:{characterId:'test.companion'},tokens:{accent:'#bc752c'},assets:{art:{file:'image.png',kind:'image',sha256:C.digest(fs.readFileSync(f.image))}},components:{button:'default',card:'default',surface:'default'},runtime:{component:'Image',asset:'art'}};fs.writeFileSync(path.join(source,'theme.json'),JSON.stringify(theme));
 const manifest={packageType:'asset-extension',packageId:id,publisherId:'test.author',version:'1.0.0',name:id,host:'*',license:'MIT',dependencies:[],contentKind:'theme',contentManifest:'payload/theme.json',target:{characterId:'test.companion'}};
 const archive=path.join(f.root,id+'.petpkg');await Author.pack({source,manifest,output:archive});await f.service.install((await f.service.preview([archive])).token);const r=f.service.registry.state.records.find(r=>r.manifest.packageId===id);await f.service.activate(r.contentHash,f.service.registry.state.generation);
 const result=require('../../dist/runtime/platform/ui-theme.cjs').resolve(f.service.library,{characterId:'test.companion',version:'1.0.0'});assert.equal(result.theme.id,id);assert.match(result.theme.resources.art,/^data:image\/png/);
 }assert.equal(f.service.view().records.filter(r=>r.manifest.contentKind==='theme'&&r.activation==='active').length,1);
});
test('GUI controller and CLI share author and archive backend without returning source paths',async t=>{
 const f=fixture(t),source=path.join(f.root,'source');fs.mkdirSync(source);fs.copyFileSync(f.image,path.join(source,'background.png'));
 const manifest={packageType:'asset-extension',packageId:'test.media',publisherId:'test.author',name:'测试媒体',version:'1.0.0',license:'MIT',host:'*',dependencies:[],contentKind:'media',target:{groupId:'ungrouped'}},project=path.join(f.root,'project.json');fs.writeFileSync(project,JSON.stringify({format:'pet-package-manager-project',version:1,source:'source',manifest}));
 const archive=path.join(f.root,'out.petpkg');const controller=require('../../dist/runtime/platform/package-controller.cjs').createPackageController({service:f.service,window:()=>null,dialog:{showOpenDialog:async()=>({filePaths:[project]}),showSaveDialog:async()=>({filePath:archive})}});
 const opened=await controller('author-project'),checked=await controller('author-check',{token:opened.token,manifest:opened.manifest});assert.equal(checked.files,1);assert.equal(JSON.stringify(opened).includes(f.root),false);
 await controller('author-pack',{token:opened.token,manifest:opened.manifest});const verified=await require('../../tools/manage-packages.cts').run(['verify','--archive='+archive]);assert.equal(verified.manifest.packageId,'test.media');
 const unconfirmed = await controller('preview',{paths:[archive]});
 await assert.rejects(controller('install', {token: unconfirmed.token}), /pkg-review-required/);
 const {token} = await controller('preview',{paths:[archive]});
 const {approval} = await controller('review-install',{token});
 await controller('install',{token, approval});
 const summary=await controller('view');assert.equal(summary.records.length,1);
 assert.equal('index' in summary.records[0],false);assert.equal(f.service.registry.state.records[0].index.length,1);
 await assert.rejects(controller('author-check',{token:'wrong',manifest}),/pkg-selection-expired/);assert.equal((await Project.check(Project.project(project))).files,1);
});
