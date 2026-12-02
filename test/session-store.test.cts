// @ts-nocheck — Existing JavaScript contracts need explicit types.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SessionStore } = require('../dist/runtime/session-store.cjs');
const Worldbook = require('../dist/runtime/worldbook.cjs');

test('SessionStore migrates legacy history, creates/switches/deletes sessions, and persists JSONL', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-sessions-'));
  try {
    const store = new SessionStore(dir, [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '嗯，我在。' },
    ]);
    assert.equal(store.list().sessions.length, 1);
    assert.equal(store.readMessages().length, 2);

    const s2 = store.create({ title: '祭典之夜', timelineId: 'ch3-festival', timelineOrder: 3, memoryPolicy: 'isolated' });
    assert.equal(store.active().id, s2.id);
    assert.equal(store.active().timelineOrder, 3);
    assert.equal(store.active().memoryPolicy, 'isolated');
    store.append(s2.id, [
      { id: 'u1', role: 'user', text: '去逛祭典吗？', time: Date.now() },
      { id: 'a1', role: 'assistant', text: '走吧。', time: Date.now() },
    ]);
    assert.equal(store.readMessages(s2.id).length, 2);

    const reloaded = new SessionStore(dir, []);
    assert.equal(reloaded.list().sessions.length, 2);
    assert.equal(reloaded.active().id, s2.id);
    assert.equal(reloaded.readMessages(s2.id).length, 2);

    reloaded.switchTo('default');
    assert.equal(reloaded.active().id, 'default');
    reloaded.remove(s2.id);
    assert.equal(reloaded.list().sessions.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Worldbook.select deterministically filters entries by timelineOrder', () => {
  const book = {
    ...Worldbook.empty('test.role'),
    entries: [
      { id: 'early', title: '初遇', content: '刚认识时的设定', keywords: ['认识'], enabled: true, always: false, priority: 10, timeline: { from: 1, until: 3 } },
      { id: 'late', title: '同居后', content: '结局后同居的秘密', keywords: ['认识'], enabled: true, always: false, priority: 10, timeline: { from: 5 } },
    ],
  };
  const atT2 = Worldbook.select(book, '我们刚认识的时候', { timelineOrder: 2 });
  assert.ok(atT2.text.includes('初遇'));
  assert.ok(!atT2.text.includes('同居后'));
  assert.equal(atT2.entries.find((e) => e.id === 'late').reason, 'timeline');

  const atT6 = Worldbook.select(book, '我们刚认识的时候', { timelineOrder: 6 });
  assert.ok(!atT6.text.includes('初遇'));
  assert.ok(atT6.text.includes('同居后'));
});
