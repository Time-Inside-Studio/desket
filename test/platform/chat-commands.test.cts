const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerChatCommands } = require('../../dist/runtime/platform/chat-commands.cjs');

test('chat commands validate before cancellation and synchronize rows, history and revision', () => {
  const handlers = new Map(), sender = {}, calls = [];
  let revision = 2, rows = ['original'], history = ['prior'];
  const store = {
    list: () => ({ activeSessionId: 'next' }),
    create: input => { calls.push(['create', input]); return { id: 'next' }; },
    switchTo: id => { calls.push(['switch', id]); return { id }; },
    update: (id, patch) => { calls.push(['update', id, patch]); return { id, ...patch }; },
    remove: id => { calls.push(['remove', id]); return { activeSessionId: 'default' }; },
    active: () => ({ id: 'default' }), readMessages: id => ['message:' + id],
    historyForContext: (id, turns) => ['history:' + id, turns],
  };
  registerChatCommands({
    handle: (name, handler) => handlers.set(name, handler), store: () => store, readRows: () => rows,
    revision: () => revision, windowSender: () => sender,
    cancelPending: () => calls.push(['cancel']), setRows: value => { rows = value; },
    setHistory: value => { history = value; }, advanceRevision: () => ++revision,
    broadcast: () => calls.push(['broadcast']),
  });
  assert.throws(() => handlers.get('long-chat:session')({ sender: {} }), /无效窗口/);
  assert.deepEqual(handlers.get('long-chat:session')({ sender }), {
    rows: ['original'], revision: 2, sessions: { activeSessionId: 'next' },
  });
  assert.throws(() => handlers.get('session:create')({}, { memoryPolicy: 'invalid' }), /chat-invalid-request/);
  assert.throws(() => handlers.get('session:switch')({}, '../other'), /chat-invalid-request/);
  assert.deepEqual(calls, []);
  const created = handlers.get('session:create')({}, { title: 'New' });
  assert.deepEqual(created.active, { id: 'next' });
  assert.deepEqual(rows, []); assert.deepEqual(history, []); assert.equal(revision, 3);
  const switched = handlers.get('session:switch')({}, 'next');
  assert.deepEqual(switched.rows, ['message:next']); assert.equal(switched.revision, 4);
  assert.deepEqual(history, ['history:next', 12]);
  handlers.get('session:update')({}, { id: 'next', patch: { pinned: true } });
  assert.deepEqual(calls.find(call => call[0] === 'update'), ['update', 'next', { pinned: true }]);
  const removed = handlers.get('session:delete')({}, 'next');
  assert.deepEqual(removed.rows, ['message:default']); assert.equal(removed.revision, 5);
});

test('the sidebar pins a proactive target independently of the open chat and restores automatic selection', () => {
  const handlers = new Map();
  const sessions = [{ id: 'first' }, { id: 'second' }];
  const store = {
    list: () => ({ activeSessionId: 'first', sessions }),
    active: () => sessions[0],
    historyForContext: () => [],
  };
  let target = 'first', mode = 'last-used';
  registerChatCommands({
    handle: (name, handler) => handlers.set(name, handler), store: () => store, broadcast() {},
    activeSession: () => target, activeSessionMode: () => mode,
    setActiveSession(id, next) { target = id; mode = next; },
  });
  const setTarget = input => handlers.get('session:active')({}, input);
  assert.equal(setTarget({ mode: 'manual', id: 'second' }), 'second');
  const list = handlers.get('session:list')();
  assert.equal(list.activeSessionId, 'first');
  assert.equal(list.activeMessageSessionId, 'second');
  assert.equal(list.activeMessageSessionMode, 'manual');
  assert.throws(() => setTarget({ mode: 'manual', id: 'deleted' }), /chat-invalid-request/);
  assert.throws(() => setTarget({ mode: 'unknown', id: 'second' }), /chat-invalid-request/);
  assert.equal(setTarget({ mode: 'last-used' }), 'first');
  assert.equal(mode, 'last-used');
});

test('the sidebar selects a Bot session independently of the open chat and exposes its state', () => {
  const handlers = new Map();
  const sessions = [{ id: 'first' }, { id: 'second' }];
  const store = {
    list: () => ({ activeSessionId: 'first', sessions }),
    active: () => sessions[0],
    historyForContext: () => [],
  };
  let target = 'first', mode = 'last-used';
  registerChatCommands({
    handle: (name, handler) => handlers.set(name, handler), store: () => store, broadcast() {},
    botSession: () => ({ id: target, mode }),
    setBotSession(id, next) { target = id; mode = next; },
  });
  const setTarget = input => handlers.get('session:bot')({}, input);
  assert.equal(setTarget({ mode: 'manual', id: 'second' }), 'second');
  const list = handlers.get('session:list')();
  assert.equal(list.activeSessionId, 'first');
  assert.equal(list.botSessionId, 'second');
  assert.equal(list.botSessionMode, 'manual');
  assert.equal(list.botAvailable, true);
  assert.throws(() => setTarget({ mode: 'manual', id: 'deleted' }), /chat-invalid-request/);
  assert.equal(setTarget({ mode: 'last-used' }), 'first');
  assert.equal(mode, 'last-used');
});

test('session sidebar counts only eligible messages from the active timeline without returning their contents', () => {
  const handlers = new Map();
  const sessions = [{id:'other'}, {id:'current',storyKey:'example'}];
  const store = {
    list: () => ({ activeSessionId:'current', sessions }),
    historyForContext(id, limit, key) {
      assert.deepEqual([id,limit,key],['current',12,'example']);
      return [{content:'private example'}];
    },
  };
  registerChatCommands({ handle:(name,handler)=>handlers.set(name,handler), store:()=>store });
  assert.deepEqual(handlers.get('session:list')(), {activeSessionId:'current',sessions,contextMessages:1});
});

test('the pinned Bot conversation survives a channel refresh and reload, and follows the open chat after deletion', t => {
  const fs = require('node:fs'), path = require('node:path');
  const { Companion } = require('../fixtures/companion.cts');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bot-session-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  const sessions = new Map([['open','First'],['pinned','Second']]);
  const create = () => new Companion({ root, memorySession:()=>({id:'open'}), memorySources:()=>sessions });
  const initial = create();
  initial.setBotSession('pinned','manual');
  initial.change(data => { data.qq = require('../../dist/runtime/companion-store.cjs').defaults().qq; });
  initial.stop();
  const next = create();
  assert.deepEqual(next.botSession(), { id:'pinned',mode:'manual' });
  sessions.delete('pinned');
  assert.deepEqual(next.botSession(), { id:'open',mode:'last-used' });
  next.stop();
});
