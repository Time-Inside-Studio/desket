const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SessionStore } = require('../dist/runtime/session-store.cjs');
const { ProfileDatabase } = require('../dist/runtime/platform/profile-database.cjs');
const Worldbook = require('../dist/runtime/worldbook.cjs');

test('sessions persist in SQLite across reopen, with independent profile identity and transactional turns', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-sessions-'));
  const file = path.join(dir, 'desket.db');
  const profile = { profileId: 'profile-1', characterId: 'test.role', name: '测试角色' };
  const other = { profileId: 'profile-2', characterId: 'test.other', name: '另一角色' };
  let database = new ProfileDatabase(file);
  try {
    const store = new SessionStore(database, profile);
    const otherStore = new SessionStore(database, other);
    assert.equal(store.list().sessions.length, 1);
    assert.deepEqual(store.readMessages(), []);
    assert.equal(otherStore.active().id, 'default');

    const s2 = store.create({ title: '祭典之夜', timelineId: 'ch3-festival', timelineOrder: 3, memoryPolicy: 'isolated' });
    assert.equal(store.active().id, s2.id);
    assert.equal(store.active().timelineOrder, 3);
    assert.equal(store.active().memoryPolicy, 'isolated');
    const turn = [
      { id: 'u1', role: 'user', text: '去逛祭典吗？', time: 30, action: '招手' },
      { id: 'a1', role: 'assistant', text: '走吧。', time: 10, presentation: [{ text: '走吧。' }] },
    ];
    assert.throws(() => store.append(s2.id, [turn[0], { ...turn[1], text: null }]), /消息格式无效/);
    assert.deepEqual(store.readMessages(), []);
    assert.equal(store.active().messageCount, 0);
    store.append(s2.id, turn);
    store.update(s2.id, { summary: '约好去祭典', pinned: true, archived: true });
    store.resetContext();
    store.append(s2.id, [{ ...turn[1], id: 'a2' }], { contextTexts: [null] });
    assert.deepEqual(store.historyForContext(), []);
    assert.deepEqual(otherStore.readMessages(), []);

    database.close();
    database = new ProfileDatabase(file);
    const reloaded = new SessionStore(database, profile);
    assert.equal(reloaded.list().sessions.length, 2);
    assert.equal(reloaded.active().id, s2.id);
    assert.equal(reloaded.active().summary, '约好去祭典');
    assert.equal(reloaded.active().pinned, true);
    assert.equal(reloaded.active().archived, true);
    assert.deepEqual(reloaded.readMessages(s2.id).slice(0, 2), turn);
    assert.deepEqual(reloaded.historyForContext(), []);
    reloaded.append(s2.id, [turn[0]], { contextTexts: ['用于模型的文字'] });
    assert.deepEqual(reloaded.historyForContext(), [{ role: 'user', content: '用于模型的文字' }]);
    assert.equal(new SessionStore(database, other).active().id, 'default');

    reloaded.switchTo('default');
    assert.equal(reloaded.active().id, 'default');
    reloaded.switchTo(s2.id);
    reloaded.remove(s2.id);
    assert.equal(reloaded.list().sessions.length, 1);
    assert.equal(reloaded.active().id, 'default');
    assert.equal(database.db.query('SELECT COUNT(*) AS count FROM messages').get().count, 0);
    reloaded.append('default', turn);
    const reopenedOther = new SessionStore(database, other);
    reopenedOther.append('default', [turn[0]]);
    reloaded.clearAllMessages();
    assert.equal(reloaded.active().messageCount, 0);
    assert.deepEqual(reloaded.readMessages(), []);
    assert.deepEqual(reopenedOther.readMessages(), [turn[0]]);
    assert.equal(fs.existsSync(path.join(dir, 'sessions')), false);
  } finally {
    database.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('chat initialization and nested application transactions roll back together', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-chat-transaction-'));
  const database = new ProfileDatabase(path.join(dir, 'desket.db'));
  const profile = { profileId: 'profile-transaction', characterId: 'test.transaction', name: '测试角色' };
  const row = { id: 'message-1', role: 'user', text: '你好', time: 1 };
  try {
    const session = {
      id: 'default', title: '默认会话', automaticTitle: null, timelineId: 'default', timelineOrder: null,
      memoryPolicy: 'timeline', pinned: false, archived: false, summary: '', createdAt: 1, updatedAt: 1,
    };
    assert.throws(() => new SessionStore(database, profile, {
      activeSessionId: 'default', sessions: [{ session, rows: [row, { ...row, text: null }] }],
    }), /消息格式无效/);
    assert.equal(database.db.query('SELECT COUNT(*) AS count FROM role_profiles').get().count, 0);
    assert.equal(database.db.query('SELECT COUNT(*) AS count FROM sessions').get().count, 0);

    const store = new SessionStore(database, profile);
    assert.throws(() => database.immediateTransaction(() => {
      const created = store.create({ title: '临时会话' });
      store.append(created.id, [row]);
      throw Error('回滚应用事务');
    }), /回滚应用事务/);
    assert.equal(store.active().id, 'default');
    assert.equal(store.list().sessions.length, 1);
    assert.deepEqual(store.readMessages(), []);
    assert.equal(database.db.query('SELECT COUNT(*) AS count FROM messages').get().count, 0);
  } finally {
    database.close();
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

test('MEM-05: readMessagesByIds finds exact targets beyond 200 newer rows, keeps raw text, isolates profiles and surfaces duplicates', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-source-read-'));
  const database = new ProfileDatabase(path.join(dir, 'desket.db'));
  const profile = { profileId: 'p1', characterId: 'test.role', name: '角色A' };
  const other = { profileId: 'p2', characterId: 'test.role', name: '角色B' };
  try {
    const store = new SessionStore(database, profile);
    const otherStore = new SessionStore(database, other);
    const sid = store.active().id;
    store.append(sid, [
      { id: 'old-target', role: 'user', text: '原始文本', time: 10 },
      { id: 'replaced-target', role: 'user', text: '真正原文', time: 20 },
      { id: 'dup-target', role: 'user', text: '重复1', time: 30 },
      { id: 'dup-target', role: 'user', text: '重复2', time: 31 },
    ], { contextTexts: ['原始文本', '被替换的上下文', '重复1', '重复2'] });
    // Insert 250 newer messages so readMessages(limit=200) can no longer see the targets.
    const filler = Array.from({ length: 250 }, (_, i) => ({
      id: 'new-' + i, role: i % 2 === 0 ? 'user' : 'assistant', text: '填充' + i, time: 100 + i,
    }));
    store.append(sid, filler);
    otherStore.append(otherStore.active().id, [{ id: 'old-target', role: 'user', text: '其他角色', time: 99 }]);

    assert.equal(store.readMessages(sid).some(r => r.id === 'old-target'), false);
    const found = store.readMessagesByIds(sid, ['old-target', 'replaced-target', 'dup-target', 'absent']);
    const oldRows = found.filter(r => r.id === 'old-target');
    assert.equal(oldRows.length, 1);
    assert.equal(oldRows[0].message.text, '原始文本');
    assert.equal(oldRows[0].contextText, '原始文本');
    const replaced = found.filter(r => r.id === 'replaced-target');
    assert.equal(replaced.length, 1);
    assert.equal(replaced[0].message.text, '真正原文');
    assert.equal(replaced[0].contextText, '被替换的上下文');
    assert.equal(found.filter(r => r.id === 'dup-target').length, 2);
    assert.equal(found.filter(r => r.id === 'absent').length, 0);
  } finally {
    database.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
