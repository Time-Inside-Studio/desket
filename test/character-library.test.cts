// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{temporary}=require('./fixtures/temporary.cts');

const {spawnSync}=require('node:child_process');
const {CharacterLibrary,compareVersions}=require('../dist/runtime/character-library.cjs');
const {createStaticPack}=require('../tools/create-character-pack.cts');
const {SharedSettings}=require('../dist/runtime/shared-settings.cjs');
const Packs=require('../dist/runtime/character-pack.cjs');
function fixture(t){
  const base=temporary(t,'character-library-');

  const root=path.join(base,'profile'),source=path.join(base,'source'),builtinRoot=path.join(base,'builtin');fs.mkdirSync(root);

  createStaticPack({root:source,image:path.resolve(__dirname,'../assets/icon.png'),characterId:'test.companion',name:'测试伙伴'});  createStaticPack({root:builtinRoot,image:path.resolve(__dirname,'../assets/icon.png'),characterId:Packs.DEFAULT_ID,name:'示例角色'});

  return {base,root,source,builtinRoot,library:new CharacterLibrary(root,{builtinRoot})};

}
function json(file,value){fs.writeFileSync(file,JSON.stringify(value,null,2));}
function updateVersion(folder,version){const file=path.join(folder,'character-pack.json'),m=JSON.parse(fs.readFileSync(file));m.packageVersion=version;json(file,m);}
test('cached immutable package metadata yields independent snapshots and invalidates edited manifests',t=>{
  const f=fixture(t);f.library.install(f.library.preview(f.source).token);
  const a=f.library.resolve('test.companion','1.0.0'),b=f.library.resolve('test.companion','1.0.0');a.read('profile').name='mutated';a.manifest.name='mutated';
  assert.notEqual(b.read('profile').name,'mutated');assert.notEqual(b.manifest.name,'mutated');assert.notEqual(f.library.resolve('test.companion','1.0.0').read('profile').name,'mutated');
  const file=path.join(f.library.versionRoot('test.companion','1.0.0'),'character-pack.json'),manifest=JSON.parse(fs.readFileSync(file));manifest.characterId='test.foreign';json(file,manifest);
  assert.throws(()=>f.library.resolve('test.companion','1.0.0'),/身份/);assert.ok(f.library.view().errors.length);
});
function extension(f,id='test.coat'){
  const root=path.join(f.base,id);fs.mkdirSync(root);fs.copyFileSync(path.join(f.source,'body.png'),path.join(root,'coat.png'));
  const m={formatVersion:2,packageType:'extension',packageId:id,targetCharacterId:'test.companion',packageVersion:'1.0.0',compatibleMajor:1,name:'外套素材',entrypoints:{appearance:'appearance.json',appearanceRules:'rules.json'}};
  json(path.join(root,'character-pack.json'),m);
  json(path.join(root,'appearance.json'),{composition:{assets:{coat:{file:'coat.png',x:0,y:0,width:512,height:512,order:10,restricted:false}},poses:{standing:{bodies:{coat:{default:'coat'}}}}}});
  json(path.join(root,'rules.json'),{outfitNames:{coat:'外套'}});return root;
}
test('zero-character library installs and selects an external pack without a builtin fallback',t=>{
  const f=fixture(t),library=new CharacterLibrary(path.join(f.base,'empty-data'),{builtinRoot:null});
  assert.equal(library.builtin,null);assert.equal(library.selected(),null);assert.equal(library.registry.activeId,null);assert.deepEqual(library.view().items,[]);
  library.install(library.preview(f.source).token);assert.equal(library.selected(),null);
  library.select('test.companion','1.0.0');
  assert.equal(new CharacterLibrary(path.join(f.base,'empty-data'),{builtinRoot:null}).selected().manifest.characterId,'test.companion');
});
test('a non-ExampleCharacter builtin is selected and resolved by its own identity',t=>{
  const f=fixture(t),library=new CharacterLibrary(path.join(f.base,'neutral-data'),{builtinRoot:f.source});
  assert.equal(library.registry.activeId,'test.companion');assert.equal(library.selected().manifest.characterId,'test.companion');
  library.select('test.companion','bundled');assert.equal(library.resolve().manifest.name,'测试伙伴');
});
test('an authored archive installs into an empty library and resolves documents from the managed package',async t=>{

  const f=fixture(t),folder=path.join(f.base,'exported-example');

  fs.cpSync(f.source,folder,{recursive:true});fs.mkdirSync(path.join(folder,'archive/docs'),{recursive:true});
  fs.writeFileSync(path.join(folder,'archive/docs/overview.md'),'合成角色档案。');
  json(path.join(folder,'archive-index.json'),{version:1,files:[{id:'overview',title:'样例档案',group:'资料',relative:'docs/overview.md',file:'archive/docs/overview.md'}]});
  const manifest=JSON.parse(fs.readFileSync(path.join(folder,'character-pack.json'),'utf8'));manifest.entrypoints.archive='archive-index.json';json(path.join(folder,'character-pack.json'),manifest);

  const library=new CharacterLibrary(path.join(f.base,'empty-archive-data'),{builtinRoot:null});library.install(library.preview(folder).token);library.select('test.companion',library.registry.packages['test.companion'].current);

  const installed=library.selected(),canon=require('../dist/runtime/canon-factory.cjs').createCanon({pack:installed}),archive=require('../dist/runtime/character-archive-bridge.cjs').createArchive({pack:installed,canon,shell:{}});
  const catalog=await archive.read('catalog');assert.equal(catalog.files.length,1);assert.ok(catalog.files.every(file=>file.available));

  fs.unlinkSync(path.join(folder,'archive/docs/overview.md'));

  assert.match((await archive.read('document','overview')).text,/合成角色档案/);

  const index=installed.read('archive'),first=index.files[0],file=first.file;first.file='../private.md';assert.throws(()=>installed.validate(),/path/);first.file=file;
});
test('preview, installation and selection preserve unrelated settings and legacy character data',t=>{
  const f=fixture(t),sentinel='existing-memory-and-settings';fs.writeFileSync(path.join(f.root,'state.json'),sentinel);fs.writeFileSync(path.join(f.root,'companion.json'),sentinel);
  const p=f.library.preview(f.source);assert.equal(p.info.name,'测试伙伴');assert.equal(f.library.view().items.length,1);assert.equal(fs.existsSync(f.library.file),false);
  f.library.install(p.token);assert.equal(f.library.registry.activeId,Packs.DEFAULT_ID);assert.equal(f.library.view().items.length,2);
  f.library.select('test.companion','1.0.0');assert.equal(new CharacterLibrary(f.root).selected().manifest.name,'测试伙伴');
  assert.equal(fs.readFileSync(path.join(f.root,'state.json'),'utf8'),sentinel);assert.equal(fs.readFileSync(path.join(f.root,'companion.json'),'utf8'),sentinel);
  assert.notEqual(Packs.storageRoot(f.root,'test.companion'),f.root);f.library.select(Packs.DEFAULT_ID,'bundled');assert.equal(f.library.selected().manifest.name,'示例角色');
});
test('version updates retain previous resources and personal overrides and can select the previous version',t=>{
  const f=fixture(t);f.library.install(f.library.preview(f.source).token);f.library.select('test.companion','1.0.0');
  const user=Packs.storageRoot(f.root,'test.companion');fs.mkdirSync(path.join(user,'workshop'),{recursive:true});fs.writeFileSync(path.join(user,'workshop','appearance-edits.json'),'personal edits');
  updateVersion(f.source,'1.1.0');const p=f.library.preview(f.source);assert.equal(p.update,true);f.library.install(p.token);
  assert.equal(f.library.registry.activeVersion,'1.0.0');assert.ok(fs.existsSync(f.library.versionRoot('test.companion','1.0.0')));
  f.library.select('test.companion','1.1.0');assert.equal(f.library.selected().manifest.packageVersion,'1.1.0');f.library.select('test.companion','1.0.0');
  assert.equal(fs.readFileSync(path.join(user,'workshop','appearance-edits.json'),'utf8'),'personal edits');assert.throws(()=>f.library.preview(f.source),/已经安装/);
});
test('changed previews and invalid resources cannot replace an installed character or registry',t=>{
  const f=fixture(t),p=f.library.preview(f.source);fs.appendFileSync(path.join(f.source,'profile.json'),' ');assert.throws(()=>f.library.install(p.token),/已改变/);assert.equal(fs.existsSync(f.library.file),false);
  const file=path.join(f.source,'appearance.json'),m=JSON.parse(fs.readFileSync(file));m.composition.assets.body.file='../private.png';json(file,m);assert.throws(()=>f.library.preview(f.source));assert.equal(f.library.view().items.length,1);
});
test('extensions bind by target identity, namespace assets, enter the catalog and can be disabled',t=>{
  const f=fixture(t);f.library.install(f.library.preview(f.source).token);f.library.select('test.companion','1.0.0');
  const addon=extension(f);f.library.install(f.library.preview(addon).token);const pack=f.library.resolve();
  assert.equal(pack.read('appearanceRules').outfitNames.coat,'外套');assert.equal(pack.read('appearance').composition.poses.standing.bodies.coat.default,'test.coat.coat');
  const asset=pack.read('appearance').composition.assets['test.coat.coat'];assert.equal(fs.readFileSync(pack.file(asset.file)).length,fs.statSync(path.join(addon,'coat.png')).size);
  assert.ok(pack.catalog().assets.some(a=>a.id==='test.coat.coat'&&a.outfit==='coat'));
  const other=extension(f,'test.conflict');assert.throws(()=>f.library.preview(other),/不能覆盖|重复/);
  f.library.enable('test.coat',false);assert.equal(f.library.resolve().read('appearanceRules').outfitNames.coat,undefined);assert.equal(f.library.registry.activeId,'test.companion');
});
test('legacy library checks the extension target and allows disabling a broken combination',t=>{
  const f=fixture(t),library=f.library;library.install(library.preview(f.source).token);library.select('test.companion','1.0.0');const addon=extension(f);library.install(library.preview(addon).token);library.enable('test.coat',false);library.select(Packs.DEFAULT_ID,'bundled');
  const file=path.join(library.versionRoot('test.companion','1.0.0'),'appearance.json'),original=fs.readFileSync(file),a=JSON.parse(original);a.composition.assets['test.coat.coat']=structuredClone(a.composition.assets.body);json(file,a);const registry=fs.readFileSync(library.file),changed=fs.readFileSync(file);
  assert.throws(()=>library.enable('test.coat',true),/扩展素材.*标识.*冲突/);assert.deepEqual(fs.readFileSync(library.file),registry);assert.deepEqual(fs.readFileSync(file),changed);assert.equal(library.registry.packages['test.coat'].enabled,false);
  fs.writeFileSync(file,original);library.enable('test.coat',true);library.select('test.companion','1.0.0');json(file,a);assert.throws(()=>library.resolve(),/扩展素材.*标识.*冲突/);library.enable('test.coat',false);assert.equal(library.resolve().manifest.characterId,'test.companion');assert.equal(new CharacterLibrary(f.root).registry.packages['test.coat'].enabled,false);
});
test('incompatible and missing-target extensions are rejected and malformed registries remain untouched',t=>{
  const f=fixture(t),addon=extension(f);assert.throws(()=>f.library.preview(addon),/未安装|版本无效/);f.library.install(f.library.preview(f.source).token);
  const file=path.join(addon,'character-pack.json'),m=JSON.parse(fs.readFileSync(file));m.compatibleMajor=2;json(file,m);assert.throws(()=>f.library.preview(addon),/不兼容/);
  fs.writeFileSync(f.library.file,'broken registry');const broken=new CharacterLibrary(f.root,{builtinRoot:f.builtinRoot});assert.equal(broken.selected().manifest.characterId,Packs.DEFAULT_ID);assert.throws(()=>broken.preview(f.source));assert.equal(fs.readFileSync(f.library.file,'utf8'),'broken registry');

});
test('extension updates keep stable asset IDs and reject unresolved layer bindings before installation',t=>{
  const f=fixture(t);f.library.install(f.library.preview(f.source).token);f.library.select('test.companion','1.0.0');
  const addon=extension(f);f.library.install(f.library.preview(addon).token);updateVersion(addon,'1.1.0');
  f.library.install(f.library.preview(addon).token);
  assert.equal(f.library.resolve().read('appearance').composition.poses.standing.bodies.coat.default,'test.coat.coat');
  assert.ok(fs.existsSync(f.library.versionRoot('test.coat','1.0.0')));
  updateVersion(addon,'1.2.0');const file=path.join(addon,'appearance.json'),patch=JSON.parse(fs.readFileSync(file));
  patch.composition.poses.standing.bodies.coat.shoes='missing-layer';json(file,patch);
  assert.throws(()=>f.library.preview(addon),/Missing layered asset reference/);
  assert.equal(f.library.registry.packages['test.coat'].current,'1.1.0');
});
test('shared settings carry connections and desktop preferences while excluding personas, memory, bindings and keys',t=>{
  const f=fixture(t),shared=new SharedSettings(f.root),state={settings:{height:400,cursorScale:150,alwaysOnTop:false,outfit:'base'},ai:{baseUrl:'https://example.com',model:'model',persona:'role one',notes:'private',key:'SECRET'},history:[{content:'PRIVATE_HISTORY'}]};
  shared.capture(state,{routes:{presentation:{baseUrl:'https://example.com',model:'planner',enabled:true,prompt:'private prompt'}},image:{model:'image'},memories:[{text:'PRIVATE_MEMORY'}],qq:{binding:'PRIVATE_BINDING'}});
  const other=shared.state({settings:{outfit:'coat'},ai:{persona:'role two'},history:[]});assert.equal(other.ai.model,'model');assert.equal(other.ai.persona,'role two');assert.equal(other.settings.outfit,'coat');assert.equal(other.settings.height,400);assert.equal(other.settings.cursorScale,150);assert.equal(new SharedSettings(f.root).state({settings:{},ai:{}}).settings.cursorScale,150);
  const disk=fs.readFileSync(shared.file,'utf8');for(const word of ['SECRET','PRIVATE_','private prompt','role one'])assert.equal(disk.includes(word),false);
  const companion=shared.companion({routes:{presentation:{prompt:'role two prompt'}},image:{},memories:[]});assert.equal(companion.routes.presentation.model,'planner');assert.equal(companion.routes.presentation.prompt,'role two prompt');assert.deepEqual(companion.memories,[]);
});
test('generic runtime uses its own appearance, touch, behavior and prompts without ExampleCharacter relationships',t=>{
  const f=fixture(t),artFile=path.join(f.source,'appearance.json'),ruleFile=path.join(f.source,'appearance-rules.json'),art=JSON.parse(fs.readFileSync(artFile)),rules=JSON.parse(fs.readFileSync(ruleFile));
  art.composition.poses.standing.bodies.alternate={default:'body'};rules.outfitNames.alternate='另一套';json(artFile,art);json(ruleFile,rules);
  const script=`
    const assert=require('node:assert/strict'),P=require(process.argv[1]+'/dist/runtime/character-pack.cjs');P.activate(new P.CharacterPack(process.argv[2]));
    const C=require(process.argv[1]+'/dist/runtime/composition.js'),S=require(process.argv[1]+'/dist/runtime/state.cjs'),I=require(process.argv[1]+'/dist/runtime/interaction.js'),Canon=require(process.argv[1]+'/dist/runtime/canon.cjs');
    const state=S.startSession(S.defaults());assert.equal(state.settings.outfit,'base');assert.equal(C.outfitNames.base,'默认外观');assert.deepEqual(I.availableParts('standing'),['crown','torso']);assert.equal(I.partAt(10,10,{x:0,y:0,width:100,height:100},0,false,'standing'),'crown');
    const previous=S.defaults();previous.settings.outfit='alternate';assert.equal(S.startSession(previous).settings.outfit,'alternate');
    state.settings.autoSleep=false;assert.equal(S.interact(state,'feed').text,'谢谢你。');assert.equal(S.partInteract(state,'crown').text,'嗯？');assert.ok(!/示例角色|同居/.test(Canon.profileSummary()));
    let system='';global.fetch=async(_url,options)=>{system=JSON.parse(options.body).messages.filter(m=>m.role==='system').map(m=>m.content).join('\\n');return new Response(JSON.stringify({choices:[{message:{content:'你好，测试伙伴。'}}]}));};
    require(process.argv[1]+'/dist/runtime/ai.cjs').reply({text:'你好',stats:state,config:{baseUrl:'http://127.0.0.1:9876/v1',model:'fixture'}}).then(result=>{assert.equal(result,'你好，测试伙伴。');assert.ok(!/示例角色|同居/.test(system),system);console.log('generic runtime passed');}).catch(e=>{console.error(e);process.exitCode=1;});
  `;
  const result=spawnSync(process.execPath,['-e',script,path.resolve(__dirname,'..'),f.source],{encoding:'utf8',windowsHide:true});assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/generic runtime passed/);
});
test('package version comparison orders stable and prerelease versions without treating versions as paths',()=>{
  for(const [a,b]of [['1.0.1','1.0.0'],['2.0.0','1.9.9'],['1.0.0','1.0.0-beta.2'],['1.0.0-beta.10','1.0.0-beta.2']])assert.equal(compareVersions(a,b),1);assert.equal(compareVersions('1.0.0','1.0.0'),0);
});

test('profile-only read is isolated and detects changed installed sources',t=>{
 const f=fixture(t);f.library.install(f.library.preview(f.source).token);const first=f.library.readProfile('test.companion','1.0.0');const original=f.library.resolve('test.companion','1.0.0').read('profile');assert.deepEqual(first,original);first.name='changed in memory';assert.notEqual(f.library.readProfile('test.companion','1.0.0').name,first.name);
 const root=f.library.versionRoot('test.companion','1.0.0'),manifest=JSON.parse(fs.readFileSync(path.join(root,'character-pack.json'))),file=path.join(root,manifest.entrypoints.profile),profile=JSON.parse(fs.readFileSync(file));profile.name='changed on disk';json(file,profile);assert.throws(()=>f.library.readProfile('test.companion','1.0.0'),/profile does not match manifest/);
});
