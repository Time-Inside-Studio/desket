const { test } = require('node:test');
const assert = require('node:assert/strict');
const { temporary } = require('../fixtures/temporary.cts');
const { packageBase, Store } = require('../../dist/runtime/collection-worldbook.cjs');

function fixture(context) {
  const root = temporary(context, 'collection-worldbook-query-');
  const source = {
    collectionId: 'test.collection',
    entries: [
      { id: 'person', title: '未安装人物', content: '花园中的人物', keywords: ['花园'], sourceIds: ['person-source'] },
      { id: 'secret', title: '隐藏资料', content: '花园中的剧情', keywords: ['花园'], spoiler: true, sourceIds: ['secret-source'] },
      { id: 'relation', title: '关系', content: '花园中的关系', keywords: ['花园'] },
      { id: 'event', title: '事件', content: '花园中的事件', keywords: ['花园'] },
    ],
    sources: { 'person-source': { title: '人物来源', text: '人物来源正文' }, 'secret-source': { title: '剧情来源', text: '隐藏来源正文' } },
  };
  const { base, sources } = packageBase('test.collection', '测试集合', source);
  return { source, store: new Store(root, { collectionId: 'test.collection', base, sourceRecords: sources }) };
}

test('search filters hidden entries before returning collection worldbook results', t => {
  const { store } = fixture(t), visible = store.view({ query: '花园' });
  assert.deepEqual(visible.rows.map(row => row.id), ['person', 'relation', 'event']);
  assert.equal(visible.hidden, 1);
  assert.equal(store.view({ query: '隐藏资料' }).rows.length, 0);
  assert.equal(store.view({ query: '隐藏资料', spoilers: true }).rows[0].id, 'secret');
  assert.equal(store.view({ query: '未安装人物' }).rows[0].id, 'person');
});

test('sources require a separate request and respect the current spoiler setting', t => {
  const { store } = fixture(t), visible = store.view({ spoilers: true });
  assert.ok(visible.rows.every(row => !Object.hasOwn(row, 'sourceIds')));
  assert.equal(store.sources('person').sources[0].text, '人物来源正文');
  assert.throws(() => store.sources('secret'), /当前显示范围/);
  assert.equal(store.sources('secret', { spoilers: true }).sources[0].text, '隐藏来源正文');
  assert.throws(() => store.sources('missing'), /当前显示范围/);
});

test('collection documents reject duplicate identities and unresolved source references', t => {
  const { source } = fixture(t);
  assert.throws(() => packageBase('test.collection', '测试集合', { ...source, entries: [source.entries[0], source.entries[0]] }), /重复/);
  assert.throws(() => packageBase('test.collection', '测试集合', { ...source, entries: [{ ...source.entries[0], sourceIds: ['missing'] }] }), /来源/);
});
