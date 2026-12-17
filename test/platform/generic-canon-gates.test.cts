const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCanon } = require('../../dist/runtime/canon-factory.cjs');

function fixture({ curated = true, branch = 'none' } = {}) {
  const dialogue = [
    { id: 'Message_1_1_0_1', actor: 'sample', zhHans: '日常问候。' },
    { id: 'Message_2_1_0_1', actor: 'sample', zhHans: '特定剧情。' },
    { id: 'Message_3_1_0_1', actor: 'sample', zhHans: '未知剧情。' },
    { id: 'Message_4_1_0_1', actor: 'sample', zhHans: '隔离资料。' },
    { id: 'Message_5_1_0_1', actor: 'sample', zhHans: '其他分支。' },
  ];
  const documents = {
    profile: { identity: { summary: '基础身份。' }, sampleSourceIds: [dialogue[0].id, dialogue[3].id], styleRules: [], worldview: [{ fact: '条件世界设定。', requiresGroups: ['Message_2_1_0'] }] },
    dialogue: { lines: dialogue }, relationship: { groups: [], branch, instruction: '按照角色设定相处。' },
    canonRules: { outfitScene: {}, sceneTerms: {}, gates: { [dialogue[4].id]: { groups: ['Message_5_1_0'], relationshipBranch: 'vow' } }, groupGates: { Message_2_1_0: { adultMode: true } } },
    persona: { roleInstruction: '样例角色。' }, appearanceRules: { defaults: { outfit: 'base' } },
    facts: { facts: [{ text: '共同事实。' }, { text: '条件事实。', requiresGroups: ['Message_2_1_0'] }, { text: '特定分支事实。', requiresBranch: 'vow' }] },
    canonContext: { quarantinedIds: [dialogue[3].id] },
  };
  const pack = { manifest: { characterId: 'sample.role', identity: { actor: 'sample' }, runtime: { adapter: 'layered-v1' }, ...(curated ? { entrypoints: { canonContext: 'context.json' } } : {}) }, read: key => documents[key] };
  return { api: createCanon({ pack }), dialogue, documents };
}

test('curated roles restrict dialogue and facts to the selected conditions', () => {
  const { api, dialogue } = fixture();
  const base = { text: '剧情', story: { unlockedGroups: [] }, settings: {} };
  assert.deepEqual(api.retrieve(base).map(row => row.id), [dialogue[0].id]);
  assert.match(api.buildContext(base).summary, /共同事实/);
  assert.doesNotMatch(api.buildContext(base).summary, /条件事实|条件世界设定|特定分支事实/);
  const unlocked = { ...base, story: { unlockedGroups: ['Message_2_1_0', 'Message_3_1_0', 'Message_4_1_0', 'Message_5_1_0'] } };
  assert.equal(api.allowed(dialogue[1], unlocked), false);
  assert.equal(api.allowed(dialogue[2], unlocked), true);
  assert.equal(api.allowed(dialogue[3], unlocked), false);
  assert.equal(api.allowed(dialogue[4], unlocked), false);
  const adult = { ...unlocked, adultMode: true };
  assert.equal(api.allowed(dialogue[1], adult), true);
  assert.match(api.buildContext(adult).summary, /条件事实/);
  assert.match(api.buildContext(adult).summary, /条件世界设定/);
  assert.doesNotMatch(api.buildContext(adult).summary, /特定分支事实/);
  assert.equal(api.Facts.allowed({ requiresBranch: 'vow' }, adult), false);
  assert.equal(fixture({ branch: 'vow' }).api.allowed(dialogue[4], unlocked), true);
});

test('ordinary authored roles retain their ungated dialogue and reject invalid curated metadata', () => {
  const regular = fixture({ curated: false });
  assert.equal(regular.api.allowed(regular.dialogue[2], {}), true);
  assert.equal(regular.api.allowed(regular.dialogue[1], {}), false);
  assert.equal(regular.api.allowed(regular.dialogue[4], {}), false);
  const invalid = { manifest: { identity: { actor: 'sample' }, runtime: { adapter: 'layered-v1' }, entrypoints: { canonContext: 'context.json' } }, read: key => ({ profile: { identity: {} }, dialogue: { lines: [] }, relationship: {}, canonRules: {}, persona: {}, appearanceRules: { defaults: {} }, facts: { facts: [] }, canonContext: {} })[key] };
  assert.throws(() => createCanon({ pack: invalid }), /隔离资料无效/);
});
