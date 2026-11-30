// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {ReplyInteractionGuard}=require('../dist/runtime/reply-interaction.cjs');
const source=fs.readFileSync(require.resolve('../dist/runtime/main.cjs'),'utf8');
const bindInteraction=require('./helpers/interaction.cts');
const reply={id:'answer-1',source:'chat',text:'First. Second.',playbackVersion:1};

test('request completion leaves the whole reply protected through pauses and intermediate sentences',()=>{
  const guard=new ReplyInteractionGuard();assert.equal(guard.blocked(true),true);
  guard.begin('desktop',reply);assert.equal(guard.blocked(false),true);
  for(const phase of ['prepare','play','complete','pause','resume']){
    assert.equal(guard.progress('desktop',{id:reply.id,version:1,phase,offset:reply.text.length}),false);
    assert.equal(guard.blocked(),true);
  }
  assert.equal(guard.progress('desktop',{id:reply.id,version:1,phase:'end',offset:6}),false);
  assert.equal(guard.progress('desktop',{id:reply.id,version:1,phase:'end',offset:reply.text.length}),true);
  assert.equal(guard.blocked(),false);
});
test('old owners, IDs and versions cannot unlock a newer reply',()=>{
  const guard=new ReplyInteractionGuard(),scene={};guard.begin(scene,reply);
  assert.equal(guard.finish({},reply.id),false);assert.equal(guard.finish(scene,'other'),false);
  assert.equal(guard.progress(scene,{id:reply.id,version:2,phase:'close'}),false);
  guard.begin(scene,{...reply,id:'answer-2'});
  assert.equal(guard.finish(scene,reply.id),false);assert.equal(guard.blocked(),true);
  assert.equal(guard.finish(scene,'answer-2'),true);assert.equal(guard.finish(scene,'answer-2'),false);
});
test('fallbacks are protected and cancellation or window teardown releases only its owner',()=>{
  const guard=new ReplyInteractionGuard(),scene={};guard.begin(scene,{...reply,source:'local-fallback'});
  assert.equal(guard.clear('desktop'),false);assert.equal(guard.blocked(),true);
  assert.equal(guard.clear(scene),true);guard.begin('desktop',reply);
  assert.equal(guard.progress('desktop',{id:reply.id,version:1,phase:'close',offset:0}),true);
  guard.begin(scene,reply);guard.clear();assert.equal(guard.blocked(),false);
  guard.begin(scene,{...reply,source:'interaction'});assert.equal(guard.blocked(),false);
  guard.begin(scene,{...reply,text:''});assert.equal(guard.blocked(),false);
});
test('body entrypoints stop before generating lines, consuming special replies or opening a window',()=>{
  const guard=new ReplyInteractionGuard();
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},replyInteraction:guard,chatController:null,quitting:false,touchWaiter:{pending:null}};
  bindInteraction(box);
  vm.runInNewContext(source.slice(source.indexOf('function beginTouch('),source.indexOf('\nfunction floatBounds(')),box);
  vm.runInNewContext(source.slice(source.indexOf('function openScene('),source.indexOf('\nfunction ',source.indexOf('function openScene(')+10)),box);
  for(const waiting of [true,false]){
    box.chatController=waiting?{}:null;guard.begin('desktop',reply);
    assert.equal(box.beginTouch('crown').bodyInteractionBlocked,true);
    assert.equal(box.openScene('crown').bodyInteractionBlocked,true);
  }
});

for(const owner of ['desktop',{}])for(const sourceName of ['interaction','touch-api','local-edited'])test('body reply '+sourceName+' blocks rapid clicks until its entire playback ends on '+(typeof owner==='string'?owner:'scene'),()=>{
  const guard=new ReplyInteractionGuard(),line={...reply,id:'touch-first',source:sourceName,bodyInteraction:true};
  guard.begin(owner,line);
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},replyInteraction:guard,chatController:null,touchWaiter:{pending:null}};
  bindInteraction(box);
  vm.runInNewContext(source.slice(source.indexOf('function beginTouch('),source.indexOf('\nfunction floatBounds(')),box);
  for(let i=0;i<20;i++)assert.equal(box.beginTouch(i%2?'crown':'chest').bodyInteractionBlocked,true);
  assert.equal(guard.current.id,line.id);
  guard.progress(owner,{id:line.id,version:1,phase:'end',offset:6});assert.equal(guard.blocked(),true);
  guard.progress(owner,{id:line.id,version:1,phase:'end',offset:line.text.length});assert.equal(guard.blocked(),false);
});

test('pending library response ignores later body clicks without replacing the first request',()=>{
  const token={request:{part:'crown'}},box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},replyInteraction:new ReplyInteractionGuard(),chatController:null,touchWaiter:{pending:token}};
  bindInteraction(box);
  vm.runInNewContext(source.slice(source.indexOf('function beginTouch('),source.indexOf('\nfunction floatBounds(')),box);
  for(let i=0;i<20;i++)assert.equal(box.beginTouch('chest').bodyInteractionBlocked,true);
  assert.equal(box.touchWaiter.pending,token);
});

