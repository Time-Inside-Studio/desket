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

test('manual outfit reaction speech does not block consecutive wardrobe applies and skips duplicate persist',async()=>{
  let persists=0,canceledDesktop=0,finishedReply=null;
  const replyInteraction={current:{owner:'desktop',id:'r1',source:'appearance-manual'},blocked(){return !!this.current;},finish(owner,id){finishedReply=[owner,id];this.current=null;}};
  const live={quitting:false,suspended:false,pet:{isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false},sceneWindow:null,state:{settings:{outfit:'work',pose:'standing'}},speechWanted:true,lastSpeech:{id:'r1',source:'appearance-manual'},speechWindow:{__progress:{id:'r1',ended:false}},drag:null,edgePeek:null,nativePeekBounds:null,worldRole:null,chatController:null,resizeAnimation:null,desktopSession:{pending:new Map()},saveError:''};
  const {wardrobeBlocked,applyWardrobe,retryWardrobeSave}=require('../dist/runtime/role-wardrobe.cjs').createWardrobe({
    S:{sleeping:()=>false},
    runtimeServices:{windowsHidden:()=>false},
    roleInteraction:{bathSession:null},
    replyInteraction,
    desktopInteraction:{active:true,pending:true},
    cancelDesktopInteraction:()=>{canceledDesktop++;},
    appearanceTasks:new Map(),
    art:{poses:{standing:{bodies:{work:{},casual:{}}}}},
    currentPose:()=> 'standing',
    nativeUi:selector=>selector(new Proxy({},{get:(_target,key)=>key})),
    ensureDesktopAppearance:()=>({}),
    playManualAppearance:async()=>({ok:true,persisted:true}),
    persist:()=>{persists++;},
    live,
  });
  assert.equal(wardrobeBlocked(),false);
  const result=await applyWardrobe({outfit:'casual'});
  assert.equal(result.ok,true);
  assert.equal(canceledDesktop,1);
  assert.deepEqual(finishedReply,['desktop','r1']);
  assert.equal(persists,0);
  retryWardrobeSave();
  assert.equal(persists,1);
  live.lastSpeech={id:'r2',source:'chat'};
  live.speechWindow={__progress:{id:'r2',ended:false}};
  assert.equal(wardrobeBlocked(),true);
});

test('appearance:commit handles manual wardrobe events when no speech has occurred yet',async()=>{
  const handlers=new Map();
  let broadcasts=0,persists=0,notes=0;
  const event={id:'ev-1',revision:0,manual:true,local:true,changed:true,manualPatch:{outfit:'casual'}};
  const session={id:'sess-1',surface:'desktop',epoch:1,revision:0,body:{arousal:'normal',surface:'dry'},settings:{outfit:'casual',pose:'standing',mode:'original',headwear:'none',helmet:false,waist:'none',shoes:false},pending:new Map([['ev-1',event]]),
    validateEvent:()=>true,
    commit(id,rev){if(id==='ev-1'&&rev===0){this.revision=1;return true;}return false;},
    baseline:()=>'original'};
  const pet={webContents:{},isVisible:()=>true,isMinimized:()=>false};
  const live={sceneSession:null,sceneWindow:null,pet,desktopSession:session,suspended:false,drag:null,lastSpeech:null,speechWanted:false,saveError:'',lastPersistedAppearance:null as unknown,state:{settings:{outfit:'work',pose:'standing'}},companion:{store:{data:{routes:{presentation:{enabled:false}}}}}};
  require('../dist/runtime/role-appearance-commands.cjs').registerAppearanceCommands({
    handle:(ch,fn)=>handlers.set(ch,fn),
    activeAppearance:()=>session,
    appearanceFlushes:new Map(),
    listen(){},
    appearanceTasks:new Map(),
    appearanceTask:async()=>true,
    ensureDesktopAppearance:()=>session,
    S:{sleeping:()=>false,validateSettings:(patch,base)=>({...base,...patch})},
    persist:()=>{persists++;},
    characterPack:{read:()=>({})},
    playManualAppearance:async()=>({ok:true}),
    appearanceSnapshot:()=>({appearanceEdits:{revision:1}}),
    broadcast:()=>{broadcasts++;},
    manualAppearanceReply(){},
    logger:{note:()=>{notes++;}},
    roleInteraction:{bathSession:null},
    cancelDesktopInteraction(){},
    live,
  });
  const result=handlers.get('appearance:commit')({sender:pet.webContents},{sessionId:'sess-1',id:'ev-1',revision:0});
  assert.deepEqual(result,{ok:true});
  assert.equal(broadcasts,1);
  assert.equal(persists,1);
  assert.equal(notes,1);
  assert.equal(live.state.settings.outfit,'casual');
  assert.deepEqual(live.lastPersistedAppearance,{sessionId:'sess-1',epoch:1,revision:1});
});

