// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const Canon=require('../dist/runtime/canon.cjs'),S=require('../dist/runtime/state.cjs'),R=require('../dist/runtime/relationship.cjs');
test('new and legacy saves share the completed ExampleCharacter route without merging special memories',()=>{
  for(const old of [undefined,{version:3,affection:0,story:{relationshipBranch:'none',unlockedGroups:[]}},{version:3,affection:100,story:{relationshipBranch:'intimate'}}]){
    const s=S.normalize(old);
    assert.equal(s.story.relationshipBranch,R.branch);assert.deepEqual(s.story.unlockedGroups,R.groups);
    assert.equal(Object.hasOwn(s,'affection'),false);assert.equal(Object.hasOwn(s,'milestones'),false);
    assert.equal(s.settings.adultMode,false);assert.equal(s.story.drunk,false);
    assert.equal(Canon.allowed(Canon.byId.get('Message_35_3_0_28'),s),true);
    assert.equal(Canon.allowed(Canon.byId.get('Message_28_12_1_3'),s),false);
  }
});
test('the premise confirms graduation, meeting mother and cohabitation but not marriage or children',()=>{
  const context=Canon.buildContext({text:'我们现在是什么关系？'});
  assert.match(context.summary,/主角已毕业.*已见过主角母亲.*已开始同居/);
  assert.match(context.summary,/用户承接.*主角/);assert.match(context.summary,/尚未正式结婚/);
  assert.doesNotMatch(context.summary,/现实用户不能自动等同主人公|现实用户不是自动等同于该主人公/);
  for(const text of ['我们在交往。','你是我的恋人。','我们已经开始同居了。','将来再商量结婚的事。'])assert.equal(Canon.validateResponse(text).ok,true,text);
  for(const text of ['我们已经结婚了。','我们结婚了。','你是我的妻子。','我想起和狸丸交往的事了。'])assert.equal(Canon.validateResponse(text).ok,false,text);
});
test('preserved worldview facts cannot reintroduce the pending-partner branch into cohabitation',()=>{
  const facts=require('../assets/character-facts.json');
  assert.deepEqual(Canon.profile.canonFacts,facts.facts);
  const pending=facts.facts.find(fact=>fact.id==='bunji-partner-pending');
  const accepted=facts.facts.find(fact=>fact.id==='bunji-partner-accepted');
  const story=Canon.companionStory({unlockedGroups:['Message_34_3_11','Message_34_3_12']});
  assert.equal(Canon.Facts.allowed(pending,{story}),false);
  assert.equal(Canon.Facts.allowed(accepted,{story}),true);
});
