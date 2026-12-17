// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const G=require('../dist/runtime/geometry.cjs'),EdgeEvents=require('../dist/runtime/edge-events-factory.cjs').createEdgeEvents({behavior:require('./fixtures/companion.cts').pack.read('behavior')});
const {EdgeInteraction}=require('../dist/runtime/edge-interaction.cjs');
const {ReplyInteractionGuard}=require('../dist/runtime/reply-interaction.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../src/runtime/desktop.cts'),'utf8');

function fixture(){
  let bounds={x:300,y:100,width:300,height:400},clock=10000;
  const cursor={x:450,y:300},visible={x:30,y:40,width:200,height:300},area={x:0,y:0,width:1000,height:800};
  const updates=[],sent=[],pages=[],handlers=new Map(),clears=[];
  const old={id:'old-chat',text:'Previous reply',source:'chat'},history=[{role:'assistant',content:old.text}];
  const box={edgePeek:null,nativePeekBounds:null,headSeatVisual:null,headSeatWaiter:null,maybePeek:()=>false,worldRole:null,worldVisual:null,worldSpeechReceipts:new Map(),worldEdge:x=>x||{x:0,y:0},cancelDesktopInteraction(){},Date:{now:()=>clock},pet:{isDestroyed:()=>false,getBounds:()=>({...bounds}),webContents:{send:(...args)=>pages.push(args)}},
    state:{settings:{lockPosition:false,behaviorMode:'fixed'},history},hit:null,EdgeEvents,replyInteraction:new ReplyInteractionGuard(),
    G:{...G,silhouette:()=>({...visible})},S:{sleeping:()=>false},
    drag:{cursor,bounds:{...bounds},visible,pose:'standing',distance:0,revision:0,active:false,edge:new EdgeInteraction('standing',cursor)},
    lastSpeech:old,speechWanted:true,speechHovered:true,composerWanted:true,composerDraft:'Unsaved draft',
    chatController:null,touchGenerator:null,touchLibrary:null,bathSession:null,suspended:false,quitting:false,manualDragTest:false,
    lastEdgeSpeech:-Infinity,lastEdgeEvent:null,visualEffects:{clear:()=>clears.push(clock)},orientation:{attend(){}},
    areaFor:()=>area,canEdgePose:()=>false,movePet:(x,y)=>{bounds={...bounds,x,y};},dragMotion:()=>({}),publishMotion(){},
    broadcast:()=>updates.push({lastSpeech:box.lastSpeech,composerWanted:box.composerWanted,active:box.drag?.active}),
    touchSetup:()=>({context:{}}),speak:result=>{sent.push(result);box.lastSpeech={...result,id:'new-'+sent.length};box.speechWanted=true;},
    screen:{getCursorScreenPoint:()=>({...box.drag.lastCursor})},windowMover:{end(){}},place:b=>b,
    mover:{reset(){}},motionView:x=>x,currentPose:()=>box.state.settings.pose,direction:1,dialogueComposition:{seated:()=>false},
    remember(){},persist(){},listen:(name,fn)=>handlers.set(name,fn),syncFloats(){},
    speechWindow:{webContents:{}},desktopSession:null
  };
  require('./helpers/interaction.cts')(box);
  vm.runInNewContext(source.slice(source.indexOf('function discardLineAppearance('),source.indexOf('const reminderReceipts=')),box);
  vm.runInNewContext(source.slice(source.indexOf('function edgeReply('),source.indexOf('function tick(')),box);
  vm.runInNewContext(source.slice(source.indexOf("  listen('speech:close'"),source.indexOf("  listen('pet:anchors'")),box);
  return {box,updates,sent,pages,handlers,clears,history,old,advance:ms=>clock+=ms};
}

test('world speech waits through the readable hold until the full reply ends',()=>{
  const {box,handlers,old}=fixture(),receipts=[];
  box.worldSpeechReceipts.set(old.id,{finish:status=>receipts.push(status)});
  const page=handlers.get('speech:page'),event={sender:box.speechWindow.webContents};
  page(event,{id:old.id,version:old.playbackVersion||1,seq:1,elapsed:100,offset:old.text.length,phase:'complete'});
  assert.deepEqual(receipts,[]);
  page(event,{id:old.id,version:old.playbackVersion||1,seq:2,elapsed:2000,offset:old.text.length,phase:'end'});
  assert.deepEqual(receipts,['presented']);
});
test('clicks, jitter and locked drags keep the reply and composer; a real drag dismisses once',()=>{
  const {box,updates,clears,history,old}=fixture();
  box.updateDrag({x:453,y:302});
  assert.equal(box.lastSpeech,old);assert.equal(box.composerWanted,true);assert.equal(updates.length,0);
  box.state.settings.lockPosition=true;box.updateDrag({x:460,y:300});assert.equal(updates.length,0);
  box.state.settings.lockPosition=false;box.updateDrag({x:456,y:300});
  assert.equal(box.lastSpeech,null);assert.equal(box.speechWanted,false);assert.equal(box.speechHovered,false);
  assert.equal(box.composerWanted,false);assert.equal(box.composerDraft,'Unsaved draft');
  assert.equal(box.state.history,history);assert.equal(history[0].content,old.text);assert.equal(updates[0].active,true);
  box.updateDrag({x:480,y:300});assert.equal(updates.length,1);assert.equal(clears.length,1);
  box.endDrag();assert.equal(box.lastSpeech,null);
});

