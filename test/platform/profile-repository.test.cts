// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {ProfileRepository,FILE,FORMAT,validateIndex}=require('../../dist/runtime/platform/profile-repository.cjs');
const C=require('../../dist/runtime/platform/contracts.cjs'),Packs=require('../../dist/runtime/character-pack.cjs');
const {ProfileLeases}=require('../../dist/runtime/platform/ownership.cjs');
const {createInstanceRuntime}=require('../../dist/runtime/platform/instance-runtime.cjs');
function fixture(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'a06-profiles-')),root=path.join(base,'user');
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync(base)),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(base).startsWith('a06-profiles-'));fs.rmSync(base,{recursive:true,force:true});});
  return {base,root,repo:new ProfileRepository(root)};
}
const pack=(characterId='test.companion',packageVersion='1.0.0')=>({schemaVersion:1,characterId,packageVersion});
test('empty repository is lazy and invalid bindings cannot create directories or identities',t=>{
  const {root,repo}=fixture(t);assert.equal(repo.findPrimary('test.companion'),null);assert.equal(fs.existsSync(root),false);
  for(const input of [pack('../escape'),pack('test.companion','bundled')])assert.throws(()=>repo.bindPrimary(input,{worldId:randomUUID()}));
  assert.throws(()=>repo.bindPrimary(pack(),{worldId:'window-42'}));
  assert.throws(()=>repo.bindPrimary(pack(),{worldId:randomUUID(),instanceId:'bad'}));
  assert.equal(fs.existsSync(root),false);
});
test('primary profile survives repository reopen and package upgrades while instances and worlds remain distinct',t=>{
  const {root,repo}=fixture(t),one=repo.bindPrimary(pack(),{worldId:randomUUID()}),reopened=new ProfileRepository(root);
  const two=reopened.bindPrimary(pack('test.companion','2.0.0'),{worldId:randomUUID()});
  assert.equal(one.binding.profile.profileId,two.binding.profile.profileId);assert.notEqual(one.binding.instance.instanceId,two.binding.instance.instanceId);
  assert.notEqual(one.binding.instance.worldId,two.binding.instance.worldId);assert.equal(two.binding.pack.packageVersion,'2.0.0');
  assert.ok(Object.isFrozen(two.binding.instance));assert.equal(C.is('instance',two.binding.instance),true);
  const stored=JSON.parse(fs.readFileSync(repo.file,'utf8'));assert.equal(stored.profiles.length,1);
  assert.equal(stored.format,FORMAT);assert.equal(JSON.stringify(stored).includes(root),false);
  assert.equal(fs.existsSync(two.dataRoot),false);assert.equal(fs.existsSync(repo.file+'.lock'),false);
});
test('adopting character namespaces leaves existing save, story and journal bytes intact',t=>{
  const {root,repo}=fixture(t),files=new Map();
  for(const id of [Packs.DEFAULT_ID,'test.companion'])for(const file of ['state.json','story-dlc.json','journal/legacy.jsonl']){
    const target=path.join(Packs.storageRoot(root,id),file),bytes=Buffer.from('existing '+id+' '+file);
    fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);files.set(target,bytes);
  }
  const builtin=repo.ensurePrimary(Packs.DEFAULT_ID),external=repo.ensurePrimary('test.companion');
  assert.equal(builtin.dataRoot,path.join(root,'characters',Packs.DEFAULT_ID));assert.equal(external.dataRoot,path.join(root,'characters','test.companion'));
  assert.notEqual(builtin.profile.profileId,external.profile.profileId);
  for(const [target,bytes]of files)assert.deepEqual(fs.readFileSync(target),bytes);
  assert.equal(fs.existsSync(path.join(root,'profiles')),false);
});
test('corrupt or unsupported identity indexes block adoption without overwriting or replacing identities',t=>{
  const {root}=fixture(t);fs.mkdirSync(root);
  for(const bytes of [Buffer.from('{broken'),Buffer.from(JSON.stringify({format:FORMAT,schemaVersion:2,profiles:[]})),Buffer.alloc(1024*1024+1,32)]){
    const file=path.join(root,FILE);fs.writeFileSync(file,bytes);const repo=new ProfileRepository(root);
    assert.ok(repo.error);assert.throws(()=>repo.ensurePrimary('test.companion'),{code:'PROFILES_DAMAGED'});
    assert.deepEqual(fs.readFileSync(file),bytes);assert.equal(fs.existsSync(file+'.lock'),false);
  }
});
test('strict index validation rejects duplicate profiles, duplicate characters and path-bearing records',()=>{
  const row={schemaVersion:1,profileId:randomUUID(),characterId:'test.companion',storage:'legacy-primary'};
  const index=profiles=>({format:FORMAT,schemaVersion:1,profiles});assert.equal(validateIndex(index([row])).profiles.length,1);
  for(const profiles of [[row,{...row,profileId:randomUUID()}],[row,{...row,characterId:'other.role'}],[{...row,path:'D:/PRIVATE'}],[{...row,storage:'../other'}],[{...row,characterId:'../other'}]])assert.throws(()=>validateIndex(index(profiles)),{code:'PROFILES_DAMAGED'});
});
test('stale repository snapshots cannot overwrite another adoption or silently use replaced identities',t=>{
  const {root,repo}=fixture(t),stale=new ProfileRepository(root);const one=repo.ensurePrimary('test.companion');
  assert.throws(()=>stale.ensurePrimary('other.role'),{code:'PROFILES_CHANGED'});
  const fresh=new ProfileRepository(root);fresh.ensurePrimary('other.role');
  assert.throws(()=>repo.findPrimary('test.companion'),{code:'PROFILES_CHANGED'});
  assert.equal(new ProfileRepository(root).findPrimary('test.companion').profile.profileId,one.profile.profileId);
  assert.equal(JSON.parse(fs.readFileSync(fresh.file,'utf8')).profiles.length,2);
});
test('unfinished metadata lock prevents a new adoption and is preserved for recovery',t=>{
  const {root,repo}=fixture(t);fs.mkdirSync(root);const lock=repo.file+'.lock';fs.writeFileSync(lock,'owned elsewhere');
  assert.throws(()=>repo.ensurePrimary('test.companion'),{code:'PROFILES_BUSY'});
  assert.equal(fs.readFileSync(lock,'utf8'),'owned elsewhere');assert.equal(fs.existsSync(repo.file),false);
  fs.unlinkSync(lock);assert.ok(repo.ensurePrimary('test.companion').profile.profileId);
});
test('a changed lock identity before publication prevents writing and is preserved',t=>{
  const {root,repo}=fixture(t),lock=repo.file+'.lock',lstat=fs.lstatSync,fsync=fs.fsyncSync;let staged=false;
  fs.fsyncSync=function(...args){const result=fsync.apply(this,args);staged=true;return result;};
  fs.lstatSync=function(file,...args){const stat=lstat.call(this,file,...args);if(staged&&file===lock)return Object.assign(Object.create(Object.getPrototypeOf(stat)),stat,{ino:typeof stat.ino==='bigint'?stat.ino+1n:1});return stat;};
  try{assert.throws(()=>repo.ensurePrimary('test.companion'),{code:'PROFILES_IO'});}finally{fs.lstatSync=lstat;fs.fsyncSync=fsync;}
  assert.equal(fs.existsSync(repo.file),false);assert.equal(fs.existsSync(lock),true);assert.deepEqual(fs.readdirSync(root),[path.basename(lock)]);
});
test('linked index or linked character storage cannot redirect adoption outside the configured data root',t=>{
  const {base,root}=fixture(t),elsewhere=path.join(base,'elsewhere');fs.mkdirSync(root);fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere,path.join(root,'characters'),'junction');
  assert.throws(()=>new ProfileRepository(root).ensurePrimary('test.companion'),{code:'PROFILES_PATH'});
  assert.equal(fs.existsSync(path.join(root,FILE)),false);assert.deepEqual(fs.readdirSync(elsewhere),[]);
  fs.unlinkSync(path.join(root,'characters'));
  // A linked metadata directory is also rejected without touching its contents.
  fs.symlinkSync(elsewhere,path.join(root,FILE),'junction');
  const repo=new ProfileRepository(root);assert.ok(repo.error);assert.throws(()=>repo.ensurePrimary('test.companion'),{code:'PROFILES_PATH'});
  assert.deepEqual(fs.readdirSync(elsewhere),[]);fs.unlinkSync(path.join(root,FILE));
});
test('an occupied non-directory save path is rejected before writing metadata and without exposing its path',t=>{
  const {root,repo}=fixture(t),target=path.join(root,'characters','test.companion');fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,'existing');
  assert.throws(()=>repo.ensurePrimary('test.companion'),error=>error.code==='PROFILES_PATH'&&!error.message.includes(root));
  assert.equal(fs.existsSync(repo.file),false);assert.equal(fs.readFileSync(target,'utf8'),'existing');
});
test('persisted profile bindings feed the lifecycle core and preserve the same-profile writer exclusion',async t=>{
  const {root,repo}=fixture(t),leases=new ProfileLeases(),worldId=randomUUID();
  const one=repo.bindPrimary(pack(),{worldId}),two=new ProfileRepository(root).bindPrimary(pack('test.companion','2.0.0'),{worldId});
  const create=()=>({start(){},save(){}}),runtime=createInstanceRuntime({binding:one.binding,leases,create});await runtime.ready;
  assert.throws(()=>createInstanceRuntime({binding:two.binding,leases,create}),{code:'profile-busy'});
  await runtime.close();const replacement=createInstanceRuntime({binding:two.binding,leases,create});
  await replacement.ready;assert.equal(runtime.view().writable,false);assert.equal(replacement.view().writable,true);await replacement.close();
});
