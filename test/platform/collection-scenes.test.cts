const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {pathToFileURL}=require('node:url');
const Scenes=require('../../dist/runtime/platform/collection-scenes.cjs');
const Backdrops=require('../../dist/runtime/scenario-backdrops.cjs');
const {createSceneMedia,placementsWithLayout}=require('../../dist/runtime/scenario-stage/assets.cjs');
const {scenePosition,sceneLayout,availableSceneMarks,sceneWindowSize}=require('../../dist/runtime/scene-positions.cjs');
const {placeSceneLayer}=require('../../src/renderer/workshop/scene-layer-order.ts');
const {CharacterPack}=require('../../dist/runtime/character-pack.cjs');
const {createStaticPack}=require('../../dist/runtime/character-pack-template.cjs');

test('collection scenes materialize shared scenery resources from the package',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-scenes-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'payload','art'),{recursive:true});
 fs.writeFileSync(path.join(root,'payload','art','room.jpg'),Buffer.from('room-art'));
 fs.writeFileSync(path.join(root,'payload','art','rain.ogg'),Buffer.from('rain'));
 const document=Scenes.validate({
  format:Scenes.FORMAT,version:Scenes.VERSION,collectionId:'example.collection',
  presentation:{canvas:[1600,1000],dialogue:{style:'panel',bounds:[5,72,90,24],text:[10,20,80,60]},composer:{align:'end',width:70}},
  dialogue:{frame:'payload/art/room.jpg',nameplate:'payload/art/room.jpg'},
  scenes:[{
   id:'break',group:'工地与公司',name:'雨天休息室',opening:'在休息室坐下。',
   scenery:{background:'payload/art/room.jpg',ambient:'payload/art/rain.ogg'},
   presentation:{dialogue:{nameplate:[0,-20,25,26]},composer:{edge:'top'}},
  }],
 },'example.collection');
 const [scene]=Scenes.resolve(root,document);
 assert.equal(scene.id,'break');
 assert.equal(scene.name,'雨天休息室');
 assert.match(scene.scenery.background,/^file:/);
 assert.match(scene.scenery.dialogue.frame,/^file:/);
 assert.match(scene.scenery.ambient,/^file:/);
 assert.deepEqual(scene.presentation,{
  canvas:[1600,1000],dialogue:{style:'panel',bounds:[5,72,90,24],text:[10,20,80,60],nameplate:[0,-20,25,26]},composer:{align:'end',width:70,edge:'top'},
 });
 const catalog=Backdrops.createCatalog([{...scene,collectionId:'example.collection'},{...scene,collectionId:'other.collection',name:'另一处休息室'}]);
 assert.equal(catalog.get('example.collection:break').name,'雨天休息室');
 assert.deepEqual(catalog.get('example.collection:break').presentation,scene.presentation);
 assert.equal(catalog.get('other.collection:break').name,'另一处休息室');
 assert.match(catalog.image('example.collection:break'),/^data:image\/jpeg;base64,/);
 assert.throws(()=>Scenes.resolve(root,document,[{path:'payload/art/room.jpg'}]),/pkg-collection-scenes/);
 assert.throws(()=>Scenes.resolve(root,{...document,dialogue:{...document.dialogue,frame:'payload/art/missing.png'}}),/pkg-collection-scenes/);
});

