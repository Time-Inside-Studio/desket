// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const Packs=require('../dist/runtime/character-pack.cjs');
function fixture(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'character-pack-')),root=path.join(base,'renamed-folder');
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  require('../tools/create-character-pack.cts').createStaticPack({root,image:path.resolve(__dirname,'../assets/icon.png'),characterId:'test.second-character',name:'Second character'});
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'character-pack.json')));
  fs.writeFileSync(path.join(root,'body.png'),Buffer.from('image fixture'));
  const save=()=>fs.writeFileSync(path.join(root,'character-pack.json'),JSON.stringify(manifest));

  return {base,root,manifest,save};
}
test('bundled ExampleCharacter resolves appearance, persona and relationship through a verified character identity',()=>{
  const pack=Packs.active(),result=pack.validate();
  assert.equal(result.characterId,'example-work.bunji');assert.equal(result.resources,18);assert.ok(result.mediaFiles>400);
  assert.deepEqual(pack.read('appearance'),require('../assets/manifest.json'));
  assert.deepEqual(require('../dist/runtime/relationship.cjs'),pack.read('relationship'));
  assert.equal(require('../dist/runtime/state.cjs').defaults().ai.persona,pack.read('persona').defaultPersona);
  assert.match(pack.read('persona').roleInstruction,/示例角色/);
});
test('recognition follows the manifest identity across folder renames and reports duplicate identities',t=>{
  const f=fixture(t),pack=new Packs.CharacterPack(f.root);assert.equal(pack.validate().name,'Second character');
  const result=Packs.discover([f.root,f.root,path.join(f.base,'missing')]);
  assert.equal(result.packs.length,1);assert.equal(result.packs[0].characterId,'test.second-character');
  assert.equal(result.errors.length,2);assert.match(result.errors[0].error,/Duplicate characterId/);
});
test('format, identity, entrypoint and declared-pose failures are rejected before use',t=>{
  const f=fixture(t),original=structuredClone(f.manifest);
  for(const mutate of [m=>m.formatVersion=3,m=>m.characterId='../other',m=>m.entrypoints.profile='../outside.json',m=>m.entrypoints.profile='C:/outside.json',m=>delete m.entrypoints.persona,m=>m.capabilities.poses=['unavailable']]){
    Object.assign(f.manifest,structuredClone(original));mutate(f.manifest);f.save();
    assert.throws(()=>new Packs.CharacterPack(f.root).validate());
  }
});
test('missing files, malformed JSON and mismatched profiles do not silently use ExampleCharacter data',t=>{
  const f=fixture(t),profile=path.join(f.root,f.manifest.entrypoints.profile);
  fs.writeFileSync(profile,'{');assert.throws(()=>new Packs.CharacterPack(f.root).validate());
  fs.writeFileSync(profile,JSON.stringify({name:'Wrong',identity:{}}));assert.throws(()=>new Packs.CharacterPack(f.root).validate(),/does not match/);
  fs.unlinkSync(profile);assert.throws(()=>new Packs.CharacterPack(f.root));
});
test('historical persona defaults accept bounded text lists and reject malformed migration data',t=>{
  const f=fixture(t),file=path.join(f.root,f.manifest.entrypoints.persona),persona=JSON.parse(fs.readFileSync(file,'utf8'));
  for(const value of ['not a list',[7],['x'.repeat(3001)],Array(51).fill('old')]){
    fs.writeFileSync(file,JSON.stringify({...persona,previousDefaultPersonas:value}));assert.throws(()=>new Packs.CharacterPack(f.root).validate(),/previous persona/);
  }
  fs.writeFileSync(file,JSON.stringify({...persona,previousDefaultPersonas:['old default']}));assert.ok(new Packs.CharacterPack(f.root).validate());
});
test('file and protocol resolution reject traversal, foreign characters, non-media and linked escapes',t=>{
  const f=fixture(t),pack=new Packs.CharacterPack(f.root),prefix='desket-asset://character/test.second-character/';
  assert.equal(Packs.protocolFile(prefix+'body.png',pack),path.join(f.root,'body.png'));
  for(const file of ['../body.png','/body.png','C:/body.png','x/../../body.png','x\\body.png','body.png:stream','%2e%2e/body.png'])assert.throws(()=>pack.file(file),file);
  for(const url of [prefix+'character-pack.json',prefix+'%2e%2e%2fbody.png',prefix+'body.png?x=1',prefix+'body.png#x','desket-asset://character/other.character/body.png'])assert.throws(()=>Packs.protocolFile(url,pack),url);
  const outside=path.join(f.base,'outside');fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'private.png'),'outside');
  fs.symlinkSync(outside,path.join(f.root,'linked'),process.platform==='win32'?'junction':'dir');
  assert.throws(()=>pack.file('linked/private.png'),/escapes/);
});
test('media responses serve declared character files while refusing private JSON and unknown files',async t=>{
  const f=fixture(t),pack=new Packs.CharacterPack(f.root),prefix='desket-asset://character/test.second-character/';
  const response=Packs.mediaResponse(prefix+'body.png',pack);assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/png');assert.equal(await response.text(),'image fixture');
  assert.equal(Packs.mediaResponse(prefix+'character-pack.json',pack).status,404);
  assert.equal(Packs.mediaResponse(prefix+'missing.png',pack).status,404);
});
test('ExampleCharacter keeps legacy save paths while other characters get stable independent directories',()=>{
  const root=path.resolve('save-fixture');assert.equal(Packs.storageRoot(root,Packs.DEFAULT_ID),path.join(root,'characters',Packs.DEFAULT_ID));
  assert.equal(Packs.storageRoot(root,'test.second-character'),path.join(root,'characters','test.second-character'));
  assert.throws(()=>Packs.storageRoot(root,'../escape'));
});
test('changing pack identity, persona or evidence rules invalidates the dialogue cache fingerprint',()=>{
  const pack=Packs.active(),source=fs.readFileSync(require.resolve('../dist/runtime/canon.cjs'),'utf8'),localRequire=require('node:module').createRequire(require.resolve('../dist/runtime/canon.cjs'));
  const fingerprint=(manifest,overrides={})=>{
    const box={module:{exports:{}},require:id=>id==='./character-pack.cjs'?{active:()=>({manifest,read:name=>Object.hasOwn(overrides,name)?overrides[name]:pack.read(name)})}:localRequire(id)};
    vm.runInNewContext(source,box);return box.module.exports.fingerprint();
  };
  const initial=fingerprint(pack.manifest);assert.equal(initial,require('../dist/runtime/canon.cjs').fingerprint());
  assert.notEqual(fingerprint({...pack.manifest,packageVersion:'1.0.1'}),initial);
  assert.notEqual(fingerprint(pack.manifest,{persona:{...pack.read('persona'),roleInstruction:'Changed role'}}),initial);
  const rules=structuredClone(pack.read('canonRules'));rules.sceneTerms.home+=' extra';assert.notEqual(fingerprint(pack.manifest,{canonRules:rules}),initial);
});
test('preload builds encoded media URLs from the discovered identity and limits file paths',async()=>{
  let api;const pack={characterId:'test.second-character'},ipcRenderer={on(){},invoke:async(channel,name)=>channel==='character:pack'?pack:{pack,data:{entry:name}}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../dist/electron/pet-preload.cjs'),'utf8'),{require:()=>({contextBridge:{exposeInMainWorld:(_,value)=>api=value},ipcRenderer})});
  assert.equal((await api.characterResource('appearance')).entry,'appearance');
  assert.equal(api.characterAsset('image folder/body.png'),'desket-asset://character/test.second-character/image%20folder/body.png');
  assert.equal(api.characterAsset('desket-asset://workshop/user-abc.png'),'desket-asset://workshop/user-abc.png');
  for(const file of ['../private.png','/private.png','file:///private.png','x\\private.png','body.png?key=x'])assert.throws(()=>api.characterAsset(file));
});
