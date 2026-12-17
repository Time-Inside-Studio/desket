const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseCsv, sourceIndex, supplementEvidence, confirmFactSubjects, confirmRelationIdentities, nextPackageVersion, uniqueSourceTexts, matchMapDialogue, parseCandidateArchive } = require('../tools/remake-resource-packages.ts');

test('candidate archive parsing preserves provenance and starts each review as pending', () => {
  const records = parseCandidateArchive([
    '来源：Message.csv；SHA-256：abc',
    'ID: Message_1', 'Actor: actor', 'JA: "line\\ntext"', '简体: "译文"',
    '繁體: "譯文"', 'EN: "line"', '地图原文候选：1 处；剧情分支与说话人仍待核对。',
    '  Map001.json event=2 page=1 command=3 indent=0', '',
  ].join('\n'));
  assert.deepEqual(records, [{ id: 'Message_1', actor: 'actor', ja: 'line\ntext', zhHans: '译文', zhHant: '譯文', en: 'line',
    mapReferences: ['Map001.json event=2 page=1 command=3 indent=0'], speakerReview: 'pending', semanticReview: 'pending',
    branchReview: 'pending', sourceReview: 'pending', decision: 'pending' }]);
  assert.throws(() => parseCandidateArchive('ID: Message_2'), /incomplete/);
});

test('confirmed relation identities bind exact relation IDs and reject conflicts atomically', () => {
  const profile: { relationships: Array<{ id: string; name: string; entityId?: string }> } = { relationships: [{ id: 'friend', name: '朋友' }, { id: 'leader', name: '领队', entityId: 'example.leader' }] };
  assert.equal(confirmRelationIdentities(profile, undefined), false);
  assert.throws(() => confirmRelationIdentities(profile, { friend: 'example.friend', missing: 'example.missing' }), /invalid or absent/);
  assert.equal(profile.relationships[0].entityId, undefined);
  assert.throws(() => confirmRelationIdentities(profile, { leader: 'example.other' }), /conflicts/);
  assert.throws(() => confirmRelationIdentities(profile, { friend: '../outside' }), /invalid/);
  assert.equal(confirmRelationIdentities(profile, { friend: 'example.friend', leader: 'example.leader' }), true);
  assert.equal(profile.relationships[0].entityId, 'example.friend');
  assert.equal(confirmRelationIdentities(profile, { friend: 'example.friend' }), false);
});

test('package versions advance by an explicit bounded number of patches', () => {
  assert.equal(nextPackageVersion('1.3.1'), '1.3.2');
  assert.equal(nextPackageVersion('1.3.1', 2), '1.3.3');
  for (const count of [0, -1, 1.5, 101, '2']) assert.throws(() => nextPackageVersion('1.3.1', count), /increment/);
  assert.throws(() => nextPackageVersion('invalid', 1), /cannot be advanced/);
});

test('confirmed self subjects are explicit, present in facts and preserve existing identities', () => {
  const profile: { identity: { subjectIds?: string[] } } = { identity: {} }, facts = { facts: [{ subject: 'sample.self' }, { subject: 'sample.other' }] };
  assert.equal(confirmFactSubjects(profile, facts, undefined), false);
  assert.equal(confirmFactSubjects(profile, facts, ['sample.self']), true);
  assert.deepEqual(profile.identity.subjectIds, ['sample.self']);
  assert.equal(confirmFactSubjects(profile, facts, ['sample.self']), false);
  assert.throws(() => confirmFactSubjects(profile, facts, ['sample.other']), /conflict/);
  assert.throws(() => confirmFactSubjects({ identity: {} }, facts, ['missing']), /invalid/);
  assert.throws(() => confirmFactSubjects({ identity: {} }, facts, ['sample.self', 'sample.self']), /invalid/);
  assert.throws(() => confirmFactSubjects({ identity: {} }, null, ['sample.self']), /invalid/);
});

test('source CSV retains quoted commas, line breaks and escaped quotes', () => {
  assert.deepEqual(parseCsv('\uFEFFid,text\r\nfirst,"one, two\nthree ""four"""\r\n'), [
    ['id', 'text'], ['first', 'one, two\nthree "four"'],
  ]);
  assert.throws(() => parseCsv('id,"unfinished'), /Unclosed/);
});

test('map provenance records only unique exact literal text and retains source coordinates', () => {
  const csv = 'メッセージID,キャラ,日本語,英語,簡体,繁体\n' +
    'Message_1,actor,unique,English,简体,繁體\n' +
    'Message_2,actor,repeated,English,简体,繁體\n' +
    'Message_3,actor,repeated,English,简体,繁體\n';
  const texts = uniqueSourceTexts(sourceIndex(csv)), references = new Map();
  const command = (expression: string) => ({ code: 122, indent: 2, parameters: [4, 4, 0, 4, expression] });
  matchMapDialogue('Map001.json', { events: [null, { id: 7, pages: [{ list: [
    command('`unique`'), command('`repeated`'), command('`unique${value}`'), command('`unique\\n`'),
  ] }] }] }, texts, references);
  assert.deepEqual([...references], [['Message_1', { count: 1, locations: [
    { file: 'Map001.json', event: 7, page: 1, command: 1, indent: 2 },
  ] }]]);
});

