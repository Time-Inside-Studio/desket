const test=require('node:test'),assert=require('node:assert/strict');
const {createTransaction}=require('../dist/runtime/role-transaction.cjs');
const {createAppearanceTasks}=require('../dist/runtime/role-appearance-tasks.cjs');

test('appearance receipts stay isolated by role and clean up on cancellation or surface loss', async () => {
  const first = createAppearanceTasks(), second = createAppearanceTasks();
  const channels: string[] = [];
  const surface = { isDestroyed: () => false, webContents: { send(channel: string) { channels.push(channel); } } };
  const controller = new AbortController();
  const pending = first.appearanceTask(surface, 'advance', { line: {} }, controller.signal, true);
  assert.equal(first.appearanceTasks.size, 1);
  assert.equal(second.appearanceTasks.size, 0);
  controller.abort();
  assert.deepEqual(await pending, { ok: false, failure: 'cancelled' });
  assert.deepEqual(channels, ['appearance:task', 'appearance:cancel']);
  assert.equal(first.appearanceTasks.size, 0);
  surface.webContents.send = () => { throw Error('surface closed'); };
  assert.equal(await second.appearanceTask(surface, 'preload', { events: [] }), false);
  assert.equal(second.appearanceTasks.size, 0);
});

function fixture(failure,supersede=false){
  let serial=0,attempts=0,replies=0;
  const state={settings:{outfit:'work',pose:'standing',expression:'auto',headwear:'none',waist:'none',shoes:false,outfitSubstates:{},behaviorMode:'free',adultMode:false}};
  const session={surface:'desktop',epoch:1,revision:0,settings:structuredClone(state.settings),pending:new Map(),committed:new Set(),
    view(){return {settings:structuredClone(this.settings)};},
    prepareManual(id,patch){const event={id,revision:this.revision,epoch:this.epoch,settings:{...this.settings,...patch}};this.pending.set(id,event);return event;},
    result(id){return {ok:this.committed.has(id)};}};
  const context={state,saveError:'',pet:{},sceneWindow:null,crypto:{randomUUID:()=>String(++serial)},structuredClone,appearanceSnapshot:()=>({appearanceEdits:{revision:2}}),activeAppearance:()=>session,broadcast(){},manualAppearanceReply(){replies++;},nativeUi:selector=>selector(new Proxy({},{get:(_target,key)=>key})),
    appearanceTask:async(_window,mode,payload)=>{if(mode==='preload')return true;const event=payload.line.appearanceEvents[0];attempts++;session.settings=structuredClone(event.settings);state.settings=structuredClone(event.settings);session.pending.delete(event.id);session.committed.add(event.id);session.revision++;if(supersede){session.revision++;state.settings.outfit='newer';}return attempts===1?{ok:false,failure}:{ok:true};}};
  return {context:createTransaction({...context,live:context}),session,state,get attempts(){return attempts;},get replies(){return replies;}};
}

test('confirmed render failure compensates the complete latest outfit',async()=>{
  const f=fixture('render-failed'),result=await f.context.playManualAppearance(f.session,{outfit:'casual',expression:'neutral'},{wardrobe:true});
  assert.equal(result.error,'native-wardrobe-render-restored');assert.equal(f.attempts,2);assert.equal(f.replies,0);
  assert.equal(f.state.settings.outfit,'work');assert.equal(f.state.settings.expression,'auto');assert.equal(f.state.settings.behaviorMode,'free');
});

test('a presentation timeout keeps the committed outfit and requests synchronization',async()=>{
  const f=fixture('timeout'),result=await f.context.playManualAppearance(f.session,{outfit:'casual',expression:'neutral'},{wardrobe:true});
  assert.equal(result.syncPending,true);assert.equal(f.attempts,1);assert.equal(f.replies,1);assert.equal(f.state.settings.outfit,'casual');assert.equal(f.state.settings.expression,'neutral');
});

test('a newer appearance wins over a delayed failure from an older transaction',async()=>{
  const f=fixture('render-failed',true),result=await f.context.playManualAppearance(f.session,{outfit:'casual',expression:'neutral'},{wardrobe:true});
  assert.equal(result.superseded,true);assert.equal(f.attempts,1);assert.equal(f.state.settings.outfit,'newer');
});

test('an outfit without the selected pose asks for fixation before preparing a transaction',async()=>{
  let preparations=0;const context={art:{poses:{standing:{bodies:{work:{}}},sitting:{bodies:{casual:{}}}}},state:{settings:{outfit:'work'}},currentPose:()=> 'standing',nativeUi:selector=>selector(new Proxy({},{get:(_target,key)=>key})),ensureDesktopAppearance:()=>({}),playManualAppearance:async()=>{preparations++;return {ok:true};},saveWardrobeChanges(){}};
  const {applyWardrobe}=require('../dist/runtime/role-wardrobe.cjs').createWardrobe({...context,live:context,persist(){}});
  assert.equal((await applyWardrobe({outfit:'casual'})).error,'native-wardrobe-pose-needed');assert.equal(preparations,0);
  assert.equal((await applyWardrobe({outfit:'casual',pose:'sitting'})).ok,true);assert.equal(preparations,1);
});
