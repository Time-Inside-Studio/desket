const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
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

function createExportHarness(t) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-export-bodies-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const handlers = new Map(), events = [], saveDialogs = [];
  const ipcMain = Object.assign(new EventEmitter(), {
    handle: (name, handler) => handlers.set(name, handler),
    removeHandler: name => handlers.delete(name),
  });
  const app = Object.assign(new EventEmitter(), { getVersion: () => 'test' });
  t.after(() => app.emit('will-quit'));

  let currentWindow = { id: 100 };
  let isTrusted = true;
  let statusState = {
    active: true,
    batchId: 'b1',
    until: 9999999999999,
    capacity: 8,
    count: 3,
    inProgressCount: 0,
    items: [],
    evicted: [],
  };
  const records = new Map();

  const makeAttempt = (overridesItem) => {
    const id = overridesItem.id;
    const item = {
      id,
      batchId: 'b1',
      requestId: 'req-1',
      attempt: 1,
      startedAt: '2027-01-01T07:45:00.000Z',
      method: 'POST',
      routeCategory: 'chat/completions',
      complete: true,
      captureFailed: false,
      requestHasContent: true,
      requestTruncated: false,
      requestUnsafe: false,
      requestAvailable: true,
      responseHasContent: true,
      responseTruncated: false,
      responseExceeded: false,
      responseInterrupted: false,
      responseUnsafe: false,
      responseAvailable: true,
      operation: 'dialogue',
      characterId: 'char.alice',
      status: 200,
      ...overridesItem,
    };
    const record = {
      ...item,
      route: 'https://secret.provider.example/v1/chat/completions',
      request: overridesItem.request ?? '{"prompt":"hello"}',
      response: overridesItem.response ?? '{"reply":"world"}',
    };
    records.set(id, { item, record });
    return item;
  };

  const e1 = makeAttempt({
    id: 'e-alice-1',
    requestId: 'req-alice-1',
    attempt: 1,
    characterId: 'char.alice',
    request: 'SENTINEL_UNSELECTED_ENTRY_REQ sk-secret-api-key-sentinel',
    response: 'SENTINEL_UNSELECTED_ENTRY_RESP',
  });
  const e2 = makeAttempt({
    id: 'e-alice-2',
    requestId: 'req-alice-1',
    attempt: 2,
    startedAt: '2027-01-01T07:45:05.000Z',
    characterId: 'char.alice',
    request: 'SENTINEL_UNSELECTED_SIDE_REQ',
    response: 'data: {"delta":"CAP04_SSE_OK"}\r\ndata: {"done":true}\n\n',
    responseTruncated: true,
    responseExceeded: false,
    responseInterrupted: true,
  });
  const e3 = makeAttempt({
    id: 'e-bob-1',
    requestId: 'req-bob-1',
    attempt: 1,
    startedAt: '2027-01-01T07:45:10.000Z',
    characterId: 'char.bob',
    operation: undefined,
    status: undefined,
    request: 'SENTINEL_BOB_REQ',
    requestTruncated: true,
    response: 'SENTINEL_BOB_RESP_BOTH',
    responseTruncated: true,
    responseExceeded: true,
    responseInterrupted: true,
  });
  statusState.items = [e1, e2, e3];

  const diagnostics = {
    setCapture: enabled => ({ enabled }),
    captureStatus: () => ({ ...statusState, items: [...statusState.items], evicted: [...statusState.evicted] }),
    readCapture: requestId => ({ requestId }),
    readCaptureAttempt: ({ batchId, requestId, entryId }) => {
      if (!statusState.active) return { active: false, until: 0, batchId: null, found: false, reason: 'inactive' };
      if (batchId !== statusState.batchId) return { active: true, until: statusState.until, batchId: statusState.batchId, found: false, reason: 'batch-mismatch' };
      const hit = records.get(entryId);
      if (!hit || hit.record.requestId !== requestId || !statusState.items.some(it => it.id === entryId)) {
        return { active: true, until: statusState.until, batchId: statusState.batchId, found: false, reason: 'evicted' };
      }
      if (!hit.item.complete) return { active: true, until: statusState.until, batchId: statusState.batchId, found: true, item: { ...hit.item } };
      return { active: true, until: statusState.until, batchId: statusState.batchId, found: true, item: { ...hit.item }, attempt: { ...hit.record } };
    },
    query: async () => ({ events: [], overview: {} }),
    runs: async () => [],
    health: () => ({}),
    setLevel: () => ({}),
    clearHistory: () => ({ deleted: 0 }),
    event: (...args) => events.push(args),
  };

  let nextSaveDialog = async (owner, options) => {
    saveDialogs.push({ owner, options });
    return { canceled: false, filePath: path.join(tempDir, 'out.jsonl') };
  };

  registerDiagnosticsController({
    app,
    ipcMain,
    diagnostics,
    trusted: event => isTrusted && event.trusted === true,
    window: () => currentWindow,
    native: selector => Native.text('zh-TW', selector),
    writeClipboard() {},
    dialog: {
      showMessageBox: async () => ({ response: 1 }),
      showSaveDialog: (owner, options) => nextSaveDialog(owner, options),
    },
  });

  return {
    tempDir,
    events,
    saveDialogs,
    records,
    invoke: handlers.get('platform:diagnostics'),
    trustedEvent: { trusted: true, sender: { id: 1 } },
    setWindow: w => { currentWindow = w; },
    setTrusted: v => { isTrusted = v; },
    getStatus: () => statusState,
    setStatus: s => { statusState = s; },
    setSaveDialog: fn => { nextSaveDialog = fn; },
    makeAttempt,
  };
}

