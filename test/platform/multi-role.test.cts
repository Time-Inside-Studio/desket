// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createMultiRoleController}=require('../../dist/runtime/platform/multi-role-controller.cjs');
const {createRuntimeServices}=require('../../dist/runtime/platform/runtime-services.cjs');
const {createRequestBudget}=require('../../dist/runtime/platform/request-budget.cjs');
const turn=()=>new Promise(r=>setImmediate(r));
test('restore failure reports retained recovery data and retry guidance for a released role',async()=>{
 const library={view:()=>({items:[]}),select(){},resolve:()=>({manifest:{characterId:'a',packageVersion:'1'}})},status={phase:'failed',writable:false,reasonCode:'restore-failed'};
 const controller=createMultiRoleController({library,config:()=>({version:1,maxInstances:4,autoRestore:false,roster:[]}),saveConfig(){},launch:()=>({context:{profile:{profileId:'a'}},ready:Promise.resolve(status),view:()=>status})});const result=await controller.start({characterId:'a',version:'1'});
 assert.match(result.error,/资料恢复未完成.*待恢复任务.*备份保留/);assert.match(result.error,/退出后重新启动重试/);const view=controller.view();assert.equal(view.runtime.reasonCode,'restore-failed');assert.equal(view.runtime.error,result.error);
});
function manager({held=false,roster=[]}={}){
  let config={version:1,maxInstances:4,autoRestore:false,roster:structuredClone(roster)};const created=[],gates=[];
  const library={previews:new Map(),view:()=>({items:[]}),select(){},resolve(id,version){if(id==='missing')throw Error('missing-package');return {manifest:{characterId:id,packageVersion:version}};}};
  const controller=createMultiRoleController({library,config:()=>structuredClone(config),saveConfig:v=>{config=structuredClone(v);},launch(selection){
    let phase='starting',writable=true,allow=true,fail=false,saves=0;
    const gate=held?new Promise(resolve=>gates.push(()=>{phase='ready';resolve({phase});})):Promise.resolve().then(()=>{phase='ready';return {phase};});
    const runtime={context:{profile:{profileId:selection.characterId}},ready:gate,view:()=>({phase,writable}),prepareClose:async()=>allow,show(){},async stop(){if(fail){phase='save-failed';return {phase};}phase='stopped';writable=false;saves++;return {closed:true,phase};},confirm(v){allow=v;},fail(v){fail=v;},saves:()=>saves};created.push(runtime);return runtime;
  }});return {controller,created,gates,config:()=>config};
}
test('independent stops and whole-platform confirmation preserve the roster and successful saves on retry',async()=>{
  const f=manager(),a=await f.controller.start({characterId:'a',version:'1'}),b=await f.controller.start({characterId:'b',version:'1'});
  await assert.rejects(f.controller.stop(),/明确选择/);f.created[1].confirm(false);
  assert.ok((await f.controller.stopAll()).cancelled);assert.equal(f.created[0].saves(),0);
  f.created[1].confirm(true);f.created[0].fail(true);assert.equal((await f.controller.stopAll()).closed,false);
  assert.equal(f.created[1].saves(),1);assert.equal(f.controller.view().instances.length,1);assert.equal(f.config().roster.length,2);
  f.created[0].fail(false);assert.ok((await f.controller.stopAll()).closed);assert.equal(f.created[1].saves(),1);assert.equal(f.config().roster.length,2);
});
test('capacity is reserved before asynchronous startup and duplicate requests join without a fifth constructor',async()=>{
  const f=manager({held:true}),starts=['a','b','c','d'].map(characterId=>f.controller.start({characterId,version:'1'}));
  const duplicate=f.controller.start({characterId:'a',version:'1'});await assert.rejects(f.controller.start({characterId:'e',version:'1'}),/上限/);assert.equal(f.created.length,4);
  f.gates.forEach(r=>r());const results=await Promise.all(starts);assert.equal((await duplicate).instanceId,results[0].instanceId);
  await f.controller.stop({instanceId:results[0].instanceId});assert.equal(f.created[1].view().phase,'ready');assert.equal(f.controller.view().instances.length,3);
});

test('stop during startup cannot record a late successful launch or overwrite the quit roster',async()=>{
  const f=manager({held:true}),pending=f.controller.start({characterId:'a',version:'1'});
  const id=f.controller.view().instances[0].instanceId;
  await f.controller.stop({instanceId:id});f.gates[0]();
  assert.equal((await pending).cancelled,true);assert.equal(f.controller.view().instances.length,0);assert.deepEqual(f.config().roster,[]);
});

