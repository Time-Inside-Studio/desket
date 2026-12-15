// @ts-nocheck — This fixture uses the bundled example role package.
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {CharacterPack}=require('../dist/runtime/character-pack.cjs');

test('a wardrobe transaction prepares outfit and expression together before committing',()=>{
  const pack=new CharacterPack(path.join(__dirname,'../docs/package-examples/character/payload'));
  const rules=pack.read('appearanceRules'),composition=require('../dist/runtime/composition.js').createComposition({expression:require('../dist/runtime/expression.js'),rules});
  const edits=require('../dist/runtime/resource-presets-factory.cjs').createPresets(pack);
  const substates=require('../dist/runtime/substate-catalog-factory.cjs').createSubstateCatalog({pack,composition});
  const state=require('../dist/runtime/state.cjs').createStateContext({characterId:pack.manifest.characterId,adapter:pack.manifest.runtime.adapter,appearance:pack.read('appearance'),persona:pack.read('persona'),appearanceRules:rules,services:{canon:{companionStory:()=>({}),annotateLocal:value=>value},dialogue:{action:()=>({}),context:()=>({}),part(){}},daily:{cooldowns:{},reaction(){}}}});
  try{
    const api=require('../dist/runtime/character-state-factory.cjs').createCharacterState({pack,state,composition,substates,presets:edits});
    const settings={...state.defaults().settings,behaviorMode:'free',walking:true};
    const session=new api.CharacterSession(settings,'home',settings.pose,'desktop');
    const event=session.prepareManual('wardrobe',{outfit:settings.outfit,expression:'neutral'},edits);
    assert.ok(event);assert.equal(session.settings.expression,'auto');assert.equal(event.settings.expression,'neutral');
    assert.equal(session.validateEvent(event,edits),true);assert.equal(session.commit(event.id,event.revision),true);
    assert.equal(session.settings.expression,'neutral');assert.equal(session.settings.behaviorMode,'free');assert.equal(session.settings.walking,true);
    const fixed=session.prepareManual('fixed-pose',{pose:settings.pose,behaviorMode:'fixed'},edits);
    assert.ok(fixed);assert.equal(session.validateEvent(fixed,edits),true);assert.equal(session.commit(fixed.id,fixed.revision),true);
    assert.equal(session.settings.pose,settings.pose);assert.equal(session.settings.behaviorMode,'fixed');assert.equal(session.settings.walking,false);
  }finally{state.dispose();composition.dispose();}
});