test('multi-outfit switches keep session epoch stable when broadcast syncs outfitSubstates key order',async()=>{
  const path=require('node:path');
  const {CharacterPack}=require('../dist/runtime/character-pack.cjs');
  const pack=new CharacterPack(path.join(__dirname,'../docs/package-examples/character/payload'));
  const appearance=structuredClone(pack.read('appearance'));
  const rules=structuredClone(pack.read('appearanceRules'));
  appearance.composition.poses.standing.bodies.casual=structuredClone(appearance.composition.poses.standing.bodies.base);
  appearance.composition.poses.standing.bodies.shirt=structuredClone(appearance.composition.poses.standing.bodies.base);
  rules.outfitNames={base:'Work',casual:'Casual',shirt:'Shirt'};
  const fakePack={...pack,manifest:pack.manifest,read:(k:string)=>k==='appearance'?appearance:k==='appearanceRules'?rules:pack.read(k),catalog:()=>pack.catalog(),file:(f:string)=>pack.file(f)};
  const composition=require('../dist/runtime/composition.js').createComposition({expression:require('../dist/runtime/expression.js'),rules});
  const edits=require('../dist/runtime/resource-presets-factory.cjs').createPresets(fakePack);
  const substates=require('../dist/runtime/substate-catalog-factory.cjs').createSubstateCatalog({pack:fakePack,composition});
  const S=require('../dist/runtime/state.cjs').createStateContext({characterId:fakePack.manifest.characterId,adapter:fakePack.manifest.runtime.adapter,appearance,persona:fakePack.read('persona'),appearanceRules:rules,services:{canon:{companionStory:()=>({}),annotateLocal:(v:unknown)=>v},dialogue:{action:()=>({}),context:()=>({}),part(){}},daily:{cooldowns:{},reaction(){}}}});
  try{
    const api=require('../dist/runtime/character-state-factory.cjs').createCharacterState({pack:fakePack,state:S,composition,substates,presets:edits});
    const handlers=new Map();
    const pet={webContents:{},isVisible:()=>true,isMinimized:()=>false};
    const live={sceneSession:null,sceneWindow:null,pet,desktopSession:null as unknown,suspended:false,drag:null,lastSpeech:null,speechWanted:false,saveError:'',lastPersistedAppearance:null as unknown,state:S.defaults(),companion:{store:{data:{routes:{presentation:{enabled:false}}}}}};
    const session=new api.CharacterSession(live.state.settings,'home',live.state.settings.pose,'desktop');
    live.desktopSession=session;
    const broadcast=()=>{session.sync(live.state.settings,edits);};
    require('../dist/runtime/role-appearance-commands.cjs').registerAppearanceCommands({
      handle:(ch:string,fn:unknown)=>handlers.set(ch,fn),activeAppearance:()=>session,appearanceFlushes:new Map(),listen(){},appearanceTasks:new Map(),appearanceTask:async()=>true,ensureDesktopAppearance:()=>session,S,persist(){},characterPack:fakePack,playManualAppearance:async()=>({ok:true}),appearanceSnapshot:()=>({appearanceEdits:edits}),broadcast,manualAppearanceReply(){},logger:{note(){}},roleInteraction:{bathSession:null},cancelDesktopInteraction(){},live,
    });
    for(const outfit of ['shirt','casual','base']){
      session.sync(live.state.settings,edits);
      const ev=session.prepareManual('ev-'+outfit,{outfit,mode:'original'},edits);
      assert.ok(ev,'prepareManual should succeed for '+outfit);
      broadcast();
      assert.equal(session.epoch,ev.epoch,'pre-commit broadcast must not bump epoch for '+outfit);
      const res=handlers.get('appearance:commit')({sender:pet.webContents},{sessionId:session.id,id:ev.id,revision:ev.revision});
      assert.deepEqual(res,{ok:true});
      assert.equal(session.epoch,ev.epoch,'post-commit broadcast sync must not bump epoch for '+outfit);
      assert.equal(session.revision,ev.revision+1,'post-commit revision must advance by 1 for '+outfit);
      assert.equal(session.result(ev.id,ev.revision).ok,true,'session.result must remain ok for '+outfit);
    }
  }finally{S.dispose();composition.dispose();}
});