test('export-model-bodies writes selected attempt & side verbatim as UTF-8 JSONL without BOM or leaked fields', async t => {
  const h = createExportHarness(t);
  const outFile = path.join(h.tempDir, 'selective.jsonl');
  h.setSaveDialog(async (owner, options) => {
    h.saveDialogs.push({ owner, options });
    return { canceled: false, filePath: outFile };
  });

  const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-2', requestId: 'req-alice-1', sides: ['response'] }],
  });
  assert.deepEqual(res, { ok: true, count: 1 });
  assert.equal('filePath' in res, false);
  assert.equal(h.saveDialogs.length, 1);
  assert.match(h.saveDialogs[0].options.defaultPath, /^desket-model-bodies-\d{8}T\d{6}Z\.jsonl$/);
  assert.deepEqual(h.saveDialogs[0].options.filters, [{ name: 'JSONL', extensions: ['jsonl'] }]);

  const buf = fs.readFileSync(outFile);
  assert.equal(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf, false);
  const rawText = buf.toString('utf8');
  assert.equal(rawText.endsWith('\n'), true);
  const lines = rawText.split('\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[1], '');

  const row = JSON.parse(lines[0]);
  assert.deepEqual(row, {
    format: 'desket-model-bodies',
    schemaVersion: 1,
    startedAt: '2027-01-01T07:45:05.000Z',
    requestId: 'req-alice-1',
    attempt: 2,
    operation: 'dialogue',
    method: 'POST',
    routeCategory: 'chat/completions',
    httpStatus: 200,
    response: 'data: {"delta":"CAP04_SSE_OK"}\r\ndata: {"done":true}\n\n',
    responseTruncated: true,
    responseIncompleteReason: 'interrupted',
  });
  assert.equal('request' in row, false);
  assert.equal('requestTruncated' in row, false);
  assert.equal('requestIncompleteReason' in row, false);
  assert.equal('route' in row, false);
  assert.equal('characterId' in row, false);

  for (const forbidden of [
    'SENTINEL_UNSELECTED_ENTRY_REQ',
    'SENTINEL_UNSELECTED_ENTRY_RESP',
    'SENTINEL_UNSELECTED_SIDE_REQ',
    'SENTINEL_BOB_REQ',
    'SENTINEL_BOB_RESP_BOTH',
    'sk-secret-api-key-sentinel',
    'https://secret.provider.example',
    outFile,
  ]) {
    assert.equal(rawText.includes(forbidden), false);
    assert.equal(JSON.stringify(h.events).includes(forbidden), false);
  }
  assert.equal(JSON.stringify(h.events).includes('CAP04_SSE_OK'), false);
  assert.equal(h.events.some(([name, payload]) => name === 'diagnostics.exported' && payload?.details?.count === 1), true);

  // Also verify request-only size-limit & optional fields omitted & both-reason response
  const outFile2 = path.join(h.tempDir, 'selective-2.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: outFile2 }));
  const res2 = await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-bob-1', requestId: 'req-bob-1', sides: ['request', 'response'] }],
  });
  assert.deepEqual(res2, { ok: true, count: 1 });
  const row2 = JSON.parse(fs.readFileSync(outFile2, 'utf8').trimEnd());
  assert.deepEqual(row2, {
    format: 'desket-model-bodies',
    schemaVersion: 1,
    startedAt: '2027-01-01T07:45:10.000Z',
    requestId: 'req-bob-1',
    attempt: 1,
    method: 'POST',
    routeCategory: 'chat/completions',
    request: 'SENTINEL_BOB_REQ',
    requestTruncated: true,
    requestIncompleteReason: 'size-limit',
    response: 'SENTINEL_BOB_RESP_BOTH',
    responseTruncated: true,
    responseIncompleteReason: 'size-limit-and-interrupted',
  });
  assert.equal('operation' in row2, false);
  assert.equal('httpStatus' in row2, false);
});

