// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const Theme=require('../../dist/runtime/platform/ui-theme.cjs'),{CharacterPack}=require('../../dist/runtime/character-pack.cjs'),{CharacterLibrary}=require('../../dist/runtime/character-library.cjs');
const root=path.resolve(__dirname,'../..'),digest=b=>crypto.createHash('sha256').update(b).digest('hex');
function cleanup(temp){const resolved=fs.realpathSync(temp);assert.equal(path.dirname(resolved),fs.realpathSync(os.tmpdir()));assert.ok(/^pet-ui-(?:theme|limit)-/.test(path.basename(resolved)));fs.rmSync(resolved,{recursive:true,force:true});}
function raw(){return {format:'pet-ui-theme',version:1,hostVersion:1,id:'test.worksite',name:'测试主题',credit:'测试作者',scope:{characterId:'test.theme-role'},tokens:{accent:'#bc752c'},assets:{},components:{button:'sign',card:'notice',surface:'worksite'},runtime:{component:'Stack',children:[{component:'Title',binding:'role.name'},{component:'Action',text:'显示角色',action:'show'}]}};}
test('theme contract accepts host composition and isolates the returned declaration',()=>{const a=raw(),r=Theme.validate(a,'test.theme-role');a.components.button='stamp';assert.equal(r.components.button,'sign');});
test('role toolbar artwork must reference supported actions and existing pack images', t => {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pet-ui-theme-'));
  t.after(()=>cleanup(temp));
  const source=path.join(temp,'role');
  require('../../tools/create-character-pack.cts').createStaticPack({root:source,
    image:path.join(root,'docs/package-examples/character/payload/body.png'),characterId:'test.theme-role',name:'主题测试伙伴'});
  const file=path.join(source,'character-pack.json');
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  const save=actions=>{
    manifest.presentation.toolbarActions=actions;
    fs.writeFileSync(file,JSON.stringify(manifest));
  };
  save({feed:'body.png',wake:'body.png'});
  assert.equal(new CharacterPack(source).manifest.presentation.toolbarActions.wake,'body.png');
  for(const actions of [{launch:'body.png'},{rest:'../body.png'},{chat:'missing.png'},{hide:'profile.json'}]){
    save(actions);
    assert.throws(()=>new CharacterPack(source));
  }
});
test('current role panel inherits collection tokens and keeps their font when the role overrides its accent', () => {
  const collection = {
    id: 'test.collection',
    tokens: { accent: '#123456', background: '#f0f0f0', font: 'heading' },
    resources: { heading: 'data:font/woff2;base64,AA==', scene: 'data:image/png;base64,AA==' },
  };
  const role = { id: 'test.role', tokens: { accent: '#654321' } };
  const resolve = (loadRole) => Theme.resolvePanelTheme(null, () => collection, loadRole);

  assert.deepEqual(resolve(() => role), {
    id: role.id,
    tokens: { ...collection.tokens, accent: role.tokens.accent },
    components: {},
    resources: { heading: collection.resources.heading },
  });
  assert.equal(resolve(() => { throw Error('invalid role theme'); }).id, collection.id);
  assert.equal(Theme.resolvePanelTheme(null, () => null, () => null), null);
});
test('a role portrait layer inherits collection window variants and can override individual slots', () => {
  const collection = { id: 'test.collection', components: { surface: 'worksite', button: 'sign', card: 'ticket' } };
  const role = { id: 'test.role', collectionLayer: { asset: 'portrait' }, components: { surface: 'default', button: 'default', card: 'notice' } };
  assert.deepEqual(Theme.resolvePanelTheme(null, () => collection, () => role).components, {
    surface: 'worksite', button: 'sign', card: 'notice',
  });
});
test('enabled collection themes load indexed artwork from payload and expose the shared desktop badge', t => {
  const {ManagedCharacterLibrary}=require('../../dist/runtime/platform/package-library.cjs');
  const {key}=require('../../dist/runtime/platform/package-contract.cjs');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pet-ui-theme-'));
  t.after(()=>cleanup(temp));
  const payload=path.join(temp,'payload');
  fs.mkdirSync(payload);
  const id='test.collection';
  const bytes=fs.readFileSync(path.join(root,'docs/package-examples/character/payload/body.png'));
  fs.writeFileSync(path.join(payload,'art.png'),bytes);
  const theme={...raw(),collectionId:id,scope:{collectionId:id},desktop:{badge:'art',actions:{feed:'art'}},
    assets:{art:{kind:'image',file:'art.png',sha256:digest(bytes)}},scene:{width:1920,height:1080,background:'art'}};
  fs.writeFileSync(path.join(payload,'theme.json'),JSON.stringify(theme),'utf8');
  fs.writeFileSync(path.join(payload,'collection.json'),JSON.stringify({format:'desket-collection-package',version:1,collectionId:id,
    name:'主题合集',members:[{characterId:'test.theme-role'}],entrypoints:{theme:'payload/theme.json'}}),'utf8');
  const manifest={packageType:'collection',packageId:id,contentManifest:'payload/collection.json'};
  const record={manifest,contentHash:'fixture',index:[{path:'payload/theme.json'},{path:'payload/art.png'}]};
  const library=Object.assign(Object.create(ManagedCharacterLibrary.prototype),{
    manager:{state:{records:[record],active:{[key(manifest)]:record.contentHash}},objectRoot:()=>temp},
    refresh(){},check(){},
  });
  const loaded=library.collectionTheme(id);
  assert.match(loaded.resources.art,/^data:image\/png;base64,/);
  assert.equal(Theme.resolvePanelTheme(null,()=>loaded,()=>null).badge,loaded.resources.art);
  assert.equal(loaded.resources[loaded.desktop.actions.feed],loaded.resources.art);
  assert.throws(()=>Theme.validate({...theme,desktop:{actions:{feed:'missing'}}},undefined,id),/素材引用不存在/);
  assert.throws(()=>Theme.validate({...theme,desktop:{actions:{launch:'art'}}},undefined,id),/未支持的字段/);
});
test('theme contract rejects incompatible versions, executable code and unregistered bindings/actions',()=>{for(const change of [r=>r.hostVersion=2,r=>r.scope.characterId='test.other',r=>r.script='evil.js',r=>r.components.button='ExternalButton',r=>r.runtime={component:'Script'},r=>r.runtime={component:'Action',action:'quit'},r=>r.runtime={component:'Text',binding:'secret.key'},r=>r.runtime={component:'Image',asset:'missing'},r=>r.tokens.accent='url(https://example.com)',r=>r.runtime.children=Array(21).fill({component:'Text',text:'a'})]){const r=raw();change(r);assert.throws(()=>Theme.validate(r,'test.theme-role'));}});
test('theme contract rejects resource traversal, unsupported files and excessive trees',()=>{for(const file of ['../bad.png','/root.png','D:/bad.png','https://example.com/a.png','ui/code.js']){const r=raw();r.assets.img={file,kind:'image',sha256:'0'.repeat(64)};assert.throws(()=>Theme.validate(r,'test.theme-role'));}const r=raw();let n=r.runtime;for(let i=0;i<8;i++){n.children=[{component:'Stack'}];n=n.children[0];}assert.throws(()=>Theme.validate(r,'test.theme-role'),/过深/);});
test('theme import validates hashes; installed damage falls back without disabling role launch',t=>{const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pet-ui-theme-'));t.after(()=>cleanup(temp));const src=path.join(temp,'source');require('../../tools/create-character-pack.cts').createStaticPack({root:src,image:path.join(root,'docs/package-examples/character/payload/body.png'),characterId:'test.theme-role',name:'主题测试伙伴'});let manifest=JSON.parse(fs.readFileSync(path.join(src,'character-pack.json')));manifest.presentation.ui='ui/theme.json';fs.mkdirSync(path.join(src,'ui'));const bytes=fs.readFileSync(path.join(root,'docs/package-examples/character/payload/body.png')),theme=raw();theme.assets.img={file:'ui/art.png',kind:'image',sha256:digest(bytes)};fs.writeFileSync(path.join(src,'ui/art.png'),bytes);fs.writeFileSync(path.join(src,'ui/theme.json'),JSON.stringify(theme));fs.writeFileSync(path.join(src,'character-pack.json'),JSON.stringify(manifest));assert.doesNotThrow(()=>new CharacterPack(src).validate());const library=new CharacterLibrary(path.join(temp,'profile'),{builtinRoot:null}),preview=library.preview(src);library.install(preview.token);const identity={characterId:'test.theme-role',version:'1.0.0'};assert.match(Theme.resolve(library,identity).theme.resources.img,/^data:image\/png;base64,/);const installed=library.versionRoot(identity.characterId,identity.version);fs.writeFileSync(path.join(installed,'ui/art.png'),'damaged');const fallback=Theme.resolve(library,identity);assert.equal(fallback.theme,null);assert.match(fallback.warning,/默认界面/);assert.doesNotThrow(()=>library.resolve(identity.characterId,identity.version));assert.doesNotThrow(()=>new CharacterPack(installed).validate({validateTheme:false}));assert.throws(()=>new CharacterPack(installed).validate(),/不一致/);
fs.writeFileSync(path.join(src,'ui/art.png'),'invalid');assert.throws(()=>library.preview(src),/不一致/);
});
test('theme rejects oversize files before reading bytes and checks image signatures',t=>{const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pet-ui-limit-'));t.after(()=>cleanup(temp));const r=raw(),file=path.join(temp,'image.png');fs.writeFileSync(file,Buffer.alloc(2*1024*1024+1));r.assets.img={file:'image.png',kind:'image',sha256:'0'.repeat(64)};fs.writeFileSync(path.join(temp,'theme.json'),JSON.stringify(r));const pack={manifest:{characterId:'test.theme-role',presentation:{ui:'theme.json'}},file:relative=>path.join(temp,relative)};assert.throws(()=>Theme.load(pack),/容量/);const bad=Buffer.from('not a PNG');fs.writeFileSync(file,bad);r.assets.img.sha256=digest(bad);fs.writeFileSync(path.join(temp,'theme.json'),JSON.stringify(r));assert.throws(()=>Theme.load(pack),/PNG素材/);});

