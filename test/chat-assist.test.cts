const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createChatAssist } = require('../dist/runtime/role-chat-assist.cjs');
const { SessionStore } = require('../dist/runtime/session-store.cjs');
const { ProfileDatabase } = require('../dist/runtime/platform/profile-database.cjs');
const transport = require('../dist/runtime/model-transport.cjs');

test('global supplements are shared while role supplements remain scoped and stale edits are rejected', async () => {
  let data = {};
  const platform = { core: () => ({ data }), writeCore: value => { data = value; } };
  function instance() {
    const local = {};
    return createChatAssist(() => ({ companion: { store: { data: local }, change: update => update(local) } }), platform);
  }
  const first = instance(), second = instance();
  const initial = await second.run({ kind: 'settings' });
  await first.run({ kind: 'save', speeds: {direct:'slow',group:'fast'}, prompts: { global: { title: '简短' }, character: { title: '猫咪' } } });
  assert.deepEqual((await second.run({ kind: 'settings' })).speeds, {direct:'slow',group:'fast'});
  await assert.rejects(second.run({kind:'save', previousSpeeds:initial.speeds}), /其他窗口/);
  assert.equal((await second.run({ kind: 'settings' })).prompts.global.title, '简短');
  assert.equal((await second.run({ kind: 'settings' })).prompts.character.title, '');
  assert.equal((await first.run({ kind: 'settings' })).prompts.character.title, '猫咪');
  await assert.rejects(second.run({ kind: 'save', prompts: initial.prompts, previous: initial.prompts }), /其他窗口/);
});

test('chat assistance respects context resets, first-turn opt-in and concurrent title edits', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-assist-'));
  const database = new ProfileDatabase(path.join(directory, 'test.db'));
  const original = transport.chatRequest;
  try {
    const store = new SessionStore(database, { profileId: 'test-profile', characterId: 'test.role', name: '小雨' });
    const data = {};
    let broadcasts = 0;
    const role = {
      companion: { store: { data }, change: update => update(data) }, sessionStore: store,
      characterPack: { manifest: { name: '小雨' } }, state: { settings: {}, ai: { baseUrl: 'https://example.org', model: 'base' } },
      activeAppearance: () => null, platform: { now: Date.now }, chatRevision: 0, broadcast: () => { broadcasts++; },
      roleDialogue: { run: (callback, signal) => callback(signal) },
    };
    const assist = createChatAssist(() => role);
    assert.equal(assist.beforeSend(), undefined);
    await assist.run({ kind: 'save', settings: { title: { enabled: true, model: 'short' }, suggest: { enabled: true } } });
    assert.equal(assist.beforeSend(), 'default');
    store.append('default', [{ id: 'care', role: 'assistant', kind: 'event', time: 0, text: '下午好' }]);
    assert.equal(assist.beforeSend(), 'default');
    const task = { kind: 'title', sessionId: 'default' };
    const recommend = { kind: 'suggest', sessionId: 'default' };
    await assert.rejects(assist.run(task), /等待一轮对话/);
    let requests = 0;
    transport.chatRequest = async () => {
      requests++;
      if (requests === 1) throw Error('连接失败');
      return { choices: [{ message: { content: '{"suggestions":["下午好"]}' } }] };
    };
    await assert.rejects(assist.run(recommend), /连接失败/);
    const results = await Promise.all([assist.run(recommend), assist.run(recommend)]);
    assert.deepEqual(results[0], { suggestions: ['下午好'] });
    assert.deepEqual(results[1], await assist.run(recommend));
    assert.equal(requests, 2);
    store.append('default', [{ id: 'old', role: 'user', time: 1, text: '旧消息' }]);
    await assert.rejects(assist.run(task), /等待一轮对话/);
    store.resetContext();
    store.append('default', [{ id: 'user', role: 'user', time: 2, text: '今天做什么？' },
      { id: 'role', role: 'assistant', time: 3, text: '看电影吧。' }]);
    assert.equal(assist.beforeSend(), undefined);
    await assist.run(recommend);
    assert.equal(requests, 3);
    transport.chatRequest = async (_url, { body }) => {
      assert.equal(body.model, 'short');
      assert.equal(JSON.parse(body.messages[1].content).messages.length, 2);
      return { choices: [{ message: { content: '{"title":"电影之约"}' } }] };
    };
    assert.deepEqual(await assist.run(task), { title: '电影之约' });
    await assist.run(recommend);
    assert.equal(store.active().title, '电影之约');
    const late = assist.run(task);
    store.update('default', { title: '自己起的标题' });
    await assert.rejects(late, /会话已更新/);
    assert.equal(store.active().title, '自己起的标题');
    assert.equal(role.chatRevision, 1);
    assert.equal(broadcasts, 1);
    store.create({ title: '新对话' });
    assert.equal(assist.beforeSend(), undefined);
    await assert.rejects(assist.run({ kind: 'suggest', sessionId: 'default' }), /会话已切换/);
  } finally {
    transport.chatRequest = original;
    database.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('chat assist inherits platform chatAssistDefaults when role overrides are absent and exposes primaryModel', async () => {
  const data = {
    chatAssistDefaults: {
      title: { enabled: true, model: 'mini-helper' },
      suggest: { enabled: true, model: 'mini-helper' },
      complete: { enabled: false, model: '' },
    },
  };
  const platform = { core: () => ({ data }), writeCore: () => {} };
  const local = {};
  const assist = createChatAssist(
    () => ({
      companion: { store: { data: local }, change: (fn) => fn(local) },
      state: { ai: { model: 'primary-flagship', baseUrl: 'https://api.example.com/v1' } },
    }),
    platform,
  );
  const loaded = await assist.run({ kind: 'settings' });
  assert.equal(loaded.primaryModel, 'primary-flagship');
  assert.equal(loaded.settings.title.enabled, true);
  assert.equal(loaded.settings.title.model, 'mini-helper');
  assert.equal(loaded.settings.suggest.enabled, true);
});