test('export-model-bodies rejects malformed, forged, extra, and untrusted inputs before opening dialog', async t => {
  const h = createExportHarness(t);
  assert.deepEqual(await h.invoke({ trusted: false, sender: { id: 1 } }, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  }), { error: 'Diagnostic access denied' });

  const nineItems = Array.from({ length: 9 }, (_, i) => ({
    entryId: `e-${i}`,
    requestId: `r-${i}`,
    sides: ['request'],
  }));
  const badInputs = [
    { batchId: '', items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }] },
    { batchId: 'b1', items: [] },
    { batchId: 'b1', items: nineItems },
    { batchId: 'b1', items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }], filePath: '/tmp/forged.jsonl' },
    { batchId: 'b1', items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }], bodies: ['forged'] },
    { batchId: 'b1', items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'], extra: 1 }] },
    { batchId: 'b1', items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: [] }] },
    { batchId: 'b1', items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['headers'] }] },
    { batchId: 'b1', items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request', 'request'] }] },
    { batchId: 'b1', items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }, { entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['response'] }] },
    { batchId: 'b1', items: [{ entryId: '', requestId: 'req-alice-1', sides: ['request'] }] },
    { batchId: 'b1', items: [{ entryId: 'e-alice-1', requestId: '', sides: ['request'] }] },
  ];
  for (const bad of badInputs) {
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', bad), { error: '診斷操作未完成' });
  }
  assert.equal(h.saveDialogs.length, 0);
});

test('export-model-bodies handles cancel, window replacement, concurrency, and invalidation without silent shrinking', async t => {
  const h = createExportHarness(t);
  const outFile = path.join(h.tempDir, 'cancel.jsonl');

  // Before dialog: batch mismatch or unavailable side aborts without opening dialog
  const beforeCount = h.saveDialogs.length;
  assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'wrong-batch',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  }), { error: '診斷操作未完成', code: 'selection-invalidated' });
  h.records.get('e-alice-1').record.requestAvailable = false;
  assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  }), { error: '診斷操作未完成', code: 'selection-invalidated' });
  h.records.get('e-alice-1').record.requestAvailable = true;
  assert.equal(h.saveDialogs.length, beforeCount);

  // Cancel
  h.setSaveDialog(async () => ({ canceled: true }));
  assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  }), { cancelled: true });
  assert.equal(fs.existsSync(outFile), false);

  // Window replaced during dialog
  h.setSaveDialog(async () => {
    h.setWindow({ id: 200 });
    return { canceled: false, filePath: outFile };
  });
  assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  }), { error: '診斷操作未完成', code: 'window-untrusted' });
  assert.equal(fs.existsSync(outFile), false);

  // Sender replaced during dialog
  h.setWindow({ id: 100 });
  const mutableEvent = { trusted: true, sender: { id: 1 } };
  h.setSaveDialog(async () => {
    mutableEvent.sender = { id: 2 };
    return { canceled: false, filePath: outFile };
  });
  assert.deepEqual(await h.invoke(mutableEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  }), { error: '診斷操作未完成', code: 'window-untrusted' });
  assert.equal(fs.existsSync(outFile), false);

  // Concurrent export rejected with export-in-progress
  let releaseDialog;
  const dialogWait = new Promise(resolve => { releaseDialog = resolve; });
  h.setSaveDialog(async () => {
    await dialogWait;
    return { canceled: true };
  });
  const firstExport = h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  });
  const secondExport = await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-2', requestId: 'req-alice-1', sides: ['response'] }],
  });
  assert.deepEqual(secondExport, { error: '診斷操作未完成', code: 'export-in-progress' });
  releaseDialog();
  assert.deepEqual(await firstExport, { cancelled: true });

  // Partial invalidation during save dialog (2 items selected, 1 evicted) -> block whole export
  h.setSaveDialog(async () => {
    const st = h.getStatus();
    h.setStatus({ ...st, items: st.items.filter(it => it.id !== 'e-alice-2'), count: 2 });
    return { canceled: false, filePath: outFile };
  });
  assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [
      { entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] },
      { entryId: 'e-alice-2', requestId: 'req-alice-1', sides: ['response'] },
    ],
  }), { error: '診斷操作未完成', code: 'selection-invalidated' });
  assert.equal(fs.existsSync(outFile), false);
});

