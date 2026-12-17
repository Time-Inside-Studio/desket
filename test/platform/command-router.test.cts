const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createPlatformCommandRouter } = require('../../dist/runtime/platform/command-router.cjs');
const { createActivityGate } = require('../../dist/host/activity-gate.cjs');
const Native = require('../../dist/runtime/platform/native-dialog-i18n.cjs');

function fixture({ startupCore = Promise.resolve(), startupServices = Promise.resolve(), diagnostics }: {
  startupCore?: Promise<unknown>; startupServices?: Promise<unknown>; diagnostics?: unknown;
} = {}) {
  const app = new EventEmitter(), handlers = new Map(), activity = createActivityGate();
  const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler), removeHandler: channel => handlers.delete(channel) };
  let stopped = 0;
  const router = createPlatformCommandRouter({ app, ipcMain, startupCore, startupServices, activity, diagnostics,
    trusted: event => event.source === 'main', fromEditor: event => event.source === 'editor',
    translate: selector => Native.text('en', selector), stopChatText: () => stopped++ });
  return { app, handlers, activity, router, main: { source: 'main' }, editor: { source: 'editor' }, get stopped() { return stopped; } };
}

test('management and editor commands require their own source and a valid envelope', async () => {
  const f = fixture(), handled = [];
  f.router.bind('platform:packages', async (_event, command, input) => { handled.push([command, input]); return { ok: true }; });
  const invoke = f.handlers.get('platform:packages');
  assert.ok((await invoke(f.editor, 'view')).error);
  assert.ok((await invoke(f.main, 'character-editor:view')).error);
  assert.ok((await invoke({ source: 'other' }, null)).error);
  for (const [command, input] of [[null, {}], ['view', null], ['view', []], ['view\n', {}], ['a'.repeat(129), {}]]) {
    assert.deepEqual(await invoke(f.main, command, input), { code: 'platform-invalid-request', error: 'Invalid platform request.' });
  }
  assert.deepEqual(await invoke(f.main, 'view'), { ok: true });
  assert.deepEqual(await invoke(f.editor, 'character-editor:view'), { ok: true });
  assert.deepEqual(handled, [['view', {}], ['character-editor:view', {}]]);
  f.app.emit('will-quit');
  assert.equal(f.handlers.size, 0);
});

test('home reads proceed before service restoration and rejected envelopes never wait', async () => {
  let release;
  const services = new Promise(resolve => { release = resolve; });
  const f = fixture({ startupServices: services }), calls = [];
  f.router.bind('platform:library', async (_event, command) => { calls.push(command); return { ok: true }; });
  f.router.bind('platform:packages', async (_event, command) => { calls.push(command); return { ok: true }; });
  assert.deepEqual(await f.handlers.get('platform:library')(f.main, 'view'), { ok: true });
  assert.equal((await f.handlers.get('platform:packages')(f.main, 'view', [])).code, 'platform-invalid-request');
  let finished = false;
  const pending = f.handlers.get('platform:packages')(f.main, 'view').then(result => { finished = true; return result; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(finished, false);
  release();
  assert.deepEqual(await pending, { ok: true });
  assert.deepEqual(calls, ['view', 'view']);
  f.app.emit('will-quit');
});

test('commands waiting for startup cannot enter services after shutdown', async () => {
  let release;
  const services = new Promise(resolve => { release = resolve; });
  const f = fixture({ startupServices: services });
  let calls = 0;
  f.router.bind('platform:packages', async () => { calls++; return { ok: true }; });
  const invoke = f.handlers.get('platform:packages');
  const pending = invoke(f.main, 'install');
  f.app.emit('will-quit');
  release();
  assert.deepEqual(await pending, { code: 'platform-stopping', error: 'The platform is stopping' });
  assert.deepEqual(await invoke(f.main, 'install'), { code: 'platform-stopping', error: 'The platform is stopping' });
  assert.equal(calls, 0);
  assert.equal(f.activity.view().pending, 0);
  assert.equal(f.handlers.size, 0);
});

test('activity tickets close on failure and quit forms retain their existing access', async () => {
  const f = fixture();
  f.router.bind('platform:settings', async (_event, command) => {
    if (command === 'connection-save') throw Object.assign(Error('平台正在停止'), { code: 'STOPPING', details: { marker: 1 } });
    return { ok: true };
  });
  const invoke = f.handlers.get('platform:settings');
  const failed = await invoke(f.main, 'connection-save');
  assert.equal(failed.error, 'The platform is stopping');
  assert.equal(failed.code, 'STOPPING');
  assert.deepEqual(failed.details, { marker: 1 });
  assert.equal(f.activity.view().pending, 0);
  f.activity.forms();
  assert.equal((await invoke(f.main, 'connection-save')).code, 'STOPPING');
  assert.ok((await invoke(f.main, 'plugin-toggle')).error);
  assert.deepEqual(await invoke(f.main, 'ui'), { ok: true });
  f.app.emit('will-quit');
});

test('package preview trace is reused once by install and hidden chat stops immediately', async () => {
  const operations = [];
  const previewToken = ['preview', 'identifier'].join('-');
  let activeTrace = '', sequence = 0;
  const diagnostics = {
    event() {}, context: () => ({ traceId: activeTrace }),
    operation: async (module, command, task, scope) => {
      activeTrace = scope.traceId || `trace-${++sequence}`;
      operations.push({ module, command, scope, traceId: activeTrace });
      return task();
    },
  };
  const f = fixture({ diagnostics });
  f.router.bind('platform:packages', async (_event, command) => command === 'preview' ? { token: previewToken } : { ok: true });
  f.router.bind('platform:chat', async () => { throw Error('unexpected chat handler'); });
  const packages = f.handlers.get('platform:packages');
  assert.deepEqual(await packages(f.main, 'preview'), { token: previewToken });
  assert.deepEqual(await packages(f.main, 'install', { token: previewToken }), { ok: true });
  assert.deepEqual(await packages(f.main, 'install', { token: previewToken }), { ok: true });
  assert.equal(operations[1].scope.traceId, operations[0].traceId);
  assert.equal(operations[2].scope.traceId, undefined);
  assert.deepEqual(await f.handlers.get('platform:chat')(f.main, 'visibility', { visible: false }), { ok: true });
  assert.equal(f.stopped, 1);
  assert.equal(f.activity.view().pending, 0);
  f.app.emit('will-quit');
});
