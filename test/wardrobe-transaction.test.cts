const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {CharacterPack}=require('../dist/runtime/character-pack.cjs');

async function withCharacter(run){
  const pack=new CharacterPack(path.join(__dirname,'../docs/package-examples/character/payload'));
  const rules=pack.read('appearanceRules'),composition=require('../dist/runtime/composition.js').createComposition({expression:require('../dist/runtime/expression.js'),rules});
  const edits=require('../dist/runtime/resource-presets-factory.cjs').createPresets(pack);
  const substates=require('../dist/runtime/substate-catalog-factory.cjs').createSubstateCatalog({pack,composition});
  const state=require('../dist/runtime/state.cjs').createStateContext({characterId:pack.manifest.characterId,adapter:pack.manifest.runtime.adapter,appearance:pack.read('appearance'),persona:pack.read('persona'),appearanceRules:rules,services:{canon:{companionStory:()=>({}),annotateLocal:value=>value},dialogue:{action:()=>({}),context:()=>({}),part(){}},daily:{cooldowns:{},reaction(){}}}});
  try{
    const api=require('../dist/runtime/character-state-factory.cjs').createCharacterState({pack,state,composition,substates,presets:edits});
    const settings={...state.defaults().settings,behaviorMode:'free',walking:true};
    await run({pack,api,settings,edits,state});
  }finally{state.dispose();composition.dispose();}
}

test('a wardrobe transaction prepares outfit and expression together before committing',()=>
  withCharacter(({api,settings,edits})=>{
    const session=new api.CharacterSession(settings,'home',settings.pose,'desktop');
    const event=session.prepareManual('wardrobe',{outfit:settings.outfit,expression:'neutral'},edits);
    assert.ok(event);assert.equal(session.settings.expression,'auto');assert.equal(event.settings.expression,'neutral');
    assert.equal(session.validateEvent(event,edits),true);assert.equal(session.commit(event.id,event.revision),true);
    assert.equal(session.settings.expression,'neutral');assert.equal(session.settings.behaviorMode,'free');assert.equal(session.settings.walking,true);
    const fixed=session.prepareManual('fixed-pose',{pose:settings.pose,behaviorMode:'fixed'},edits);
    assert.ok(fixed);assert.equal(session.validateEvent(fixed,edits),true);assert.equal(session.commit(fixed.id,fixed.revision),true);
    assert.equal(session.settings.pose,settings.pose);assert.equal(session.settings.behaviorMode,'fixed');assert.equal(session.settings.walking,false);
  }));

test('scene wardrobe applies through the scene player and retains expression, pose and locks on return',()=>
  withCharacter(async ({pack,api,settings,edits,state})=>{
    const scene=new api.CharacterSession(settings,'home',settings.pose);
    scene.locks.location=true;
    const sceneWindow={webContents:{},isVisible:()=>true,isMinimized:()=>false,isDestroyed:()=>false};
    const live={sceneWindow,sceneSession:scene,state:{settings},pet:{isVisible:()=>false},saveError:'',
      companion:{store:{data:{routes:{presentation:{enabled:true}}}}}};
    const handlers=new Map(),stages=[];
    let saves=0;
    const ports={live,S:state,characterPack:pack,appearanceSnapshot:()=>({appearanceEdits:edits}),
      nativeUi:selector=>selector({}),appearanceTasks:new Map(),activeAppearance:()=>scene,
      broadcast:()=>scene.sync(live.state.settings,edits),persist:()=>saves++,manualAppearanceReply(){},
      cancelDesktopInteraction(){},logger:{note(){}},listen(){},handle:(name,fn)=>handlers.set(name,fn),
      async appearanceTask(target,mode,payload){
        assert.equal(target,sceneWindow);stages.push(mode);
        if(mode==='preload')return true;
        const event=payload.line.appearanceEvents[0];
        return handlers.get('appearance:commit')({sender:target.webContents},{sessionId:scene.id,id:event.id,revision:event.revision});
      }};
    require('../dist/runtime/role-appearance-commands.cjs').registerAppearanceCommands(ports);
    const transaction=require('../dist/runtime/role-transaction.cjs').createTransaction(ports);
    const wardrobe=require('../dist/runtime/role-wardrobe.cjs').createWardrobe({...ports,...transaction,
      runtimeServices:{windowsHidden:()=>false},replyInteraction:{blocked:()=>false},art:pack.read('appearance').composition});
    assert.equal(wardrobe.wardrobeBlocked(),false);
    const result=await wardrobe.applyWardrobe({expression:'neutral',pose:settings.pose,behaviorMode:'fixed'});
    assert.equal(result.ok,true);assert.equal(result.persisted,true);assert.equal(saves,1);
    assert.deepEqual(stages,['preload','advance']);
    assert.equal(live.state.settings.expression,'neutral');assert.equal(live.state.settings.behaviorMode,'fixed');
    assert.equal(scene.locks.location,true);
    const saved=state.validateSettings(scene.exit(),live.state.settings);
    assert.equal(saved.expression,'neutral');assert.equal(saved.behaviorMode,'fixed');assert.equal(saved.walking,false);
  }));
