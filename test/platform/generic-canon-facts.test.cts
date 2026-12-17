const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createCanon } = require('../../dist/runtime/canon-factory.cjs');
const { createAI } = require('../../dist/runtime/ai-factory.cjs');
const { listenLoopback } = require('../../tools/loopback-port.cts');

function fixture() {
  const documents = {
    profile: { identity: { name: '阿澄', subjectIds: ['sample.self'], summary: '样例角色' }, sampleSourceIds: [], styleRules: [], catchphrases: [], relationships: [], worldview: [] },
    dialogue: { lines: [{ id: 'Message_1_1_0_1', actor: 'sample', zhHans: '普通的角色对话。' }, { id: 'Message_2_1_0_1', actor: 'sample', zhHans: '特定分支的角色对话。' }] },
    relationship: { groups: [], branch: 'none', instruction: '按角色资料相处。' },
    canonRules: { outfitScene: {}, sceneTerms: {}, gates: {}, groupGates: {} },
    persona: { roleInstruction: '样例角色。', evidenceInstruction: '参考已确认资料。', responseInstruction: '自然回应。', fallbackText: '这件事我还不了解。' },
    appearanceRules: { defaults: { outfit: 'base' } },
    facts: { facts: [{ id: 'self-age', subject: 'sample.self', topic: 'age', text: '阿澄三十岁。', answer: '三十岁。', value: 30, precision: 'exact', evidenceKind: 'explicit', sourceIds: ['age-source'], requiresGroups: [], requiresBranch: '' }], evidence: { 'age-source': { zhHans: '已核对的年龄资料。' } } },
    canonContext: { quarantinedIds: [] },
  };
  const pack = { manifest: { name: '阿澄', characterId: 'sample.role', identity: { actor: 'sample' }, runtime: { adapter: 'layered-v1' }, entrypoints: { canonContext: 'context.json' } }, read: key => documents[key] };
  return { documents, pack, create: () => createCanon({ pack }) };
}

test('explicit sourced self facts correct direct claims and preserve author-provided fallback', () => {
  const api = fixture().create();
  const context = { latestText: '你今年几岁？' };
  const check = api.validateResponse('我今年二十七岁。', context);
  assert.deepEqual(check, { ok: false, reason: 'fact-contradiction', factIds: ['self-age'], sourceIds: ['age-source'] });
  assert.equal(api.validateResponse('我今年30岁。', context).ok, true);
  assert.equal(api.validateResponse('二十七岁。', context).ok, false);
  assert.deepEqual(api.Facts.query(context).facts.map(fact => fact.id), ['self-age']);
  assert.deepEqual(api.fallback(context, check), { text: '三十岁。', sourceIds: ['age-source'], factIds: ['self-age'], kind: 'adaptation', evidenceKind: 'fact-adaptation' });
  assert.equal(api.validateResponse('我三十岁。').ok, true);
  assert.equal(api.validateResponse('我二十七岁。').ok, false);
});

test('quotation, history, uncertainty and other subjects remain outside deterministic checks', () => {
  const api = fixture().create(), context = { latestText: '你今年几岁？' };
  for (const text of ['你今年二十七岁。', '我不是二十七岁。', '如果我今年二十七岁。', '我以前二十七岁。', '我二十七岁时入行。', '我三十多岁。', '你说“我二十七岁”。']) {
    assert.equal(api.validateResponse(text, context).ok, true, text);
  }
  assert.equal(api.validateResponse('二十七岁。', { latestText: '别人几岁？' }).ok, true);
  assert.equal(api.validateResponse('二十七岁。', { latestText: '你的朋友几岁？' }).ok, true);
});

test('self identity, explicit source, precision and nonconflicting values bound automatic checks', () => {
  for (const modify of [
    data => { delete data.profile.identity.subjectIds; },
    data => { data.facts.facts[0].subject = 'another.person'; },
    data => { data.facts.facts[0].precision = 'approximate'; },
    data => { data.facts.facts[0].evidenceKind = 'inferred'; },
    data => { delete data.facts.evidence['age-source']; },
    data => { data.facts.facts.push({ ...data.facts.facts[0], id: 'conflict', value: 31 }); },
  ]) {
    const f = fixture(); modify(f.documents);
    assert.equal(f.create().validateResponse('我今年二十七岁。').ok, true);
  }
  const derived = fixture(); delete derived.documents.facts.facts[0].value;
  assert.equal(derived.create().validateResponse('我今年二十七岁。').ok, false);
  derived.documents.facts.facts[0].text = '阿澄，三十岁。';
  assert.equal(derived.create().validateResponse('我今年二十七岁。').ok, false);
  derived.documents.facts.facts[0].text = '朋友二十七岁，阿澄三十岁。';
  assert.equal(derived.create().validateResponse('我今年二十七岁。').ok, true);
});

