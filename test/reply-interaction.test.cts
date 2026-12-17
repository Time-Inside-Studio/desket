// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {ReplyInteractionGuard}=require('../dist/runtime/reply-interaction.cjs');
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
  box.beginTouch=box.roleInteraction.beginTouch;
  box.touchWaiter=box.roleInteraction.touchWaiter;
  const scene=require('../dist/runtime/plugins/scene-runtime.cjs').createSceneRuntime({BrowserWindow:class{},screen:{},root:__dirname});
  for(const waiting of [true,false]){
    box.chatController=waiting?{}:null;guard.begin('desktop',reply);
    assert.equal(box.beginTouch('crown').bodyInteractionBlocked,true);
    assert.equal(scene.open(box,'crown').bodyInteractionBlocked,true);
  }
});

for(const owner of ['desktop',{}])for(const sourceName of ['interaction','touch-api','local-edited'])test('body reply '+sourceName+' blocks rapid clicks until its entire playback ends on '+(typeof owner==='string'?owner:'scene'),()=>{
  const guard=new ReplyInteractionGuard(),line={...reply,id:'touch-first',source:sourceName,bodyInteraction:true};
  guard.begin(owner,line);
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},replyInteraction:guard,chatController:null,touchWaiter:{pending:null}};
  bindInteraction(box);
  box.beginTouch=box.roleInteraction.beginTouch;
  for(let i=0;i<20;i++)assert.equal(box.beginTouch(i%2?'crown':'chest').bodyInteractionBlocked,true);
  assert.equal(guard.current.id,line.id);
  guard.progress(owner,{id:line.id,version:1,phase:'end',offset:6});assert.equal(guard.blocked(),true);
  guard.progress(owner,{id:line.id,version:1,phase:'end',offset:line.text.length});assert.equal(guard.blocked(),false);
});

test('pending library response ignores later body clicks without replacing the first request',()=>{
  const token={request:{part:'crown'}},box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},replyInteraction:new ReplyInteractionGuard(),chatController:null,touchWaiter:{pending:token}};
  bindInteraction(box);
  box.beginTouch=box.roleInteraction.beginTouch;
  for(let i=0;i<20;i++)assert.equal(box.beginTouch('chest').bodyInteractionBlocked,true);
  assert.equal(box.touchWaiter.pending,token);
});

for(const scene of [false,true])test('first accepted touch acquires the playback lock before later IPC clicks '+(scene?'in scene':'on desktop'),()=>{
  const guard=new ReplyInteractionGuard(),window=scene?{}:null;let consumed=0;
  const box={edgePeek:null,headSeatVisual:null,recoverEdgePeek(){},worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},storyRuntime:{active:null},crypto:require('node:crypto'),Date,replyInteraction:guard,chatController:null,touchWaiter:{pending:null},touchGenerator:null,touchLibrary:null,sceneSession:null,sceneWindow:window,sceneContext:null,bathSession:null,lastInteraction:0,
    currentPose:()=> 'standing',sceneStats:()=>({}),state:{},S:{partInteract:()=>{consumed++;return {part:'crown',text:'先听完。再来。'};}},persist(){},broadcast(){},chatDelivery:()=>({}),speak:line=>guard.begin(scene?window:'desktop',line)};
  bindInteraction(box);
  box.beginTouch=box.roleInteraction.beginTouch;
  const first=box.beginTouch('crown');assert.equal(first.bodyInteraction,true);assert.ok(first.id);assert.equal(guard.current.id,first.id);
  if(scene)assert.equal(box.sceneContext.id,first.id);
  for(let i=0;i<20;i++)assert.equal(box.beginTouch('chest').bodyInteractionBlocked,true);
  assert.equal(consumed,1);guard.finish(scene?window:'desktop',first.id);
  assert.notEqual(box.beginTouch('chest').id,first.id);assert.equal(consumed,2);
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