test('collection scenes validate presentation bounds and control values',()=>{
 const scene={id:'room',name:'房间',scenery:{background:'payload/room.png'}};
 const catalog={format:Scenes.FORMAT,version:Scenes.VERSION,collectionId:'example.collection',scenes:[scene]};
 for(const presentation of [
  {canvas:[1920,0]}, {canvas:[1920,320]}, {portrait:[80,0,30,90]},
  {dialogue:{bounds:[0,85,90,30]}}, {dialogue:{text:[0,-10,100,80]}},
  {composer:{width:110}}, {composer:{edge:'floating'}},
 ]) assert.throws(()=>Scenes.validate({...catalog,presentation},catalog.collectionId),/pkg-collection-scenes/);
 assert.throws(()=>Scenes.validate({...catalog,scenes:[{...scene,presentation:{dialogue:{style:'custom'}}}]},catalog.collectionId),/pkg-collection-scenes/);
 assert.throws(()=>Scenes.validate({...catalog,rolePortraits:{'example.role':{room:[60,0,60,80]}}},catalog.collectionId),/pkg-collection-scenes/);
 const formation={start:150,end:1050,floor:920,height:450,stance:'standing'};
 const validated=Scenes.validate({...catalog,scenes:[{...scene,layout:{formation}}]},catalog.collectionId).scenes[0];
 assert.deepEqual(placementsWithLayout([{characterId:'example.one'},{characterId:'example.two'}],validated.layout).map(role=>role.seat.center),[450,750]);
 assert.throws(()=>Scenes.validate({...catalog,scenes:[{...scene,layout:{formation:{...formation,end:100}}}]},catalog.collectionId),/pkg-collection-scenes/);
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
 const room={id:'room',context:{actions:['leanIn','kiss'],exits:[]},location:'home',name:'角色房间',scenery:{background:manifest.presentation.avatar},presentation:{composer:{align:'end'}}};
 const document={format:'desket-character-scenes',version:1,characterId,scenes:[room]};
 fs.writeFileSync(file,JSON.stringify(document));
 const pack=new CharacterPack(owner);
 pack.validate();
 const collectionId='example.collection';
 const shared=[{collectionId,id:'home',name:'集合客厅'},{collectionId,id:'rehearsal',script:[{speaker:characterId}]}];
 const image=pathToFileURL(path.join(owner,manifest.presentation.avatar)).href;
 const defaults={presentation:{canvas:[1920,1080],composer:{align:'center',edge:'bottom'}},dialogue:{frame:image,nameplate:image},rolePortraits:{[characterId]:{room:[20,15,40,70]}}};
 const single=Backdrops.createCatalog(shared,pack,defaults);
 assert.deepEqual(single.list().map(scene=>scene.id),['example.collection:home','character:example.role:room']);
 assert.deepEqual(single.forLocation('home').context.actions,['leanIn','kiss']);
 assert.deepEqual(single.exits(single.forLocation('home')),[]);
 assert.match(single.forLocation('home').scenery.background,/^file:/);
 assert.deepEqual(single.forLocation('home').scenery.dialogue,defaults.dialogue);
 assert.deepEqual(single.forLocation('home').presentation,{canvas:[1920,1080],portrait:[20,15,40,70],composer:{align:'end',edge:'bottom'}});
 assert.equal(Backdrops.createCatalog(shared,new CharacterPack(other)).forLocation('home').id,'example.collection:home');
 assert.throws(()=>Backdrops.createCatalog(shared).get('character:example.role:room'));
 assert.equal(Backdrops.createCatalog(shared).list().length,2);
 fs.writeFileSync(file,JSON.stringify({...document,scenes:[{...room,scenery:{background:'../other/body.png'}}]}));
 assert.throws(()=>new CharacterPack(owner).validate(),/pkg-collection-scenes/);
});

test('scene commands bind the current position and exits to the active reply and window',t=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'desket-scene-chat-'));
 t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true}));
 const catalog=Backdrops.createCatalog([
  {collectionId:'set',id:'home',name:'家',context:{actions:['kiss'],exits:[{sceneId:'garden',label:'去花园'}]}},
  {collectionId:'set',id:'garden',name:'花园',context:{exits:[]}},
 ]);
 const handlers=new Map(),event={sender:{}},sceneWindow={webContents:event.sender};
 const live={sceneWindow,sceneContext:{scene:'home'},sceneRestore:{}};
 const ports={dataDir,live,AIProbe:{},listen(){},handle:(name,fn)=>handlers.set(name,fn),
  characterPack:{manifest:{characterId:'actor'}},sceneCatalog:()=>catalog,sceneMedia:{attach:()=>()=>({})},
  sendChat:(_text,options)=>options.scene,replyInteraction:{current:{owner:sceneWindow,id:'active',source:'chat'}}};
 require('../../dist/runtime/role-service-commands.cjs').registerServiceCommands(ports);
 require('../../dist/runtime/role-chat-commands.cjs').registerChatCommands(ports);
 const position={sceneKey:'set:home',mark:'窗边',position:[.2,0],scale:1.25};
 assert.equal(handlers.get('scene:context')(event,position).ok,true);
 const scene=handlers.get('chat:send')(event,'看这里');
 assert.deepEqual(scene.position,[.2,0]);
 assert.deepEqual(scene.actions,['kiss']);
 assert.deepEqual(scene.choices,['set:garden']);
 const change=replyId=>handlers.get('scene:backdrop')(event,{replyId,sceneId:'set:garden'});
 assert.throws(()=>change('stale'),/切换/);
 assert.equal(change('active').name,'花园');
 assert.equal(handlers.get('scene:context')(event,position).ok,false);
 const next=handlers.get('chat:send')(event,'到了吗');
 assert.equal(next.key,'set:garden');
 assert.deepEqual(next.choices,[]);
 assert.equal(next.scale,1);
});

test('drag offsets persist by scene and character and can be reset',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-scene-pos-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 assert.equal(scenePosition(root,'home','example.one'),null);
 scenePosition(root,'home','example.one',[.15,-.2]);
 assert.deepEqual(scenePosition(root,'home','example.one'),[.15,-.2]);
 assert.equal(scenePosition(root,'work','example.one'),null);
 assert.equal(scenePosition(root,'home','example.two'),null);
 assert.throws(()=>scenePosition(root,'home','example.one',[1.5,0]));
 scenePosition(root,'home','example.one',null);
 assert.equal(scenePosition(root,'home','example.one'),null);
});