test('explicit tenure, entry and mastery facts keep their own units and topics', () => {
  const f = fixture(), base = f.documents.facts.facts[0];
  f.documents.facts.facts.push({ ...base, id: 'tenure', topic: 'tenure', value: 12 }, { ...base, id: 'entry', topic: 'entry', value: 18 }, { ...base, id: 'mastery', topic: 'mastery', value: 8 });
  const api = f.create();
  for (const text of ['我工龄十年。', '我十八岁入行。', '我花了八年出师。']) {
    assert.equal(api.validateResponse(text).ok, text !== '我工龄十年。', text);
  }
  assert.equal(api.validateResponse('我工作了十年。').ok, false);
  assert.equal(api.validateResponse('我二十岁入行。').ok, false);
  assert.equal(api.validateResponse('我花了七年出师。').ok, false);
  assert.equal(api.validateResponse('十年。', { latestText: '你工作了几年？' }).ok, false);
  assert.equal(api.validateResponse('十八岁。', { latestText: '你几岁入行？' }).ok, true);
  assert.equal(api.validateResponse('十八年。', { latestText: '你几岁入行？' }).ok, true);
});

test('conflicting fallback and gated quotations use the neutral response', () => {
  const f = fixture();
  f.documents.facts.facts[0].answer = '我今年二十七岁。';
  let api = f.create();
  const wrong = api.validateResponse('我今年二十七岁。');
  assert.equal(api.fallback({}, wrong).text, '这件事我还不了解。');
  f.documents.facts.facts[0].answer = '特定分支的角色对话。';
  api = f.create();
  assert.equal(api.fallback({}, wrong).text, '这件事我还不了解。');
});

test('missing authored answer uses the evidenced value with its topic and unit', () => {
  const f = fixture(); delete f.documents.facts.facts[0].answer;
  const api = f.create(), context = { latestText: '你今年几岁？' }, check = api.validateResponse('我今年二十七岁。', context);
  assert.deepEqual(api.fallback(context, check), { text: '30岁。', sourceIds: ['age-source'], factIds: ['self-age'], kind: 'adaptation', evidenceKind: 'fact-adaptation' });
});

test('story requirements, source gates and quarantines apply to summaries and corrections', () => {
  const f = fixture(), fact = f.documents.facts.facts[0];
  fact.requiresGroups = ['route-a']; fact.requiresBranch = 'vow';
  let api = f.create();
  assert.doesNotMatch(api.profileSummary({ story: { unlockedGroups: ['route-a'] } }), /三十岁/);
  assert.equal(api.validateResponse('我今年二十七岁。', { story: { unlockedGroups: ['route-a'] } }).ok, true);
  f.documents.relationship.branch = 'vow'; api = f.create();
  const unlocked = { story: { unlockedGroups: ['route-a'] } };
  assert.match(api.profileSummary(unlocked), /三十岁/);
  assert.equal(api.validateResponse('我今年二十七岁。', unlocked).ok, false);
  f.documents.canonRules.gates['age-source'] = { adultMode: true };
  api = f.create();
  assert.doesNotMatch(api.profileSummary(unlocked), /三十岁/);
  assert.equal(api.validateResponse('我今年二十七岁。', unlocked).ok, true);
  assert.equal(api.validateResponse('我今年二十七岁。', { ...unlocked, adultMode: true }).ok, false);
  f.documents.canonContext.quarantinedIds.push('age-source'); api = f.create();
  assert.doesNotMatch(api.profileSummary({ ...unlocked, adultMode: true }), /三十岁/);
  assert.equal(api.validateResponse('我今年二十七岁。', { ...unlocked, adultMode: true }).ok, true);
});

test('source quotation respects story access and the fingerprint includes dialogue changes', () => {
  const f = fixture();
  f.documents.profile.sampleSourceIds = ['Message_1_1_0_1'];
  const api = f.create();
  assert.equal(api.validateResponse('普通的角色对话。').reason, 'verified-quote');
  assert.equal(api.validateResponse('特定分支的角色对话。').reason, 'locked-source');
  assert.equal(api.validateResponse('特定分支的角色对话。', { story: { unlockedGroups: ['Message_2_1_0'] } }).reason, 'verified-quote');
  f.documents.dialogue.lines[0].zhHans = '已更新的角色对话。';
  assert.notEqual(api.fingerprint(), f.create().fingerprint());
});

test('real AI request uses the selected role fact for one-pass fallback', async t => {
  const f = fixture(), canon = f.create();
  let calls = 0;
  const server = http.createServer(async (request, response) => {
    for await (const chunk of request) void chunk;
    calls++;
    response.end(JSON.stringify({ choices: [{ message: { content: '我今年二十七岁。' } }] }));
  });
  await listenLoopback(server);
  t.after(() => { server.closeAllConnections(); server.close(); });
  const mood = { instruction: () => '', table: () => [], span: () => ({}) };
  const ai = createAI({ pack: f.pack, canon, touchDialogue: { buildPrompt: () => '' }, mood });
  const results = [];
  const reply = await ai.reply({ config: { baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', model: 'local-test' }, text: '你今年几岁？', onResult: value => results.push(value) });
  assert.equal(reply, '三十岁。');
  assert.equal(calls, 1);
  assert.equal(results[0].reason, 'fact-contradiction');
  assert.deepEqual(results[0].sourceIds, ['age-source']);
});
