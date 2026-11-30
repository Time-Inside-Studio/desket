// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {resolveProfilesOffThread}=require('../../dist/runtime/platform/generic-interaction/profile-worker-client.cjs');
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-profile-worker-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const img=path.join(root,'image.png');fs.writeFileSync(img,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
 const data=path.join(root,'data'),library=new(require('../../dist/runtime/character-library.cjs').CharacterLibrary)(data,{builtinRoot:null}),participants=[];
 for(const [id,name] of [['test.alpha','甲'],['test.beta','乙']]){const folder=path.join(root,id);require('../../tools/create-character-pack.cts').createStaticPack({root:folder,image:img,name,characterId:id});library.install(library.preview(folder).token);participants.push({id:'runtime-'+id,characterId:id,version:'1.0.0'});}
 const settings={revision:'revision-1',data:{characterGroups:{'test.alpha':'group.one','test.beta':'group.one'}}};return {root:data,library,participants,settings,builtinRoot:null};
}
test('worker resolves the same production profiles without blocking the main event loop',async t=>{
 const f=fixture(t),settings={core:()=>f.settings,liveRoles:new Map(f.participants.map(p=>[p.id,p]))};settings.series=new(require('../../dist/runtime/platform/series-index.cjs').SeriesIndex)({settings,library:f.library,content:{groupFor:id=>f.settings.data.characterGroups[id]||'ungrouped'}});
 const expected=require('../../dist/runtime/platform/generic-interaction/production-context.cjs').profiles({settings,library:f.library,participants:f.participants});let timerRan=false,finished=false;
 const pending=resolveProfilesOffThread(f).then(value=>{finished=true;return value;});await new Promise(resolve=>setImmediate(()=>{timerRan=!finished;resolve();}));const result=await pending;
 assert.equal(timerRan,true);assert.equal(result.revision,f.settings.revision);assert.equal(result.generation,0);assert.deepEqual(result.selected,f.participants.map(p=>p.id));assert.deepEqual(result.profiles,expected);
});
test('worker cancellation rejects immediately and discards its eventual result',async t=>{
 const f=fixture(t),controller=new AbortController(),pending=resolveProfilesOffThread({...f,signal:controller.signal});controller.abort();await assert.rejects(pending,/取消/);await assert.rejects(resolveProfilesOffThread({...f,signal:controller.signal}),/取消/);
});
test('worker rejects missing direct role and does not expose another profile as its replacement',async t=>{
 const f=fixture(t);f.participants[1].characterId='test.missing';await assert.rejects(resolveProfilesOffThread(f));
});

test('worker uses managed package integrity checks and rejects a changed payload',async t=>{
 const f=fixture(t),{PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs'),{ManagedCharacterLibrary}=require('../../dist/runtime/platform/package-library.cjs'),managedRoot=path.join(path.dirname(f.root),'managed'),manager=new PackageRegistry(managedRoot,{hostVersion:'0.3.0-preview.8'}),library=new ManagedCharacterLibrary(managedRoot,{builtinRoot:null},manager);
 manager.available=()=>library.externalCandidates();manager.validateContent=(...args)=>library.validateManaged(...args);
 for(const name of ['test.alpha','test.beta']){const folder=path.join(path.dirname(f.root),name),preview=await library.preview(folder);await library.install(preview.token);}
 const request={...f,root:managedRoot},first=await resolveProfilesOffThread(request);assert.equal(first.profiles.size,2);assert.equal(first.generation,manager.state.generation);
 const record=manager.state.records.find(r=>r.manifest.packageId==='test.beta');fs.writeFileSync(path.join(manager.objectRoot(record.contentHash),'payload/body.png'),'tampered');await assert.rejects(resolveProfilesOffThread(request));
});

test('invalid spectator is excluded without suppressing the direct profiles',async t=>{
 const f=fixture(t),invalid={id:'spectator',characterId:'test.absent',version:'1.0.0'},result=await resolveProfilesOffThread({...f,candidates:[invalid]});assert.deepEqual(result.selected,f.participants.map(p=>p.id));assert.equal(result.profiles.size,2);
});
