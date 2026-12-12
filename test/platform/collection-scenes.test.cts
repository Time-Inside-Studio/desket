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
const {createStageMedia}=require('../../dist/runtime/scenario-stage/assets.cjs');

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

test('the stage protocol serves registered media only until its window closes', async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-stage-media-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'room.png');
 fs.writeFileSync(file,'scene fixture','utf8');
 let handle;
 const protocol={handle(_scheme,handler){handle=handler;}};
 const window=new EventEmitter();
 const expose=createStageMedia(protocol).attach(window);
 const url=expose(pathToFileURL(file).href);
 assert.match(url,/^desket-asset:\/\/stage\/[^/]+$/);
 const response=await handle(new Request(url));
 assert.equal(response.headers.get('Content-Type'),'image/png');
 assert.equal(await response.text(),'scene fixture');
 assert.equal((await handle(new Request('desket-asset://stage/room.png'))).status,404);
 window.emit('closed');
 assert.equal((await handle(new Request(url))).status,404);
});