test('quit during manual restore retains members not yet started and prevents late restoration',async()=>{
  const roster=[{characterId:'a',version:'1'},{characterId:'b',version:'1'}],f=manager({held:true,roster});
  const restoring=f.controller.restore();await turn();assert.equal(f.created.length,1);
  assert.ok((await f.controller.stopAll()).closed);f.gates[0]();assert.equal((await restoring).cancelled,true);
  assert.equal(f.created.length,1);assert.equal(f.controller.view().instances.length,0);assert.deepEqual(f.config().roster,roster);
});

test('a failing timing observer cannot turn a completed model request into a failed request or retain slots',async()=>{
  const budget=createRequestBudget();
  assert.equal(await budget.schedule(async()=>42,{owner:'a',onTiming(){throw Error('observer unavailable');}}),42);
  await turn();assert.equal(budget.view().active,0);
});
test('request budget is globally bounded, serial per owner, fairly rotates and does not recycle an aborted active slot',async()=>{
  const budget=createRequestBudget(),entered=[],release=[];
  const job=(owner,n)=>budget.schedule(signal=>new Promise(resolve=>{entered.push(owner+n);release.push({owner,signal,resolve});}),{owner,priority:2});
  const jobs=[job('a',1),job('b',1),job('a',2),job('c',1)];await turn();assert.deepEqual(entered,['a1','b1']);assert.equal(budget.view().active,2);
  release[0].resolve();await turn();assert.deepEqual(entered,['a1','b1','c1']);budget.cancel('b');assert.ok(release[1].signal.aborted);assert.equal(budget.view().active,2);
  release[1].resolve();await turn();assert.equal(entered.at(-1),'a2');release.slice(2).forEach(r=>r.resolve());await Promise.all(jobs);await turn();assert.equal(budget.view().active,0);
});
test('queued cancellation, background coalescing and sync failure do not affect another owner',async()=>{
  const budget=createRequestBudget({limit:1});let finish;
  const active=budget.schedule(()=>new Promise(r=>finish=r),{owner:'a'});await turn();
  const old=budget.schedule(()=>assert.fail('stale candidate ran'),{owner:'b',purpose:'memory',dedupe:true}).catch(e=>e.code);
  const next=budget.schedule(()=>42,{owner:'b',purpose:'memory',dedupe:true});assert.equal(await old,'ABORT_ERR');
  budget.pause('c');await assert.rejects(budget.schedule(()=>0,{owner:'c'}),{code:'SYNC_REQUIRED'});finish();await active;assert.equal(await next,42);budget.resume('c');assert.equal(await budget.schedule(()=>3,{owner:'c'}),3);
});
test('role IPC uses registered main-frame ownership; polling never steals focus and release leaves other routes intact',async()=>{
  const ipc=new EventEmitter();ipc.handlers=new Map();ipc.handle=(n,f)=>ipc.handlers.set(n,f);ipc.removeHandler=n=>ipc.handlers.delete(n);
  const keys=new Map(),shortcut={register:(key,fn)=>{keys.set(key,fn);return true;},unregister:key=>keys.delete(key)};
  const services=createRuntimeServices({ipcMain:ipc,globalShortcut:shortcut});
  function win(id){const w=new EventEmitter(),wc=new EventEmitter();wc.id=id;wc.isDestroyed=()=>false;wc.mainFrame={};w.webContents=wc;return w;}
  const a=services.register('a'),b=services.register('b'),wa=win(1),wb=win(2);a.window(wa);b.window(wb);a.ipc.handle('state:get',()=>1);b.ipc.handle('state:get',()=>2);a.focus();
  const call=(w,frame=w.webContents.mainFrame)=>ipc.handlers.get('state:get')({sender:w.webContents,senderFrame:frame});
  assert.equal(await call(wb),2);assert.equal(services.inspect().focused,'a');assert.throws(()=>call(wa,{}),/无权/);
  a.release();assert.equal(await call(wb),2);assert.throws(()=>call(wa),/无权/);b.release();assert.equal(ipc.handlers.size,0);
});
test('audio lease acquisition failure restores prior windows and permits a later lease',()=>{
  const Module=require('node:module'),original=Module._load,windows=new Map(),ipc=new EventEmitter();ipc.handle=()=>{};ipc.removeHandler=()=>{};
  Module._load=function(request,...args){return request==='desket-host'?{webContents:{fromId:id=>windows.get(id)}}:original.call(this,request,...args);};
  try{const services=createRuntimeServices({ipcMain:ipc,globalShortcut:{register:()=>true,unregister:()=>{}}}),a=services.register('a'),b=services.register('b');
   function win(id){const w=new EventEmitter(),wc=new EventEmitter();wc.id=id;wc.muted=false;wc.isDestroyed=()=>false;wc.isAudioMuted=()=>wc.muted;wc.setAudioMuted=v=>{if(wc.fail){wc.fail=false;throw Error('synthetic mute failure');}wc.muted=v;};w.webContents=wc;windows.set(id,wc);return w;}
   const wa=win(1),wb=win(2);a.window(wa);b.window(wb);wa.webContents.muted=true;wb.webContents.fail=true;
   assert.throws(()=>services.reserveAudio('a'),/synthetic mute failure/);assert.equal(wa.webContents.muted,true);assert.equal(services.inspect().worldAudioOwner,null);
   const release=services.reserveAudio('a');assert.equal(wa.webContents.muted,false);assert.equal(wb.webContents.muted,true);release();assert.equal(wa.webContents.muted,true);assert.equal(wb.webContents.muted,false);
   services.reserveAudio('a');wa.webContents.fail=true;assert.throws(()=>a.release(),/synthetic mute failure/);assert.equal(services.inspect().worldAudioOwner,null);assert.equal(services.inspect().roles,1);assert.equal(wb.webContents.muted,false);const again=services.reserveAudio('b');again();b.release();
  }finally{Module._load=original;}
});
test('request budget is released even if role audio cleanup fails',()=>{
 const {releaseRoleResources}=require('../../dist/runtime/platform/runtime-services.cjs'),released=[];assert.throws(()=>releaseRoleResources({release(){throw Error('audio restore failed');}},{release:id=>released.push(id)},'role-a'),/audio restore failed/);assert.deepEqual(released,['role-a']);
});
test('foreground queue expiry, bounded capacity and background expiry never execute expired work',async()=>{
  const budget=createRequestBudget({limit:1,maxWaiting:2,foregroundWaitMs:20,backgroundWaitMs:40});let release;
  const active=budget.schedule(()=>new Promise(r=>release=r),{owner:'a'});await turn();
  const front=budget.schedule(()=>assert.fail('expired foreground ran'),{owner:'b',priority:2}).catch(e=>e.code);
  const back=budget.schedule(()=>assert.fail('expired background ran'),{owner:'c',priority:0}).catch(e=>e.code);
  await assert.rejects(budget.schedule(()=>0,{owner:'d'}),{code:'QUEUE_FULL'});
  await new Promise(r=>setTimeout(r,60));assert.equal(await front,'QUEUE_TIMEOUT');assert.equal(await back,'QUEUE_TIMEOUT');release();await active;assert.equal(budget.view().waiting,0);
});
test('application event broker and shortcuts retain B after A releases, with unified hide state',async()=>{
  const ipc=new EventEmitter();ipc.handle=()=>{};ipc.removeHandler=()=>{};
  const keys=new Map(),shortcuts={register:(k,fn)=>{keys.set(k,fn);return true;},unregister:k=>keys.delete(k)};
  const services=createRuntimeServices({ipcMain:ipc,globalShortcut:shortcuts}),a=services.register('a'),b=services.register('b'),events=new EventEmitter();let countA=0,countB=0,visibleA=true,visibleB=false;
  a.subscribe(events,'resume',()=>countA++);b.subscribe(events,'resume',()=>countB++);assert.equal(events.listenerCount('resume'),1);
  a.actions({'Control+Alt+H':()=>{},visible:()=>visibleA,show:()=>visibleA=true,hide:()=>visibleA=false});b.actions({'Control+Alt+H':()=>{},visible:()=>visibleB,show:()=>visibleB=true,hide:()=>visibleB=false});
  keys.get('Control+Alt+H')();await turn();assert.equal(visibleA,false);assert.equal(visibleB,false);keys.get('Control+Alt+H')();await turn();assert.equal(visibleA,true);assert.equal(visibleB,false);

  a.release();events.emit('resume');await turn();assert.equal(countA,0);assert.equal(countB,1);assert.equal(keys.size,1);b.release();assert.equal(keys.size,0);assert.equal(events.listenerCount('resume'),0);
});
test('named appearance targets are interpreted against the current role rather than ExampleCharacter alone',()=>{
  const {otherTarget}=require('../../dist/runtime/appearance-actor.cjs');
  assert.equal(otherTarget('示例角色B换上工作服',{characterName:'示例角色B',otherNames:['示例角色','示例角色C']}),false);
  assert.equal(otherTarget('示例角色换上工作服',{characterName:'示例角色B',otherNames:['示例角色','示例角色C']}),true);
  assert.equal(otherTarget('示例角色B换上工作服',{characterName:'示例角色',otherNames:['示例角色B']}),true);
});