test('export-model-bodies preserves EEXIST files and cleans up newly created files on open/write/cleanup failure', async t => {
  const h = createExportHarness(t);

  // Pre-existing file untouched
  const existingFile = path.join(h.tempDir, 'existing.jsonl');
  fs.writeFileSync(existingFile, 'PRE_EXISTING_DATA', 'utf8');
  h.setSaveDialog(async () => ({ canceled: false, filePath: existingFile }));
  assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  }), { error: '診斷操作未完成', code: 'file-exists' });
  assert.equal(fs.readFileSync(existingFile, 'utf8'), 'PRE_EXISTING_DATA');

  // Invalidation while open() awaits -> unlinks newly created empty file without writing
  const openRaceFile = path.join(h.tempDir, 'open-race.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: openRaceFile }));
  const origOpen = fs.promises.open;
  const origUnlink = fs.promises.unlink;
  try {
    fs.promises.open = async (...args) => {
      const handle = await origOpen(...args);
      h.setStatus({ ...h.getStatus(), active: false, batchId: null, items: [] });
      return handle;
    };
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    }), { error: '診斷操作未完成', code: 'selection-invalidated' });
    assert.equal(fs.existsSync(openRaceFile), false);
  } finally {
    fs.promises.open = origOpen;
  }

  // Restore active status for write-failed and cleanup-failed tests
  const e1 = h.records.get('e-alice-1').item;
  h.setStatus({ active: true, batchId: 'b1', until: 9999999999999, capacity: 8, count: 1, inProgressCount: 0, items: [e1], evicted: [] });

  // Write failure cleans up partial file and never leaks raw fs error or path
  const writeFailFile = path.join(h.tempDir, 'write-fail.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: writeFailFile }));
  try {
    fs.promises.open = async (...args) => {
      const realHandle = await origOpen(...args);
      return {
        writeFile: async () => { throw Object.assign(Error('EACCES: secret/disk/path/write-fail.jsonl'), { code: 'EACCES' }); },
        sync: async () => {},
        close: () => realHandle.close(),
      };
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { error: '診斷操作未完成', code: 'write-failed' });
    assert.equal(fs.existsSync(writeFailFile), false);
    assert.equal(JSON.stringify(h.events).includes('secret/disk/path'), false);
    assert.equal(JSON.stringify(h.events).includes(writeFailFile), false);
  } finally {
    fs.promises.open = origOpen;
  }

  // Cleanup failure returns cleanup-failed
  const cleanupFailFile = path.join(h.tempDir, 'cleanup-fail.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: cleanupFailFile }));
  try {
    fs.promises.open = async (...args) => {
      const realHandle = await origOpen(...args);
      return {
        writeFile: async () => { throw Object.assign(Error('EIO: disk failure'), { code: 'EIO' }); },
        sync: async () => {},
        close: () => realHandle.close(),
      };
    };
    fs.promises.unlink = async () => { throw Object.assign(Error('EPERM: cannot unlink C:/secret/cleanup-fail.jsonl'), { code: 'EPERM' }); };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { error: '診斷操作未完成', code: 'cleanup-failed' });
    assert.equal(JSON.stringify(h.events).includes('C:/secret/cleanup-fail.jsonl'), false);
  } finally {
    fs.promises.open = origOpen;
    fs.promises.unlink = origUnlink;
  }

  // Non-EEXIST open failure returns write-failed without attempting unlink
  let unlinkCalled = false;
  h.setSaveDialog(async () => ({ canceled: false, filePath: path.join(h.tempDir, 'open-eacces.jsonl') }));
  try {
    fs.promises.open = async () => { throw Object.assign(Error('EACCES: secret/dir/open-eacces.jsonl'), { code: 'EACCES' }); };
    fs.promises.unlink = async () => { unlinkCalled = true; };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { error: '診斷操作未完成', code: 'write-failed' });
    assert.equal(unlinkCalled, false);
    assert.equal(JSON.stringify(h.events).includes('secret/dir/open-eacces.jsonl'), false);
  } finally {
    fs.promises.open = origOpen;
    fs.promises.unlink = origUnlink;
  }
});
