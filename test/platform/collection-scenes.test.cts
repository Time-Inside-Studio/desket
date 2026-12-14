// @ts-nocheck
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {pathToFileURL}=require('node:url');
const Scenes=require('../../dist/runtime/platform/collection-scenes.cjs');
const Backdrops=require('../../dist/runtime/scenario-backdrops.cjs');
const {createSceneMedia}=require('../../dist/runtime/scenario-stage/assets.cjs');
const {CharacterPack}=require('../../dist/runtime/character-pack.cjs');
const {createStaticPack}=require('../../dist/runtime/character-pack-template.cjs');

test('collection scenes materialize shared scenery resources from the package',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-scenes-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'payload','art'),{recursive:true});
 fs.writeFileSync(path.join(root,'payload','art','room.jpg'),Buffer.from('room-art'));
 fs.writeFileSync(path.join(root,'payload','art','rain.ogg'),Buffer.from('rain'));
 const document=Scenes.validate({
  format:Scenes.FORMAT,version:Scenes.VERSION,collectionId:'example.collection',scenes:[{
   id:'break',group:'工地与公司',name:'雨天休息室',opening:'在休息室坐下。',
   scenery:{background:'payload/art/room.jpg',dialogue:{frame:'payload/art/room.jpg',nameplate:'payload/art/room.jpg'},ambient:'payload/art/rain.ogg'},
  }],
 },'example.collection');
 const [scene]=Scenes.resolve(root,document);
 assert.equal(scene.id,'break');
 assert.equal(scene.name,'雨天休息室');
 assert.match(scene.scenery.background,/^file:/);
 assert.match(scene.scenery.dialogue.frame,/^file:/);
 assert.match(scene.scenery.ambient,/^file:/);
 const catalog=Backdrops.createCatalog([{...scene,collectionId:'example.collection'},{...scene,collectionId:'other.collection',name:'另一处休息室'}]);
 assert.equal(catalog.get('example.collection:break').name,'雨天休息室');
 assert.equal(catalog.get('other.collection:break').name,'另一处休息室');
 assert.match(catalog.image('example.collection:break'),/^data:image\/jpeg;base64,/);
 assert.throws(()=>Scenes.resolve(root,document,[{path:'payload/art/room.jpg'}]),/pkg-collection-scenes/);
});

test('collection scenes reject resources outside the package',()=>{
 assert.throws(()=>Scenes.validate({
  format:Scenes.FORMAT,version:Scenes.VERSION,collectionId:'example.collection',scenes:[{
   id:'break',group:'集合',name:'场景',opening:'开始',scenery:{background:'../room.jpg'},
  }],
 },'example.collection'),/pkg-collection-scenes/);
});

test('collection scripts validate stage cues and publish the required cast', () => {
 const script=[{speaker:'example.a',text:'准备好了。',camera:'wide',voice:'greeting'},{speaker:'example.b',action:'点头',motion:'nod',waitFor:'continue'}];
 const scene={id:'break', name:'休息室', scenery:{background:'payload/room.png'}, script};
 const manifest={format:Scenes.FORMAT,version:Scenes.VERSION,collectionId:'example.collection',scenes:[scene]};
 const validated=Scenes.validate(manifest,manifest.collectionId).scenes[0];
 assert.deepEqual(validated.script,script);
 const catalog=Backdrops.createCatalog([{...validated,collectionId:manifest.collectionId}]);
 assert.deepEqual(catalog.list()[0].scriptCast,['example.a','example.b']);
 assert.equal(catalog.list()[0].script,undefined);
 assert.throws(()=>Scenes.validate({...manifest,scenes:[{...scene,script:[{...script[0],camera:'unknown'}]}]},manifest.collectionId),/pkg-collection-scenes/);
 assert.throws(()=>Scenes.validate({...manifest,scenes:[{...scene,script:[{...script[0],voice:'../greeting.ogg'}]}]},manifest.collectionId),/pkg-collection-scenes/);
});

test('single chat opens only the current character’s private scenery and keeps scripted scenes on the group stage', t => {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-character-scenes-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const characterId='example.role', owner=path.join(root,'owner'), other=path.join(root,'other');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
 createStaticPack({root:owner,data:png,characterId,name:'Owner'});
 createStaticPack({root:other,data:png,characterId:'example.other',name:'Other'});
 const manifestFile=path.join(owner,'character-pack.json');
 const manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8'));
 manifest.entrypoints.scenes='scenes.json';
 fs.writeFileSync(manifestFile,JSON.stringify(manifest));
 const file=path.join(owner,'scenes.json');
 const room={id:'room',location:'home',name:'角色房间',scenery:{background:manifest.presentation.avatar}};
 const document={format:'desket-character-scenes',version:1,characterId,scenes:[room]};
 fs.writeFileSync(file,JSON.stringify(document));
 const pack=new CharacterPack(owner);
 pack.validate();
 const collectionId='example.collection';
 const shared=[{collectionId,id:'home',name:'集合客厅'},{collectionId,id:'rehearsal',script:[{speaker:characterId}]}];
 const single=Backdrops.createCatalog(shared,pack);
 assert.deepEqual(single.list().map(scene=>scene.id),['example.collection:home','character:example.role:room']);
 assert.match(single.forLocation('home').scenery.background,/^file:/);
 assert.equal(Backdrops.createCatalog(shared,new CharacterPack(other)).forLocation('home').id,'example.collection:home');
 assert.throws(()=>Backdrops.createCatalog(shared).get('character:example.role:room'));
 assert.equal(Backdrops.createCatalog(shared).list().length,2);
 fs.writeFileSync(file,JSON.stringify({...document,scenes:[{...room,scenery:{background:'../other/body.png'}}]}));
 assert.throws(()=>new CharacterPack(owner).validate(),/pkg-collection-scenes/);
});

test('the stage protocol serves registered media only until its window closes', async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-stage-media-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'room.png');
 fs.writeFileSync(file,'scene fixture','utf8');
 const {attach,respond:handle}=createSceneMedia();
 const window=new EventEmitter();
 const expose=attach(window);
 const url=expose(pathToFileURL(file).href);
 assert.match(url,/^desket-asset:\/\/stage\/[^/]+$/);
 const response=await handle(new Request(url));
 assert.equal(response.headers.get('Content-Type'),'image/png');
 assert.equal(await response.text(),'scene fixture');
 assert.equal((await handle(new Request('desket-asset://stage/room.png'))).status,404);
 window.emit('closed');
 assert.equal((await handle(new Request(url))).status,404);
});