for(const scene of [false,true])test('first accepted touch acquires the playback lock before later IPC clicks '+(scene?'in scene':'on desktop'),()=>{
  const guard=new ReplyInteractionGuard(),window=scene?{}:null;let consumed=0;
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},crypto:require('node:crypto'),Date,replyInteraction:guard,chatController:null,touchWaiter:{pending:null},touchGenerator:null,touchLibrary:null,sceneSession:null,sceneWindow:window,sceneContext:null,bathSession:null,lastInteraction:0,
    currentPose:()=> 'standing',sceneStats:()=>({}),state:{},S:{partInteract:()=>{consumed++;return {part:'crown',text:'先听完。再来。'};}},persist(){},broadcast(){},chatDelivery:()=>({}),speak:line=>guard.begin(scene?window:'desktop',line)};
  bindInteraction(box);
  vm.runInNewContext(source.slice(source.indexOf('function beginTouch('),source.indexOf('\nfunction floatBounds(')),box);
  const first=box.beginTouch('crown');assert.equal(first.bodyInteraction,true);assert.ok(first.id);assert.equal(guard.current.id,first.id);
  if(scene)assert.equal(box.sceneContext.id,first.id);
  for(let i=0;i<20;i++)assert.equal(box.beginTouch('chest').bodyInteractionBlocked,true);
  assert.equal(consumed,1);guard.finish(scene?window:'desktop',first.id);
  assert.notEqual(box.beginTouch('chest').id,first.id);assert.equal(consumed,2);
});
test('scene completion IPC validates window ownership and ignores delayed prior replies',()=>{
  const guard=new ReplyInteractionGuard(),scene={webContents:{}},handlers=new Map();let updates=0;
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},replyInteraction:guard,sceneWindow:scene,listen:(name,fn)=>handlers.set(name,fn),broadcast:()=>updates++};
  const start=source.indexOf("  listen('reply:playback-end'");
  vm.runInNewContext(source.slice(start,source.indexOf('\n',start)),box);
  const end=handlers.get('reply:playback-end');guard.begin(scene,reply);
  end({sender:{}},reply.id);end({sender:scene.webContents},'old');assert.equal(updates,0);
  end({sender:scene.webContents},reply.id);assert.equal(updates,1);assert.equal(guard.blocked(),false);
});
test('easter egg locks persist through every sentence, pause and early close until the whole reply ends',()=>{
  const guard=new ReplyInteractionGuard(),line={...reply,source:'pose-repeat-easter-egg'};
  guard.begin('desktop',line);assert.equal(guard.exclusive(),true);assert.equal(guard.blocked(),true);
  for(const phase of ['prepare','play','complete','pause','resume','close','end']){
    assert.equal(guard.progress('desktop',{id:line.id,version:1,phase,offset:6}),false);
    assert.equal(guard.exclusive(),true);
  }
  guard.progress('desktop',{id:line.id,version:1,phase:'end',offset:line.text.length});
  assert.equal(guard.exclusive(),false);assert.equal(guard.blocked(),false);
  guard.begin('desktop',reply);assert.equal(guard.exclusive(),false);assert.equal(guard.blocked(),true);
});
test('easter egg locks reject drag IPC, menu actions and new chats before doing any work',async()=>{
  const guard=new ReplyInteractionGuard();guard.begin('desktop',{...reply,source:'pose-repeat-easter-egg'});
  const handlers=new Map(),snapshot={locked:true};
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},replyInteraction:guard,quitting:false,characterPack:{manifest:{name:'测试伙伴'}},snapshot:()=>snapshot,fromPet:()=>true,state:{settings:{}},listen:(name,fn)=>handlers.set(name,fn)};
  const start=source.indexOf("  listen('drag:start'");
  vm.runInNewContext(source.slice(start,source.indexOf("  handle('drag:end'",start)),box);
  handlers.get('drag:start')({},{});
  const menu=source.indexOf("  listen('pet:menu'");
  vm.runInNewContext(source.slice(menu,source.indexOf('\n',menu)),box);handlers.get('pet:menu')();
  bindInteraction(box);
  for(const name of ['doAction','openMini']){
    const start=source.indexOf('function '+name+'(');
    vm.runInNewContext(source.slice(start,source.indexOf('\nfunction ',start+10)),box);
  }
  assert.equal(box.doAction('rest'),snapshot);assert.equal(box.openMini(),undefined);
  // Exercise the migrated production transaction with only its entry-guard ports.
  box.sendChat=(...args)=>require('../dist/runtime/plugins/dialogue-transaction.cjs').sendChat(box,...args);
  assert.match((await box.sendChat('你好')).error,/测试伙伴.*说完/);
});

test('active DLC blocks production body, scene, daily action and free chat entrypoints',async()=>{
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:{id:'story'}}};
  bindInteraction(box);
  for(const name of ['beginTouch','openScene','doAction']){const start=source.indexOf('function '+name+'(');vm.runInNewContext(source.slice(start,source.indexOf('\nfunction ',start+10)),box);}
  box.sendChat=(...args)=>require('../dist/runtime/plugins/dialogue-transaction.cjs').sendChat(box,...args);
  assert.equal(box.beginTouch('chest').bodyInteractionBlocked,true);assert.equal(box.openScene('crown').bodyInteractionBlocked,true);assert.match(box.doAction('rest').error,/剧情/);assert.match((await box.sendChat('你好')).error,/剧情/);
});
