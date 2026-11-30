// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const C=require('../../dist/runtime/platform/update-contract.cjs'),L=require('../../dist/runtime/platform/update-layout.cjs'),S=require('../../dist/runtime/platform/update-selection.cjs'),H=require('../../dist/runtime/platform/engine-health.cjs');
function fixture(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'engine-health-'));t.after(()=>{const parent=fs.realpathSync(os.tmpdir());assert.equal(path.dirname(fs.realpathSync(base)),parent);fs.rmSync(base,{recursive:true,force:true});});
  const install=path.join(base,'install'),profile=path.join(base,'profile'),data=path.join(profile,'appdata',require('../../dist/runtime/development-paths.cjs').APP_NAME),bytes=Buffer.from('synthetic executable, never launched'),index=Buffer.from(JSON.stringify([{path:'payload/App.exe',bytes:bytes.length,sha256:C.digest(bytes)}])),buildId=C.digest(index),installId='11111111-1111-4111-8111-111111111111';
  for(const directory of [data,path.join(install,'update-state/builds'),path.join(install,'versions',buildId)])fs.mkdirSync(directory,{recursive:true});
  const write=(name,value)=>fs.writeFileSync(path.join(install,name),JSON.stringify(value));
  write('update-install.json',{format:'pet-platform-update-install',schemaVersion:1,installId,profileRootHash:C.digest(Buffer.from(profile.toLowerCase()))});
  write('update-state/bootstrap.json',{format:'pet-platform-update-bootstrap',schemaVersion:1,installId,profileRoot:profile,sourceBuildId:buildId,launcherSha256:'a'.repeat(64),updaterSha256:'b'.repeat(64)});
  write('update-state/builds/'+buildId+'.json',{format:'pet-platform-update-build',schemaVersion:1,source:{format:'pet-platform-update-source',schemaVersion:1,productId:C.PRODUCT,channel:C.CHANNEL,platform:'win32',arch:'x64',version:'0.3.0-preview.7',buildId,dataReadVersion:1,dataWriteVersion:1},entrypoint:'App.exe',indexBase64:index.toString('base64')});
  write('update-state/selection.json',S.createSelection({installId,buildId}));const executable=path.join(install,'versions',buildId,'App.exe');fs.writeFileSync(executable,bytes);
  return {base,install,profile,data,buildId,installId,executable,write,request:{installRoot:install,profileRoot:profile,targetBuildId:buildId,transactionId:'22222222-2222-4222-8222-222222222222',nonce:'c'.repeat(64)}};
}
test('health inherits only the DPAPI-wrapped key into private session data and preserves source bytes',t=>{
  const f=fixture(t),session=path.join(f.profile,'session'),target=path.join(f.base,'health');fs.mkdirSync(session);fs.mkdirSync(target);
  const crypt={encrypted_key:Buffer.from('DPAPIsynthetic wrapped key').toString('base64'),audit_enabled:true},source=path.join(session,'Local State'),bytes=Buffer.from(JSON.stringify({os_crypt:crypt,browser:{secret:'must not copy'},cookies:'must not copy'}));fs.writeFileSync(source,bytes);
  assert.equal(H.prepareCredentialContext(f.profile,target),true);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target,'session/Local State'))),{os_crypt:crypt});assert.deepEqual(fs.readFileSync(source),bytes);
  assert.throws(()=>H.prepareCredentialContext(f.profile,f.profile));assert.throws(()=>H.prepareCredentialContext(f.profile,target));
});
test('health reads explicit synthetic role state without an active legacy role or any file writes',async t=>{
  const f=fixture(t),source=path.join(f.base,'character'),image=path.join(f.base,'synthetic.png');
  fs.writeFileSync(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
  require('../../tools/create-character-pack.cts').createStaticPack({root:source,image,name:'合成角色',characterId:'test.health'});
  const library=new (require('../../dist/runtime/character-library.cjs').CharacterLibrary)(f.data);library.install(library.preview(source).token);library.select('test.health','1.0.0');const settings=new (require('../../dist/runtime/platform/settings-repository.cjs').SettingsRepository)(f.data,{library});settings.role('test.health','1.0.0');
  const before=await L.profileSnapshot(f.data),packs=require('../../dist/runtime/character-pack.cjs'),active=packs.active,write=fs.writeFileSync;packs.active=()=>{throw Error('implicit active role');};fs.writeFileSync=()=>{throw Error('unexpected health write');};
  let report;try{report=await H.inspect({...f.request,profileRevision:before.revision},{executable:f.executable});}finally{packs.active=active;fs.writeFileSync=write;}
  assert.equal(report.ok,true);assert.equal(report.profiles,1);assert.equal(report.activationAllowed,false);assert.deepEqual(await L.profileSnapshot(f.data),before);
});
test('health refuses changed bytes, wrong executable identity and mismatched profile revisions',async t=>{
  const f=fixture(t),snapshot=await L.profileSnapshot(f.data),request={...f.request,profileRevision:snapshot.revision};
  await assert.rejects(H.inspect({...request,profileRevision:'d'.repeat(64)},{executable:f.executable}));
  await assert.rejects(H.inspect(request,{executable:path.join(f.base,'Other.exe')}));
  fs.writeFileSync(f.executable,'changed');await assert.rejects(H.inspect(request,{executable:f.executable}));
});
test('direct EXE guard rejects wrong profile, unselected build and an uncommitted activation journal',async t=>{
  const f=fixture(t);assert.ok(L.ordinaryGuard(f.executable,f.profile));assert.throws(()=>L.ordinaryGuard(f.executable,path.join(f.base,'other-profile')));
  const tx='33333333-3333-4333-8333-333333333333',directory=path.join(f.install,'update-transactions',tx);fs.mkdirSync(directory,{recursive:true});S.append(directory,null,'QUIESCING',{installId:f.installId,transactionId:tx,sourceBuildId:f.buildId,targetBuildId:'e'.repeat(64),sourceGeneration:0,profileRevision:(await L.profileSnapshot(f.data)).revision});
  assert.throws(()=>L.ordinaryGuard(f.executable,f.profile));
});
test('a selected generation cannot start after its commit journal was lost',t=>{
  const f=fixture(t),initial=S.createSelection({installId:f.installId,buildId:'f'.repeat(64)}),tx='44444444-4444-4444-8444-444444444444';f.write('update-state/selection.json',S.nextSelection(initial,{transactionId:tx,targetBuildId:f.buildId}));assert.throws(()=>L.ordinaryGuard(f.executable,f.profile),{code:'update-launch-pending'});
});
