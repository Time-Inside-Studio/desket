const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { registerDiagnosticsController } = require('../../dist/runtime/platform/diagnostics-controller.cjs');
const Native = require('../../dist/runtime/platform/native-dialog-i18n.cjs');

test('diagnostic commands require the management window and localize native confirmations', async () => {
  const handlers = new Map(), events = [], queries = [], dialogs = [];
  const ipcMain = Object.assign(new EventEmitter(), {
    handle: (name, handler) => handlers.set(name, handler),
    removeHandler: name => handlers.delete(name),
  });
  const app = Object.assign(new EventEmitter(), { getVersion: () => 'test' });
  const diagnostics = {
    setCapture: enabled => ({ enabled }),
    captureStatus: () => ({ active: true, batchId: 'b1', until: 1234, capacity: 8, count: 0, inProgressCount: 0, items: [], evicted: [] }),
    readCapture: requestId => ({ requestId }),
    readCaptureAttempt: ({ batchId, requestId, entryId }) => ({ active: true, until: 1234, batchId, found: false, reason: 'evicted', requestId, entryId }),
    query: async (...args) => { queries.push(args); return { events: [], overview: { ready: true } }; },
    runs: async () => [], health: () => ({}), setLevel: () => ({}), clearHistory: () => ({ deleted: 1 }),
    event: (...args) => events.push(args),
  };
  registerDiagnosticsController({
    app, ipcMain, diagnostics, trusted: event => event.trusted === true, window: () => 'main',
    native: selector => Native.text('zh-TW', selector), writeClipboard() {},
    dialog: { showMessageBox: async (owner, options) => { dialogs.push({ owner, options }); return { response: 1 }; } },
  });
  const invoke = handlers.get('platform:diagnostics'), trusted = { trusted: true, sender: { id: 1 } };
  assert.deepEqual(await invoke({ trusted: false }, 'overview'), { error: 'Diagnostic access denied' });
  for (const [command, input] of [
    ['model-capture', { enabled: true }],
    ['model-bodies', { requestId: 'example' }],
    ['model-capture-status', {}],
  ]) {
    assert.deepEqual(await invoke({ trusted: false }, command, input), { error: 'Diagnostic access denied' });
    assert.deepEqual(await invoke(trusted, command, input), command === 'model-capture-status' ? diagnostics.captureStatus() : input);
  }
  assert.deepEqual(await invoke({ trusted: false }, 'model-bodies', { batchId: 'b1', requestId: 'r1', entryId: 'e1' }), { error: 'Diagnostic access denied' });
  assert.deepEqual(await invoke(trusted, 'model-bodies', { batchId: 'b1', requestId: 'r1', entryId: 'e1' }), {
    active: true, until: 1234, batchId: 'b1', found: false, reason: 'evicted', requestId: 'r1', entryId: 'e1',
  });
  for (const [command, bad] of [
    ['model-capture-status', { extra: 1 }],
    ['model-bodies', { requestId: '' }],
    ['model-bodies', { requestId: 'r1', extra: 1 }],
    ['model-bodies', { batchId: 'b1', requestId: 'r1' }],
    ['model-bodies', { batchId: '', requestId: 'r1', entryId: 'e1' }],
    ['model-bodies', { batchId: 'b1', requestId: 'r1', entryId: 'e1', extra: 1 }],
  ]) {
    assert.deepEqual(await invoke(trusted, command, bad), { error: '診斷操作未完成' });
  }
  assert.equal(queries.length, 0);
  assert.deepEqual(await invoke(trusted, 'overview'), { ready: true });
  assert.deepEqual(await invoke(trusted, 'clear'), { cancelled: true });
  assert.equal(dialogs[0].options.message, '清理已結束的歷史日誌？');
  assert.deepEqual(dialogs[0].options.buttons, ['清理', '取消']);
  assert.deepEqual(await invoke(trusted, 'query', []), { error: '診斷操作未完成' });
  diagnostics.query = async () => { throw Error('internal details'); };
  assert.deepEqual(await invoke(trusted, 'query', {}), { error: '診斷操作未完成' });
  ipcMain.emit('platform:renderer-error', { trusted: false }, { kind: 'resource' });
  ipcMain.emit('platform:renderer-error', trusted, { kind: 'resource', resourceType: 'image' });
  assert.equal(events.filter(([name]) => name === 'renderer.error').length, 1);
  app.emit('will-quit');
  assert.equal(handlers.has('platform:diagnostics'), false);
  assert.equal(ipcMain.listenerCount('platform:renderer-error'), 0);
});