test('map provenance captures active page and branch conditions without treating them as facts', () => {
  const texts = new Map([['first', 'Message_1'], ['second', 'Message_2'], ['third', 'Message_3']]), references = new Map();
  const message = (text, indent) => ({ code: 122, indent, parameters: [4, 4, 0, 4, '`' + text + '`'] });
  matchMapDialogue('Map042.json', { events: [{ id: 9, name: 'event', pages: [{ conditions: {
    switch1Valid: true, switch1Id: 12, variableValid: true, variableId: 34, variableValue: 2, selfSwitchValid: true, selfSwitchCh: 'A',
  }, list: [
    { code: 111, indent: 0, parameters: [0, 12, 0] }, message('first', 1),
    { code: 411, indent: 0, parameters: [] }, message('second', 1), { code: 412, indent: 0, parameters: [] },
    message('third', 0),
  ] }] }] }, texts, references);
  const location = id => references.get(id).locations[0];
  assert.equal(location('Message_1').eventName, 'event');
  assert.deepEqual(location('Message_1').conditions, { switch1: 12, variable: { id: 34, value: 2 }, selfSwitch: 'A' });
  assert.deepEqual(location('Message_1').branches, [{ kind: 'if', command: 1, parameters: [0, 12, 0] }]);
  assert.deepEqual(location('Message_2').branches, [{ kind: 'else', command: 3, parameters: [], condition: [0, 12, 0] }]);
  assert.equal(location('Message_3').branches, undefined);
});

test('map provenance retains nested choices and bounds raw condition parameters', () => {
  const references = new Map(), texts = new Map([['inside', 'Message_1'], ['cancelled', 'Message_2'], ['after', 'Message_3']]);
  const message = (text, indent) => ({ code: 122, indent, parameters: [4, 4, 0, 4, '`' + text + '`'] });
  matchMapDialogue('Map043.json', { events: [{ id: 1, pages: [{ list: [
    { code: 111, indent: 0, parameters: [12, 'x'.repeat(700), { ignored: true }] },
    { code: 102, indent: 1, parameters: [] }, { code: 402, indent: 1, parameters: [0, 'Option'] },
    message('inside', 2), { code: 403, indent: 1, parameters: [] }, message('cancelled', 2),
    { code: 404, indent: 1, parameters: [] }, { code: 412, indent: 0, parameters: [] }, message('after', 0),
  ] }] }] }, texts, references);
  const branches = id => references.get(id).locations[0].branches;
  assert.equal(branches('Message_1')[0].parameters[1].length, 512);
  assert.equal(branches('Message_1')[0].parameters[2], null);
  assert.equal(branches('Message_1')[1].kind, 'choice');
  assert.equal(branches('Message_2')[1].kind, 'cancel');
  assert.equal(branches('Message_3'), undefined);
});

test('evidence supplementation preserves existing values and skips ambiguous or mismatched sources', () => {
  const csv = 'メッセージID,キャラ,日本語,英語,簡体,繁体\n' +
    'Message_1,actor,original,English,简体,繁體\n' +
    'Message_2,actor,original,English,简体,繁體\n' +
    'Message_2,other,other,Other,其他,其他\n' +
    'Message_3,other,original,English,简体,繁體\n';
  const source = sourceIndex(csv);
  const facts: { evidence: Record<string, { actorSource: string; ja: string; en?: string; zhHant?: string }> } = { evidence: {
    Message_1: { actorSource: 'actor', ja: 'original', en: 'Existing' },
    Message_2: { actorSource: 'actor', ja: 'original' },
    Message_3: { actorSource: 'actor', ja: 'original' },
  } };
  const report = supplementEvidence(facts, source);
  assert.deepEqual(report.added, [{ id: 'Message_1', field: 'zhHant' }]);
  assert.equal(facts.evidence.Message_1.en, 'Existing');
  assert.equal(facts.evidence.Message_1.zhHant, '繁體');
  assert.deepEqual(report.conflicts, [
    { id: 'Message_2', reason: 'duplicate-source-id' },
    { id: 'Message_3', reason: 'source-content-differs' },
  ]);
});

test('evidence continuations require ordered unique IDs, one speaker and matching translations', () => {
  const header = 'メッセージID,キャラ,日本語,英語,簡体,繁体\n';
  const body = 'Message_1,actor,first,one,甲,甲\nMessage_1_,,second,two,乙,乙\n';
  const base = { actor: 'actor', sourceIds: ['Message_1', 'Message_1_'], ja: 'first\nsecond', zhHans: '甲\n乙' };
  const run = (patch = {}, rows = body) => {
    const entry: typeof base & { en?: string; zhHant?: string } = { ...base, ...patch };
    return { entry, result: supplementEvidence({ evidence: { Message_1: entry } }, sourceIndex(header + rows)) };
  };
  const success = run();
  assert.deepEqual(success.result.conflicts, []);
  assert.equal(success.entry.en, 'one\ntwo');
  assert.equal(success.entry.zhHant, '甲\n乙');
  for (const { entry, result } of [run({ actor: 'other' }), run({ zhHans: 'edited' }),
    run({ sourceIds: ['Message_1', 'Message_2'] }), run({}, body.replace('_,,', '_,other,')),
    run({}, body.split('\n')[0]), run({}, body + body.split('\n')[1])]) {
    assert.equal(result.conflicts.length, 1);
    assert.equal(entry.en, undefined);
  }
});