test('layer layouts migrate positions and preserve marks for absent cast members',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-scene-layers-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const unlocked={position:false,scale:false};
 const actor='example.one', other='example.two';
 scenePosition(root,'home',actor,[.15,-.2]);
 const migrated=sceneLayout(root,'home',[actor,other]);
 assert.deepEqual(migrated.layers[actor].transform,{position:[.15,-.2],scale:1});
 const mark={position:[.3,.1],scale:1.2};
 migrated.layers[actor].marks={窗边:mark};
 sceneLayout(root,'home',[actor,other],migrated);
 sceneLayout(root,'home',[other],{locks:{position:true,scale:false},layers:{}});
 const saved=sceneLayout(root,'home',[actor,other]);
 assert.deepEqual(saved.layers[actor].marks.窗边,mark);
 assert.deepEqual(availableSceneMarks(saved,actor),[]);
 assert.deepEqual(availableSceneMarks({...saved,locks:unlocked},actor),['窗边']);
 assert.throws(()=>sceneLayout(root,'home',[other],migrated));
 assert.deepEqual(sceneWindowSize({width:1550,height:800},960),{width:960,height:586,useContentSize:true});
});

test('scene layouts preserve front-to-back stack order and layer visibility across cast changes',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-scene-stack-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const locks={position:false,scale:false};
 const actor='example.one', other='example.two', foreground='scenery:foreground', background='scenery:background';
 const ids=[actor,other,foreground,background], order=[foreground,other,actor,background];
 const layer={transform:{position:[0,0],scale:1},locks,marks:{},hidden:true};
 sceneLayout(root,'home',ids,{locks,layers:{[actor]:layer},order});
 assert.deepEqual(sceneLayout(root,'home',ids).order,order);
 assert.equal(sceneLayout(root,'home',ids).layers[actor].hidden,true);
 const subset=[actor,foreground,background];
 assert.deepEqual(sceneLayout(root,'home',subset).order,[foreground,actor,background]);
 sceneLayout(root,'home',subset,{locks,layers:{[actor]:layer},order:[actor,foreground,background]});
 assert.deepEqual(sceneLayout(root,'home',ids).order,[actor,other,foreground,background]);
 assert.throws(()=>sceneLayout(root,'home',ids,{locks,layers:{},order:[actor,actor]}));
 assert.throws(()=>sceneLayout(root,'home',ids,{locks,layers:{},order:['outside']}));
});

test('layer locks and mark orders survive saving with a different cast',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-scene-marks-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const actor='example.one', other='example.two', table='scenery:foreground';
 const ids=[actor,other,table];
 const locks={position:false,scale:false};
 const transform={position:[0,0],scale:1};
 const layer={transform,locks,locked:true,marks:{桌前:{...transform,order:[actor,table,other]},桌后:{...transform,order:[table,actor,other]},旧点位:transform}};
 const saved={locks,layers:{[actor]:layer},order:ids};
 sceneLayout(root,'home',ids,saved);
 const withSmallerCast=sceneLayout(root,'home',[actor,table]);
 assert.deepEqual(withSmallerCast.layers[actor],layer);
 assert.deepEqual(availableSceneMarks(withSmallerCast,actor),[]);
 withSmallerCast.layers[actor].locked=false;
 sceneLayout(root,'home',[actor,table],withSmallerCast);
 const reloaded=sceneLayout(root,'home',ids);
 assert.deepEqual(availableSceneMarks(reloaded,actor),['桌前','桌后','旧点位']);
 assert.deepEqual(reloaded.layers[actor].marks.桌前.order,[actor,table,other]);
 for(const order of [[table], [actor,table,actor], [actor,1]]){
  assert.throws(()=>sceneLayout(root,'home',ids,{...saved,layers:{[actor]:{...layer,marks:{invalid:{...transform,order}}}}}));
 }
});

test('mark playback restores table depth while preserving unrelated layer order',()=>{
 const actor='example.one', other='example.two', newActor='example.three';
 const table='scenery:foreground', background='scenery:background';
 const front=[actor,other,table,background];
 const behind=[table,actor,other,background];
 const playback=[newActor,table,other,actor,background];
 const moved=placeSceneLayer(playback,actor,front);
 assert.deepEqual(moved,[newActor,actor,table,other,background]);
 assert.deepEqual(placeSceneLayer(moved,actor,behind),[newActor,table,actor,other,background]);
 const smallerCast=[table,actor,background];
 assert.deepEqual(placeSceneLayer(smallerCast,actor,front),[actor,table,background]);
 assert.equal(placeSceneLayer(smallerCast,actor,behind),smallerCast);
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
 for(const origin of ['null','file://','https://example.org']){
  const image=await handle(new Request(url,{headers:{Origin:origin}}));
  assert.equal(image.headers.get('Access-Control-Allow-Origin'),origin.startsWith('https:')?null:origin);
 }
 assert.equal((await handle(new Request('desket-asset://stage/room.png'))).status,404);
 window.emit('closed');
 assert.equal((await handle(new Request(url))).status,404);
});

test('scene exits resolve within their own collection and filter missing and scripted destinations',()=>{
 const catalog=Backdrops.createCatalog([
  {collectionId:'a',id:'hall',context:{exits:['room','missing','stage','hall'].map(sceneId=>({sceneId,label:sceneId}))}},
  {collectionId:'a',id:'room'},{collectionId:'b',id:'room'},{collectionId:'a',id:'stage',script:[]},
 ]);
 assert.deepEqual(catalog.exits(catalog.get('a:hall')),[{sceneId:'a:room',label:'room'}]);
});
