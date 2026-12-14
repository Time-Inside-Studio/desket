// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createInteractionRuntime}=require('../../dist/runtime/plugins/interaction-runtime.cjs');
const {createInteractionHandle}=require('../../dist/runtime/platform/interaction-service.cjs');
const {ReplyInteractionGuard}=require('../../dist/runtime/reply-interaction.cjs');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(name='A'){
  const writes=[],lines=[],windows=[],cancelled=[];
  class Window extends EventEmitter{
    constructor(){super();this.destroyed=false;windows.push(this);}
    isDestroyed(){return this.destroyed;}
    loadFile(){return Promise.resolve();}
    destroy(){this.destroyed=true;this.emit('closed');}
  }
  const c={smoke:true,quitting:false,suspended:false,state:{settings:{outfit:'coat',pose:'standing',voiceSound:true,voiceVolume:50},story:{},cleanliness:0},
    characterPack:{manifest:{name,presentation:{voice:true}}},storyRuntime:{active:false},replyInteraction:new ReplyInteractionGuard(),chatController:null,sceneWindow:null,sceneContext:null,
    currentPose:()=> 'standing',sceneStats:()=>structuredClone(c.state),touchSetup:()=>({context:{key:name,parts:['crown']}}),
    dialogueInteraction:{partForPose:part=>part},touchLibrary:{playable:()=>[],pickLocal:()=>null,pick:()=>{writes.push('cursor');return {text:name+' generated',id:name+'-once'};}},
    S:{sleeping:s=>!!s.sleeping,partInteract(s,part){s.dialogueCursor=(s.dialogueCursor||0)+1;return {text:name+' local',part};},interact(s,action){if(action==='bath')s.cleanliness+=35;if(action==='rest')s.sleeping=!s.sleeping;return {text:action,applied:true};}},
    pet:{isVisible:()=>true},broadcast(){},notify(){},persist:()=>writes.push('state'),chatDelivery:(_channel,window)=>({window}),
    speak(line,delivery){lines.push(line);c.replyInteraction.begin(delivery?.window||'desktop',line);},
    cancelPlayback(owner){cancelled.push(owner);const line=lines.at(-1),current=c.replyInteraction.current;if(line?.interactionOwner===owner&&current?.id===line.id)c.replyInteraction.finish(current.owner,line.id);},
    cancelDesktopInteraction(){},hugUnavailable:()=>'',visualEffects:{clear(){}},Dialogue:{action:()=>({text:'sleep'}),sceneFor:()=> 'home'},
    Daily:{bathLine:(_s,step)=>({text:'bath '+step})},Canon:{annotateLocal:x=>x},secureWindow(){},prefs:()=>({}),revealPanel(){},refreshHome(){},poseHold:{clear(){}},snapshot:()=>c.state};
  const runtime=createInteractionRuntime({BrowserWindow:Window,sourceDir:__dirname}),context=runtime.create(c);
  return {c,runtime,context,writes,lines,windows,cancelled};
}
test('interaction diagnostics explain a blocked touch and retain only structured state facts',async()=>{
  const f=fixture(),events=[];f.c.diagnostics={event:(code,options)=>events.push({code,...options})};
  f.context.beginTouch('crown');f.context.beginTouch('ears');
  const selected=events.find(row=>row.code==='interaction.touch.selected'),blocked=events.find(row=>row.code==='interaction.touch.rejected');
  assert.equal(selected.details.part,'crown');assert.equal(blocked.details.reason,'reply-pending');
  f.c.replyInteraction.clear();f.context.doAction('drink');
  const action=events.find(row=>row.code==='interaction.action.selected');assert.equal(action.details.cleanlinessBefore,0);assert.equal(action.details.cleanlinessAfter,0);
  assert.equal(JSON.stringify(events).includes('A generated'),false);await f.runtime.close();
});
test('a bath cannot settle care after disable and reenable even while the independent bath window remains open',async()=>{
  const f=fixture();f.c.careOwner='care-before';f.context.startBath();const id=f.context.bathSession.id;
  f.c.careOwner=null;f.c.careOwner='care-after';for(let i=0;i<3;i++)f.context.advanceBath(id);
  assert.equal(f.c.state.cleanliness,0);assert.equal(f.context.bathSession.completed,true);assert.equal(f.windows[0].destroyed,false);
  assert.ok(f.context.advanceBath(id).error);await f.runtime.close();
});
test('stopping a wait cancels its subscription but preserves a borrowed generation job and chat',async()=>{
  const {c,runtime,context,writes,lines}=fixture(),job=deferred();let cancels=0;
  c.touchGenerator={current:job,cancel(){cancels++;}};
  assert.equal(context.beginTouch('crown').touchReplyPending,true);
  c.chatController={abort(){throw Error('must not abort chat');}};
  await runtime.close();job.resolve();await tick();
  assert.equal(cancels,0);assert.equal(context.touchWaiter.pending,null);assert.deepEqual(writes,[]);assert.deepEqual(lines,[]);
  assert.ok(context.beginTouch('crown').error);assert.equal(runtime.view().contexts,0);
});
test('scene changes invalidate generation waits before picking or saving a once-only line',async()=>{
  const {c,runtime,context,writes,lines}=fixture(),job=deferred();c.touchGenerator={current:job};
  context.beginTouch('crown');c.sceneWindow={isVisible:()=>true};job.resolve();await tick();assert.deepEqual(writes,[]);assert.deepEqual(lines,[]);await runtime.close();
});
test('completion consumes the new line only in its own role and playback remains locked until receipt',async()=>{
  const a=fixture('A'),b=fixture('B'),job=deferred();a.c.touchGenerator={current:job};
  a.context.beginTouch('crown');a.c.touchGenerator.current=null;job.resolve();await tick();
  assert.equal(a.lines[0].text,'A generated');assert.deepEqual(a.writes,['cursor','state']);assert.deepEqual(b.writes,[]);
  assert.equal(a.context.beginTouch('ears').bodyInteractionBlocked,true);
  const line=a.lines[0];assert.equal(a.c.replyInteraction.finish('desktop','wrong'),false);assert.equal(a.c.replyInteraction.finish('desktop',line.id),true);
  assert.ok(a.context.beginTouch('ears').id);await a.runtime.close();await b.runtime.close();
});
test('local edited lines, sleep/repeat overrides and adult guards stay ahead of generated selection',async()=>{
  const f=fixture();f.c.touchLibrary.pickLocal=()=>({text:'edited',source:'local-edited'});
  assert.equal(f.context.beginTouch('crown').text,'edited');assert.deepEqual(f.writes,['state']);f.c.replyInteraction.clear();
  f.c.S.partInteract=()=>({text:'sleep guard',part:'crown',touchOverride:true});assert.equal(f.context.beginTouch('crown').text,'sleep guard');
  assert.deepEqual(f.writes,['state','state']);await f.runtime.close();
});
test('bath disposal closes a real owned window, invalidates its id and never grants partial completion',async()=>{
  const f=fixture();f.context.startBath();const id=f.context.bathSession.id;f.context.advanceBath(id);await f.runtime.close();await tick();
  assert.equal(f.windows[0].destroyed,true);assert.equal(f.context.bathSession,null);assert.equal(f.c.state.cleanliness,0);assert.ok(f.context.advanceBath(id).error);assert.deepEqual(f.writes,[]);
});
test('completed bath writes the reward once; saved state and role cursors survive a new context',async()=>{
  const f=fixture();f.context.beginTouch('crown');f.c.replyInteraction.clear();f.context.startBath();const id=f.context.bathSession.id;
  for(let i=0;i<3;i++)f.context.advanceBath(id);assert.equal(f.c.state.cleanliness,35);assert.ok(f.context.advanceBath(id).error);
  const saved=structuredClone(f.c.state);await f.runtime.close();const second=fixture();second.c.state=saved;second.context.beginTouch('ears');assert.equal(second.c.state.cleanliness,35);assert.equal(second.c.state.dialogueCursor,2);await second.runtime.close();
});
test('stable handle reenable creates a new owner and character quiescence prevents revival',async()=>{
  const f=fixture();await f.context.dispose();let source=f.runtime;const handle=createInteractionHandle(()=>source,f.c);
  handle.beginTouch('crown');const owner=handle.owner;await source.close();source=null;assert.ok(handle.doAction('hello').error);
  source=createInteractionRuntime({BrowserWindow:class{},sourceDir:__dirname});assert.notEqual(handle.owner,owner);f.c.replyInteraction.clear();assert.equal(handle.doAction('rest').text,'rest');
  await handle.quiesce();assert.ok(handle.beginTouch('ears').error);await handle.dispose();assert.equal(source.view().contexts,0);await source.close();
});
test('role quiescence does not reanimate disposed waits or allow later writes',async()=>{
  const f=fixture(),job=deferred();f.c.touchGenerator={current:job};f.context.beginTouch('crown');f.c.quitting=true;await f.context.quiesce();
  job.resolve();await tick();assert.deepEqual(f.writes,[]);assert.ok(f.context.doAction('feed').error);await f.runtime.close();
});
test('failed resource teardown is retained for retry without opening another bath',async()=>{
  const f=fixture();f.context.startBath();const window=f.windows[0],destroy=window.destroy.bind(window);let fail=true;window.destroy=()=>{if(fail)throw Error('close failed');destroy();};
  await assert.rejects(f.runtime.close(),/close failed/);assert.equal(f.runtime.view().contexts,1);assert.ok(f.context.startBath().error);
  fail=false;await f.runtime.close();assert.equal(f.runtime.view().contexts,0);assert.equal(window.destroyed,true);
});
test('automatic scheduling owns only the job it starts and drains it before disposal',async()=>{
  const f=fixture(),job=deferred();let started=0,cancels=0;
  f.c.smoke=false;f.c.touchGenerator={current:null,rollover(){},run(){started++;this.current=job;return job.promise;},cancel(){cancels++;this.current=null;job.resolve();}};
  f.context.start();await new Promise(resolve=>setTimeout(resolve,1550));assert.equal(started,1);
  await f.runtime.close();assert.equal(cancels,1);assert.equal(f.context.view().timers,0);assert.equal(f.runtime.view().contexts,0);
});
test('role abort synchronously revokes waits and borrowed generation before asynchronous shutdown',async()=>{
  const f=fixture(),controller=new AbortController(),job=deferred();await f.context.dispose();let cancelled=0;
  f.c.signal=controller.signal;f.c.touchGenerator={current:job};f.c.cancelGeneration=()=>{cancelled++;job.resolve();};
  const handle=createInteractionHandle(()=>f.runtime,f.c);handle.beginTouch('crown');const waiter=handle.touchWaiter;
  controller.abort();assert.equal(waiter.pending,null);assert.equal(cancelled,1);assert.equal(handle.enabled,false);
  await tick();assert.deepEqual(f.writes,[]);assert.deepEqual(f.lines,[]);await handle.dispose();await f.runtime.close();
});
test('a daily scene action belongs to the new provider even if its prior scene line was revoked',async()=>{
  const f=fixture();f.c.sceneContext={text:'',interactionOwner:null,scene:'home'};
  f.context.doAction('drink');assert.equal(f.c.sceneContext.interactionOwner,f.context.view().owner);
  assert.equal(f.lines.at(-1).interactionOwner,f.c.sceneContext.interactionOwner);await f.runtime.close();
});
test('provider withdrawal blocks a queued result before asynchronous stop has entered cleanup',async()=>{
  const f=fixture(),job=deferred();await f.context.dispose();let provider=f.runtime;
  f.c.touchGenerator={current:job};const handle=createInteractionHandle(()=>provider,f.c);
  handle.beginTouch('crown');provider=null;job.resolve();await tick();
  assert.deepEqual(f.writes,[]);assert.deepEqual(f.lines,[]);assert.ok(handle.beginTouch('crown').error);
  await handle.dispose();await f.runtime.close();
});
test('plugin host enable, running stop and failed settings write restore providers with fresh owners',async()=>{
  const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');let data={plugins:{}},revision=0,fail=false;
  const repository={core:()=>({data:structuredClone(data),revision}),writeCore(next,r){assert.equal(r,revision);if(fail)throw Error('disk');data=next;revision++;}};
  const presentation={id:'base.presentation',name:'test presentation',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['character.presentation'],create:({registerPresentation})=>({start(){registerPresentation({create(){},close(){}});},stop(){},dispose(){}})};
  const host=new PluginHost({repository,plugins:[presentation,require('../../dist/runtime/plugins/interaction.cjs')({BrowserWindow:class{},sourceDir:__dirname})]});await host.ready;
  const f=fixture();await f.runtime.close();const handle=createInteractionHandle(()=>host.get('character.interaction','interaction'),f.c),first=handle.owner;
  await assert.rejects(host.toggle('base.presentation',false,revision),/依赖/);
  fail=true;await assert.rejects(host.toggle('base.interaction',false,revision),/disk/);assert.notEqual(handle.owner,first);assert.equal(data.plugins['base.interaction'],undefined);
  fail=false;await host.toggle('base.interaction',false,revision);assert.ok(handle.beginTouch('crown').error);
  await host.toggle('base.interaction',true,revision);assert.ok(handle.beginTouch('crown').id);await handle.dispose();await host.dispose();
});
