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
