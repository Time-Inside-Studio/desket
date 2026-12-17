const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ProfileDatabase } = require('../../dist/runtime/platform/profile-database.cjs');
const Collection = require('../../dist/runtime/platform/collection-package.cjs');
const Books = require('../../dist/runtime/collection-worldbook.cjs');
const Worldbook = require('../../dist/runtime/worldbook.cjs');
const DataPolicy = require('../../dist/runtime/platform/data-policy.cjs');

function source(groupId, content = '码头有一艘船。') {
  return {
    collectionId: groupId,
    entries: [
      { id: 'harbor', title: '码头', content, keywords: ['码头'], sourceIds: ['intro'] },
      { id: 'secret', title: '剧情资料', content: '剧情资料。', spoiler: true },
      { id: 'candidate', title: '候选', content: '等待确认。', eligibility: 'pending-corroboration' },
    ],
    sources: { intro: { title: '开场', text: '码头有一艘船。' } },
  };
}

test('collection workspaces isolate membership, snapshots, backups and package updates', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-collection-books-'));
  const database = new ProfileDatabase(path.join(root, 'profile.db'));
  t.after(() => { database.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const create = (id, doc = source(id)) => {
    const { base, sources } = Books.packageBase(id, id, doc);
    return new Books.Store(root, { database, collectionId: id, base, sourceRecords: sources });
  };
  const first = create('sample.collection'), second = create('other.collection');
  const initial = first.read(), snapshot = first.snapshot('sample.collection');
  const replacement = { id: 'harbor', title: '码头', content: '用户补充的码头。', scope: 'sample.collection', tier: 'keyword', keywords: ['码头'], spoiler: false, priority: 0 };
  first.mutate('edit', { entry: replacement }, initial.revision, first.base.version);
  const personal = { ...Worldbook.empty('test.alpha'), entries: [{ id: 'private', title: '个人', content: '角色个人资料。', keywords: [], enabled: true, always: true, priority: 0 }] };
  assert.match(Books.select(snapshot, personal, '码头').text, /码头有一艘船/);
  const updated = Books.select(first.snapshot('sample.collection'), personal, '码头');
  assert.match(updated.text, /用户补充的码头/);
  assert.match(updated.text, /角色个人资料/);
  assert.doesNotMatch(updated.text, /剧情资料|等待确认/);
  assert.equal(first.view().rows.find(row => row.id === 'harbor').origin, 'user-override');
  assert.equal(first.sources('harbor').sources[0].title, '开场');
  assert.equal(second.read().revision, 'new');
  assert.doesNotMatch(Books.select(second.snapshot('other.collection'), Worldbook.empty('test.beta'), '码头').text, /用户补充的码头|角色个人资料/);
  assert.doesNotMatch(Books.select(first.snapshot('other.collection'), personal, '码头').text, /用户补充的码头/);
  const backup = JSON.stringify(first.backup());
  assert.throws(() => second.restore(backup, 'new', second.base.version), /身份不匹配/);
  assert.throws(() => first.mutate('reset', { id: 'harbor' }, initial.revision, first.base.version), /其他位置修改/);
  const upgraded = create('sample.collection', source('sample.collection', '码头新版本。'));
  assert.equal(upgraded.view().rows.find(row => row.id === 'harbor').conflict, true);
  assert.doesNotMatch(Books.select(upgraded.snapshot('sample.collection'), personal, '码头').text, /用户补充的码头|码头新版本/);
  assert.throws(() => upgraded.restore(backup, upgraded.read().revision, first.base.version), /基础版本已变化/);
});

test('collection documents reject ambiguous identities, reserved entries and missing sources', () => {
  const valid = source('sample.collection');
  assert.doesNotThrow(() => Collection.validateWorldbook(valid, 'sample.collection', '示例集合'));
  for (const bad of [
    { ...valid, collectionId: 'other' },
    { ...valid, entries: [valid.entries[0], valid.entries[0]] },
    { ...valid, entries: [{ ...valid.entries[0], id: 'local-personal' }] },
    { ...valid, entries: [{ ...valid.entries[0], sourceIds: ['missing'] }] },
    { ...valid, entries: [{ ...valid.entries[0], eligibility: 'unknown' }] },
  ]) assert.throws(() => Collection.validateWorldbook(bad, 'sample.collection', '示例集合'), /pkg-collection-contract/);
  assert.throws(() => Books.packageBase('../outside', 'invalid', {}), /集合身份无效/);
  assert.equal(DataPolicy.collectionWorldbookPath('collection-worldbooks/sample.collection.json'), true);
  assert.equal(require('../../tools/package-privacy.cts').isPrivate('collection-worldbooks/sample.collection.json'), true);
  assert.equal(require('../../tools/package-privacy.cts').isPrivate('collection-worldbooks/unfinished.data'), true);
});