for(const [event,cursor] of [['edge-left',{x:0,y:300}],['edge-right',{x:1100,y:300}],['edge-top',{x:450,y:0}]]){
  test('chat followed by a drag plays only the matching '+event+' response on drop',()=>{
    const {box,sent}=fixture();box.updateDrag(cursor);
    assert.equal(box.drag.edge.event,event);assert.equal(box.lastSpeech,null);assert.equal(sent.length,0);
    box.endDrag();assert.equal(sent.length,1);assert.equal(sent[0].event,event);assert.equal(sent[0].text,EdgeEvents.local[event]);
  });
}

test('cancelling a drag leaves old chat dismissed without playing its queued edge response',()=>{
  const {box,sent}=fixture();box.updateDrag({x:0,y:300});box.endDrag(true);
  assert.equal(box.lastSpeech,null);assert.equal(box.composerWanted,false);assert.equal(sent.length,0);
});
test('easter egg playback IPC ignores early termination and unlocks only on its own final end',()=>{
  const {box,handlers}=fixture(),line={id:'egg',text:'站起来。再坐下。',source:'pose-repeat-easter-egg'};
  box.speak(line);const current=box.lastSpeech;
  box.replyInteraction.begin('desktop',current);
  const sender={sender:box.speechWindow.webContents};
  const page={id:current.id,version:1,seq:1,elapsed:100,offset:1,phase:'play',speaking:true};
  handlers.get('speech:page')(sender,page);
  handlers.get('speech:close')(sender,current.id);
  for(const phase of ['close','end'])handlers.get('speech:page')(sender,{...page,seq:2,phase});
  assert.equal(box.replyInteraction.exclusive(),true);assert.equal(box.speechWanted,true);
  assert.equal(box.speechWindow.__progress.ended,false);
  handlers.get('speech:page')(sender,{...page,seq:3,elapsed:5000,offset:current.text.length,phase:'end',speaking:false});
  assert.equal(box.replyInteraction.exclusive(),false);assert.equal(box.replyInteraction.blocked(),false);
});

test('pending chat is not aborted and blocks the edge response; a newly delivered reply survives later drag samples',()=>{
  const {box,sent}=fixture();const controller={abort:()=>assert.fail('drag must not abort chat')};box.chatController=controller;
  box.updateDrag({x:0,y:300});assert.equal(box.chatController,controller);box.endDrag();assert.equal(sent.length,0);
  const next=fixture();next.box.updateDrag({x:460,y:300});
  next.box.speak({text:'Newly arrived reply',source:'chat'});const reply=next.box.lastSpeech;
  next.box.updateDrag({x:480,y:300});next.box.endDrag();assert.equal(next.box.lastSpeech,reply);
});

test('dismissed, closed and superseded speech IDs cannot restart desktop playback',()=>{
  const {box,handlers,pages,old}=fixture(),sender={sender:box.speechWindow.webContents};
  const page={id:old.id,version:1,seq:1,elapsed:100,offset:1,phase:'play',speaking:true};
  handlers.get('speech:page')(sender,page);assert.equal(pages.length,1);
  handlers.get('speech:page')(sender,page);assert.equal(pages.length,1);
  box.updateDrag({x:460,y:300});handlers.get('speech:page')(sender,{...page,seq:2});assert.equal(pages.length,1);
  handlers.get('speech:close')(sender,old.id);handlers.get('speech:close')(sender,undefined);assert.equal(pages.length,1);
  box.speak({text:'Fresh reply',source:'chat'});handlers.get('speech:page')(sender,page);assert.equal(pages.length,1);
  const fresh={...page,id:box.lastSpeech.id,text:box.lastSpeech.text};
  handlers.get('speech:page')(sender,fresh);assert.equal(pages.length,2);
  handlers.get('speech:close')(sender,fresh.id);const count=pages.length;handlers.get('speech:page')(sender,{...fresh,seq:2});assert.equal(pages.length,count);
});

test('clearing the display keeps the same-edge and different-edge cooldowns',()=>{
  const {box,sent,advance}=fixture();box.dismissChatForDrag();
  const left={pose:'standing',edge:{event:'edge-left'}},right={pose:'standing',edge:{event:'edge-right'}};
  box.edgeReply(left);assert.equal(sent.length,1);box.dismissChatForDrag();advance(400);
  box.edgeReply(left);assert.equal(sent.length,1);box.edgeReply(right);assert.equal(sent.length,2);
  box.dismissChatForDrag();advance(299);box.edgeReply(left);assert.equal(sent.length,2);
  advance(1);box.edgeReply(left);assert.equal(sent.length,3);
  box.dismissChatForDrag();advance(1499);box.edgeReply(left);assert.equal(sent.length,3);
  advance(1);box.edgeReply(left);assert.equal(sent.length,4);
});

test('dragging and closing discard only the displayed reply events, retaining an in-progress new turn',()=>{
  for(const close of [false,true]){
    const f=fixture(),pending=new Map([['old-event',{replyId:f.old.id}],['new-event',{}]]);
    f.old.appearanceEvents=[{id:'old-event'}];f.box.desktopSession={pending};
    if(close)f.handlers.get('speech:close')({sender:f.box.speechWindow.webContents},f.old.id);else f.box.dismissChatForDrag();
    assert.equal(pending.has('old-event'),false);assert.equal(pending.has('new-event'),true);
  }
});
