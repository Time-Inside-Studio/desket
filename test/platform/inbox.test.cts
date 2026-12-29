const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInbox } = require('../../dist/runtime/platform/inbox.cjs');
const { createChat } = require('../../dist/runtime/role-chat.cjs');
const { ProfileDatabase } = require('../../dist/runtime/platform/profile-database.cjs');
const { SessionStore } = require('../../dist/runtime/session-store.cjs');
const { createActivityGate } = require('../../dist/host/activity-gate.cjs');

test('inbox purge checks the displayed session, preserves other sessions and leaves an empty replacement', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-inbox-'));
  const file = path.join(dir, 'test.db');
  const profile = { characterId: 'example.chat', name: '测试角色', profileId: 'p1' };
  let database = new ProfileDatabase(file);
  try {
    const store = new SessionStore(database, profile);
    const first = store.active().id;
    store.append(first, [{ id: 'first', text: '保留', time: 10, role: 'user' }]);
    const second = store.create().id;
    store.append(second, [{ id: 'second', text: '待清除', time: 20, role: 'user' }]);
    const cleared = [];
    const live = {
      state: { ai: {} }, chatSession: null, chatRevision: 0, chatEpoch: 0,
      companion: {
        store: { data: {} }, summary: () => ({}), noteSessionUsed() {}, activeSessionId: () => null,
        proactiveService: () => null, clearSessionMemories: (...args) => cleared.push(args),
      },
    };
    const { inbox } = createChat({ live, lifecycle: { platform: { openSessions: () => store } }, roleDialogue: {}, broadcast() {} });
    const registration = { ...profile, inbox, run: fn => fn(), checkChatWrite() {} };
    let command, running = true, stops = 0;
    const webContents = { mainFrame: {}, send() {}, setWindowOpenHandler() {}, on() {} };
    const group = { id: 'group-1', lines: [{ time: 50, text: '测试' }], participants: [] };
    const chat = {
      directory: { rows: () => [profile] }, store: { data: { sessions: [group] } }, service: {},
      command(name, input) { assert.equal(name, 'delete'); assert.equal(input.id, group.id); this.store.data.sessions = []; },
    };
    const host = createInbox({
      app: { once() {} }, root: dir, appearance: () => 'light', colors: { light: {} }, caption: () => ({}),
      activity: createActivityGate(), rendererPage() {}, chat: () => chat, controller: { view: () => ({ canManage: true }) },
      ipcMain: { handle(_, fn) { command = (name, input) => fn({ sender: webContents, senderFrame: webContents.mainFrame }, name, input); } },
      BrowserWindow: class {
        webContents = webContents;
        isDestroyed() { return false; }
        once() {}
        async loadFile() {}
        isMinimized() { return false; }
        show() {}
        focus() {}
      },
      settings: { database, getLive: () => running ? registration : null },
      launch() {
        running = true;
        return { ready: Promise.resolve({ phase: 'ready' }), stop() { running = false; stops++; return { closed: true }; } };
      },
    });
    await host.show();
    const stale = (await command('list')).roles[0];
    assert.equal(stale.sessionId, second);
    store.append(second, [{ id: 'new', role: 'assistant', text: '新消息', time: 30 }]);
    await assert.rejects(command('purge', stale), /聊天已更新/);
    assert.equal(store.list().sessions.length, 2);
    await command('purge', (await command('list')).roles[0]);
    assert.equal(store.active().id, first);
    assert.deepEqual(cleared, [[second, ['second', 'new'], false]]);
    assert.equal(store.readMessages()[0].text, '保留');
    const last = (await command('list')).roles[0];
    await assert.rejects(command('purge', { ...last, profileId: 'different' }), /角色列表已更新/);
    const clear = live.companion.clearSessionMemories;
    live.companion.clearSessionMemories = () => { throw Error('save failed'); };
    await assert.rejects(command('purge', last), /save failed/);
    assert.equal(store.list().sessions.length, 1);
    assert.equal(store.active().id, first);
    live.companion.clearSessionMemories = clear;
    running = false;
    await command('purge', (await command('list')).roles[0]);
    assert.equal(stops, 1);
    await assert.rejects(command('purge', { groupId: group.id, time: 40 }), /聊天已更新/);
    await command('purge', { groupId: group.id, time: 50 });
    assert.equal((await command('list')).groups.length, 0);
    database.close();
    database = new ProfileDatabase(file);
    const reopened = new SessionStore(database, profile);
    assert.equal(reopened.list().sessions.length, 1);
    assert.notEqual(reopened.active().id, first);
    assert.equal(database.db.query('SELECT COUNT(*) AS count FROM messages').get().count, 0);
  } finally {
    database.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Bot setup, chat and desktop handoff share one text runtime per character until shutdown', async () => {
  const liveRoles = new Map(), bound = new Set(['alpha']), starts = [], stops = [];
  const roles = ['alpha','beta'].map(characterId => ({ characterId, version:'1' }));
  const webContents = { mainFrame:{}, send() {}, on() {}, setWindowOpenHandler() {} };
  let command, closed;
  const host = createInbox({
    app: { once() {} }, root: '.', appearance: () => 'light', colors: { light:{} }, caption: () => ({}),
    activity: createActivityGate(), rendererPage() {}, controller: { view: () => ({ canManage:true, instances:[] }) },
    chat: () => ({ directory:{ rows:()=>roles }, service:{}, stopInbox() {} }),
    ipcMain: { handle(_, fn) { command = (name, input) => fn({ sender:webContents, senderFrame:webContents.mainFrame },name,input); } },
    BrowserWindow: class {
      webContents = webContents;
      isDestroyed() { return false; }
      once(_, fn) { closed = fn; }
      async loadFile() {}
      isMinimized() { return false; }
      show() {}
      focus() {}
    },
    settings: {
      liveRoles, boundBotRoles: () => bound,
      getLive: id => [...liveRoles.values()].find(row => row.characterId === id),
    },
    launch({ characterId, instanceId }) {
      starts.push(characterId);
      liveRoles.set(instanceId, {
        characterId, botEnabled: () => bound.has(characterId), run: fn => fn(),
        inbox: { subscribe: () => () => {} },
        qq(name) { if (name === 'qq:bind') bound.add(characterId); return name; },
      });
      return { ready:Promise.resolve({ phase:'ready' }), stop() {
        liveRoles.delete(instanceId);
        stops.push(characterId);
        return { closed:true };
      } };
    },
  });
  await host.restoreBots();
  assert.deepEqual(starts, ['alpha']);
  assert.equal(await host.botCommand(roles[1],'qq-test'), 'qq:test');
  await host.botCommand(roles[1],'qq-bind');
  await host.show();
  await command('select',roles[0]);
  await command('select',roles[1]);
  closed();
  await host.restoreBots();
  assert.deepEqual(starts,['alpha','beta']);
  assert.deepEqual(stops,[]);
  await host.stopTextRole('alpha');
  assert.deepEqual(stops,['alpha']);
  await host.restoreBots();
  assert.equal(starts.length,3);
  bound.delete('beta');
  await host.restoreBots();
  assert.deepEqual(stops,['alpha','beta']);
  await host.close();
  await host.restoreBots();
  assert.equal(liveRoles.size,0);
  host.resume();
  await host.restoreBots();
  assert.equal(liveRoles.size,1);
  await host.close();
  assert.equal(liveRoles.size,0);
});
