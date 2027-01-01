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
    request: 'SENTINEL_UNSELECTED_ENTRY_REQ UNSELECTED_SECRET_SENTINEL_CAP04',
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

  let onEvent = (...args) => events.push(args);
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
    query: async () => ({ events: [], gaps: [], health: {}, overview: {} }),
    runs: async () => [],
    health: () => ({}),
    setLevel: () => ({}),
    clearHistory: () => ({ deleted: 0 }),
    event: (...args) => onEvent(...args),
  };

  let currentLocale = 'zh-TW';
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
    native: selector => Native.text(currentLocale, selector),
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
    setLocale: l => { currentLocale = l; },
    getStatus: () => statusState,
    setStatus: s => { statusState = s; },
    setSaveDialog: fn => { nextSaveDialog = fn; },
    setOnEvent: fn => { onEvent = fn; },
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
    'UNSELECTED_SECRET_SENTINEL_CAP04',
    'https://secret.provider.example',
    outFile,
  ]) {
    assert.equal(rawText.includes(forbidden), false);
    assert.equal(JSON.stringify(h.events).includes(forbidden), false);
  }
  assert.equal(JSON.stringify(h.events).includes('CAP04_SSE_OK'), false);
  assert.equal(h.events.some(([name, payload]) => name === 'diagnostics.exported' && payload?.details?.count === 1), true);
  assert.equal(fs.readdirSync(h.tempDir).some(name => name.startsWith('.desket-export-')), false);

  // Also verify request-only size-limit & optional fields omitted & both-reason response
  const outFile2 = path.join(h.tempDir, 'selective-2.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: outFile2 }));
  const res2 = await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-bob-1', requestId: 'req-bob-1', sides: ['request', 'response'] }],
  });
  assert.deepEqual(res2, { ok: true, count: 1 });
  assert.equal(fs.readdirSync(h.tempDir).some(name => name.startsWith('.desket-export-')), false);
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
        stat: options => realHandle.stat(options),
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
        stat: options => realHandle.stat(options),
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

test('export-model-bodies does not unlink replaced destination on write failure or post-commit event failure', async t => {
  const h = createExportHarness(t);
  const origOpen = fs.promises.open;

  // 1. Replace destination with a sentinel file after open('wx'), then throw on writeFile
  const replacedDest = path.join(h.tempDir, 'replaced-dest.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: replacedDest }));
  try {
    fs.promises.open = async (...args) => {
      const realHandle = await origOpen(...args);
      return {
        writeFile: async () => {
          fs.writeFileSync(replacedDest, 'SENTINEL_REPLACEMENT_CONTENT', 'utf8');
          throw Object.assign(Error('EIO: simulated write error'), { code: 'EIO' });
        },
        sync: async () => {},
        stat: options => realHandle.stat(options),
        close: () => realHandle.close(),
      };
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.equal(Boolean(res && res.error), true);
    assert.equal(fs.existsSync(replacedDest), true);
    assert.equal(fs.readFileSync(replacedDest, 'utf8'), 'SENTINEL_REPLACEMENT_CONTENT');
  } finally {
    fs.promises.open = origOpen;
  }

  // 2. diagnostics.event('diagnostics.exported', ...) throws after publish -> delivered file intact and ok: true
  const deliveredDest = path.join(h.tempDir, 'delivered-despite-event-error.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: deliveredDest }));
  h.setOnEvent((name, details) => {
    if (name === 'diagnostics.exported') {
      throw Error('logger failed after publish');
    }
    h.events.push([name, details]);
  });
  const res2 = await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  });
  assert.deepEqual(res2, { ok: true, count: 1 });
  assert.equal(fs.existsSync(deliveredDest), true);
  assert.equal(fs.readFileSync(deliveredDest, 'utf8').includes('req-alice-1'), true);
  assert.equal(fs.readdirSync(h.tempDir).some(name => name.startsWith('.desket-export-')), false);
});

test('export-model-bodies staging publish handles replacement at link, staging identity mismatch, fault injection, and hardlink fallback', async t => {
  const h = createExportHarness(t);
  const origOpen = fs.promises.open;
  const origLink = fs.promises.link;
  const origUnlink = fs.promises.unlink;
  const origLstat = fs.promises.lstat;
  const origMkdtemp = fs.promises.mkdtemp;

  const hasLeftoverStaging = () => fs.readdirSync(h.tempDir).some(name => name.startsWith('.desket-export-'));

  // 1. Pre-existing destination leaves zero staging leftovers
  const preExisting = path.join(h.tempDir, 'already-here.jsonl');
  fs.writeFileSync(preExisting, 'PRE_EXISTING', 'utf8');
  h.setSaveDialog(async () => ({ canceled: false, filePath: preExisting }));
  assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
    batchId: 'b1',
    items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
  }), { error: '診斷操作未完成', code: 'file-exists' });
  assert.equal(fs.readFileSync(preExisting, 'utf8'), 'PRE_EXISTING');
  assert.equal(hasLeftoverStaging(), false);

  // 2. Destination created before publish (link hits EEXIST) -> replacement untouched, staging cleaned up
  const raceDest = path.join(h.tempDir, 'race-before-link.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: raceDest }));
  try {
    fs.promises.link = async (src, dst) => {
      fs.writeFileSync(raceDest, 'RACE_DEST_SENTINEL', 'utf8');
      return origLink(src, dst);
    };
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    }), { error: '診斷操作未完成', code: 'file-exists' });
    assert.equal(fs.readFileSync(raceDest, 'utf8'), 'RACE_DEST_SENTINEL');
    assert.equal(hasLeftoverStaging(), false);
  } finally {
    fs.promises.link = origLink;
  }

  // 3. Window replacement & selection invalidation right before publish (link) -> cleans staging, never creates destination
  const beforePublishWindow = path.join(h.tempDir, 'window-before-publish.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: beforePublishWindow }));
  try {
    fs.promises.open = async (...args) => {
      const realHandle = await origOpen(...args);
      return {
        writeFile: (...wArgs) => realHandle.writeFile(...wArgs),
        sync: () => realHandle.sync(),
        stat: options => realHandle.stat(options),
        close: async () => {
          await realHandle.close();
          h.setWindow({ id: 999 });
        },
      };
    };
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    }), { error: '診斷操作未完成', code: 'window-untrusted' });
    assert.equal(fs.existsSync(beforePublishWindow), false);
    assert.equal(hasLeftoverStaging(), false);
  } finally {
    fs.promises.open = origOpen;
    h.setWindow({ id: 100 });
  }

  const beforePublishEvicted = path.join(h.tempDir, 'evicted-before-publish.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: beforePublishEvicted }));
  try {
    fs.promises.open = async (...args) => {
      const realHandle = await origOpen(...args);
      return {
        writeFile: (...wArgs) => realHandle.writeFile(...wArgs),
        sync: () => realHandle.sync(),
        stat: options => realHandle.stat(options),
        close: async () => {
          await realHandle.close();
          h.setStatus({ ...h.getStatus(), active: false, batchId: null, items: [] });
        },
      };
    };
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    }), { error: '診斷操作未完成', code: 'selection-invalidated' });
    assert.equal(fs.existsSync(beforePublishEvicted), false);
    assert.equal(hasLeftoverStaging(), false);
  } finally {
    fs.promises.open = origOpen;
    const e1 = h.records.get('e-alice-1').item;
    h.setStatus({ active: true, batchId: 'b1', until: 9999999999999, capacity: 8, count: 1, inProgressCount: 0, items: [e1], evicted: [] });
  }

  // 4. Replaced stagingFile before cleanup (ino mismatch & symlink) -> cleanup stops and never deletes replacement
  const mismatchDest = path.join(h.tempDir, 'mismatch-staging.jsonl');
  let capturedStagingPath = null;
  let unlinkCalledForReplacement = false;
  h.setSaveDialog(async () => ({ canceled: false, filePath: mismatchDest }));
  try {
    fs.promises.open = async (filePath, ...rest) => {
      capturedStagingPath = filePath;
      const realHandle = await origOpen(filePath, ...rest);
      return {
        writeFile: async () => {
          throw Object.assign(Error('EIO: disk write error'), { code: 'EIO' });
        },
        sync: async () => {},
        stat: options => realHandle.stat(options),
        close: async () => {
          await realHandle.close();
          fs.writeFileSync(filePath + '.foreign', 'FOREIGN_FILE_SENTINEL', 'utf8');
          fs.rmSync(filePath, { force: true });
          fs.renameSync(filePath + '.foreign', filePath);
        },
      };
    };
    fs.promises.unlink = async (targetPath, ...rest) => {
      if (targetPath === capturedStagingPath) {
        unlinkCalledForReplacement = true;
      }
      return origUnlink(targetPath, ...rest);
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { error: '診斷操作未完成', code: 'cleanup-failed' });
    assert.equal(unlinkCalledForReplacement, false);
    assert.equal(fs.readFileSync(capturedStagingPath, 'utf8'), 'FOREIGN_FILE_SENTINEL');
    fs.rmSync(path.dirname(capturedStagingPath), { recursive: true, force: true });
  } finally {
    fs.promises.open = origOpen;
    fs.promises.unlink = origUnlink;
  }

  // Symlink replacement at stagingFile post-commit -> stops cleanup, returns ok: true + saved-cleanup-failed, destination intact
  const symlinkDest = path.join(h.tempDir, 'symlink-staging.jsonl');
  let symlinkCleanupUnlink = false;
  let stagingPathForSymlink = null;
  h.setSaveDialog(async () => ({ canceled: false, filePath: symlinkDest }));
  try {
    fs.promises.link = async (src, dst) => {
      stagingPathForSymlink = src;
      return origLink(src, dst);
    };
    fs.promises.lstat = async (targetPath, options) => {
      if (targetPath === stagingPathForSymlink) {
        return {
          isSymbolicLink: () => true,
          isFile: () => false,
          dev: 1,
          ino: 1,
        };
      }
      return origLstat(targetPath, options);
    };
    fs.promises.unlink = async (targetPath) => {
      if (targetPath === stagingPathForSymlink) symlinkCleanupUnlink = true;
      return origUnlink(targetPath);
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { ok: true, count: 1, code: 'saved-cleanup-failed' });
    assert.equal(symlinkCleanupUnlink, false);
    assert.equal(fs.existsSync(symlinkDest), true);
    assert.equal(fs.readFileSync(symlinkDest, 'utf8').includes('req-alice-1'), true);
    if (stagingPathForSymlink) {
      fs.rmSync(path.dirname(stagingPathForSymlink), { recursive: true, force: true });
    }
  } finally {
    fs.promises.link = origLink;
    fs.promises.lstat = origLstat;
    fs.promises.unlink = origUnlink;
  }

  // 5. Fault injection: mkdtemp failure, sync failure, close failure (stage: 'close', safe errorCode), link failure
  const mkdtempFailDest = path.join(h.tempDir, 'mkdtemp-fail.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: mkdtempFailDest }));
  h.events.length = 0;
  try {
    fs.promises.mkdtemp = async () => {
      throw Object.assign(Error('EACCES: secret/path/denied'), { code: 'EACCES' });
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { error: '診斷操作未完成', code: 'write-failed' });
    const failEvent = h.events.find(([name]) => name === 'diagnostics.command.failed');
    assert.equal(failEvent?.[1]?.details?.stage, 'open');
    assert.equal(failEvent?.[1]?.details?.errorCode, 'EACCES');
    assert.equal(JSON.stringify(h.events).includes('secret/path/denied'), false);
  } finally {
    fs.promises.mkdtemp = origMkdtemp;
  }

  const syncFailDest = path.join(h.tempDir, 'sync-fail.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: syncFailDest }));
  h.events.length = 0;
  try {
    fs.promises.open = async (...args) => {
      const realHandle = await origOpen(...args);
      return {
        writeFile: (...wArgs) => realHandle.writeFile(...wArgs),
        sync: async () => { throw Object.assign(Error('EIO: secret sync failure'), { code: 'EIO' }); },
        stat: options => realHandle.stat(options),
        close: () => realHandle.close(),
      };
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { error: '診斷操作未完成', code: 'write-failed' });
    assert.equal(fs.existsSync(syncFailDest), false);
    assert.equal(hasLeftoverStaging(), false);
    const failEvent = h.events.find(([name]) => name === 'diagnostics.command.failed');
    assert.equal(failEvent?.[1]?.details?.stage, 'sync');
    assert.equal(failEvent?.[1]?.details?.errorCode, 'EIO');
    assert.equal(JSON.stringify(h.events).includes('secret sync failure'), false);
  } finally {
    fs.promises.open = origOpen;
  }

  const closeFailDest = path.join(h.tempDir, 'close-fail.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: closeFailDest }));
  h.events.length = 0;
  try {
    fs.promises.open = async (...args) => {
      const realHandle = await origOpen(...args);
      return {
        writeFile: (...wArgs) => realHandle.writeFile(...wArgs),
        sync: () => realHandle.sync(),
        stat: options => realHandle.stat(options),
        close: async () => {
          await realHandle.close();
          throw Object.assign(Error('ENOSPC: secret/close/body leak'), { code: 'ENOSPC' });
        },
      };
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { error: '診斷操作未完成', code: 'write-failed' });
    assert.equal(fs.existsSync(closeFailDest), false);
    assert.equal(hasLeftoverStaging(), false);
    const failEvent = h.events.find(([name]) => name === 'diagnostics.command.failed');
    assert.equal(failEvent?.[1]?.details?.stage, 'close');
    assert.equal(failEvent?.[1]?.details?.errorCode, 'ENOSPC');
    assert.equal(JSON.stringify(h.events).includes('secret/close/body'), false);
  } finally {
    fs.promises.open = origOpen;
  }

  const linkFailDest = path.join(h.tempDir, 'link-eacces.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: linkFailDest }));
  h.events.length = 0;
  try {
    fs.promises.link = async () => {
      throw Object.assign(Error('EACCES: cannot link secret'), { code: 'EACCES' });
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { error: '診斷操作未完成', code: 'write-failed' });
    assert.equal(fs.existsSync(linkFailDest), false);
    assert.equal(hasLeftoverStaging(), false);
    const failEvent = h.events.find(([name]) => name === 'diagnostics.command.failed');
    assert.equal(failEvent?.[1]?.details?.stage, 'publish');
    assert.equal(failEvent?.[1]?.details?.errorCode, 'EACCES');
  } finally {
    fs.promises.link = origLink;
  }

  // 6. Post-commit staging cleanup failure + diagnostics.event throw -> returns ok: true + saved-cleanup-failed, destination intact
  const postCommitFailDest = path.join(h.tempDir, 'post-commit-cleanup-fail.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: postCommitFailDest }));
  let leftStagingDir = null;
  try {
    fs.promises.link = async (src, dst) => {
      leftStagingDir = path.dirname(src);
      return origLink(src, dst);
    };
    fs.promises.unlink = async () => {
      throw Object.assign(Error('EPERM: cannot remove staging'), { code: 'EPERM' });
    };
    h.setOnEvent((name, details) => {
      h.events.push([name, details]);
      if (name === 'diagnostics.exported') {
        throw Error('event bus down');
      }
    });
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { ok: true, count: 1, code: 'saved-cleanup-failed' });
    assert.equal(fs.existsSync(postCommitFailDest), true);
    assert.equal(fs.readFileSync(postCommitFailDest, 'utf8').includes('req-alice-1'), true);
    if (leftStagingDir) fs.rmSync(leftStagingDir, { recursive: true, force: true });
  } finally {
    fs.promises.link = origLink;
    fs.promises.unlink = origUnlink;
    h.setOnEvent((...args) => h.events.push(args));
  }

  // 7. Hardlink fallback on ENOTSUP: succeeds, handles EEXIST, and never unlinks destination on direct write failure
  const fallbackSuccessDest = path.join(h.tempDir, 'fallback-ok.jsonl');
  h.setSaveDialog(async () => ({ canceled: false, filePath: fallbackSuccessDest }));
  try {
    fs.promises.link = async () => {
      throw Object.assign(Error('ENOTSUP: hardlinks not supported'), { code: 'ENOTSUP' });
    };
    const res = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(res, { ok: true, count: 1 });
    assert.equal(fs.readFileSync(fallbackSuccessDest, 'utf8').includes('req-alice-1'), true);
    assert.equal(hasLeftoverStaging(), false);

    // Fallback EEXIST
    const fallbackExistsDest = path.join(h.tempDir, 'fallback-exists.jsonl');
    fs.writeFileSync(fallbackExistsDest, 'KEEP_FALLBACK_EXISTING', 'utf8');
    h.setSaveDialog(async () => ({ canceled: false, filePath: fallbackExistsDest }));
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    }), { error: '診斷操作未完成', code: 'file-exists' });
    assert.equal(fs.readFileSync(fallbackExistsDest, 'utf8'), 'KEEP_FALLBACK_EXISTING');
    assert.equal(hasLeftoverStaging(), false);

    // Fallback direct write failure must NOT unlink destination
    const fallbackWriteFailDest = path.join(h.tempDir, 'fallback-write-fail.jsonl');
    let unlinkCalledOnFallback = false;
    h.setSaveDialog(async () => ({ canceled: false, filePath: fallbackWriteFailDest }));
    fs.promises.open = async (filePath, ...rest) => {
      const realHandle = await origOpen(filePath, ...rest);
      if (filePath === fallbackWriteFailDest) {
        return {
          writeFile: async () => {
            throw Object.assign(Error('EIO: direct write failed'), { code: 'EIO' });
          },
          sync: async () => {},
          stat: options => realHandle.stat(options),
          close: () => realHandle.close(),
        };
      }
      return realHandle;
    };
    fs.promises.unlink = async (targetPath, ...rest) => {
      if (targetPath === fallbackWriteFailDest) unlinkCalledOnFallback = true;
      return origUnlink(targetPath, ...rest);
    };
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    }), { error: '診斷操作未完成', code: 'write-failed', targetState: 'content-possible' });
    assert.equal(unlinkCalledOnFallback, false);
    assert.equal(hasLeftoverStaging(), false);
  } finally {
    fs.promises.link = origLink;
    fs.promises.open = origOpen;
    fs.promises.unlink = origUnlink;
  }
});

test('export-model-bodies save dialog uses model-bodies title while ZIP export keeps diagnostic package title', async t => {
  const h = createExportHarness(t);
  const expectedTitles = {
    'zh-CN': { modelBodies: '导出模型原文', zip: '导出诊断包' },
    'zh-HK': { modelBodies: '匯出模型原文', zip: '匯出診斷包' },
    'zh-TW': { modelBodies: '匯出模型原文', zip: '匯出診斷包' },
    en: { modelBodies: 'Export model bodies', zip: 'Export diagnostics' },
  };

  for (const [locale, titles] of Object.entries(expectedTitles)) {
    h.setLocale(locale);
    h.saveDialogs.length = 0;
    h.setSaveDialog(async (owner, options) => {
      h.saveDialogs.push({ owner, options });
      return { canceled: true };
    });

    const bodiesRes = await h.invoke(h.trustedEvent, 'export-model-bodies', {
      batchId: 'b1',
      items: [{ entryId: 'e-alice-1', requestId: 'req-alice-1', sides: ['request'] }],
    });
    assert.deepEqual(bodiesRes, { cancelled: true });

    const preview = await h.invoke(h.trustedEvent, 'export-preview', {});
    assert.equal(typeof preview.token, 'string');
    const zipRes = await h.invoke(h.trustedEvent, 'export', { token: preview.token });
    assert.deepEqual(zipRes, { cancelled: true });

    const logRes = await h.invoke(h.trustedEvent, 'export-log', {});
    assert.deepEqual(logRes, { cancelled: true });

    assert.equal(h.saveDialogs.length, 3);
    assert.equal(h.saveDialogs[0].options.title, titles.modelBodies, `${locale} export-model-bodies title`);
    assert.equal(h.saveDialogs[1].options.title, titles.zip, `${locale} export ZIP title`);
    assert.equal(h.saveDialogs[2].options.title, titles.zip, `${locale} export-log title`);
  }
});

for (const fault of ['stop', 'expiry', 'batch', 'evict', 'side', 'window', 'before-open', 'denied',
  'serialize', 'write', 'sync', 'close', 'write+close', 'success']) {
  test('direct fallback revalidates and reports actual disk state: ' + fault, async t => {
    const h = createExportHarness(t);
    const dest = path.join(h.tempDir, 'direct.jsonl');
    const input = { batchId: 'b1', items: [
      { entryId: 'e-alice-2', requestId: 'req-alice-1', sides: ['response'] },
      { entryId: 'e-bob-1', requestId: 'req-bob-1', sides: ['request'] },
    ] };
    const { link, open, unlink } = fs.promises;
    t.after(() => Object.assign(fs.promises, { link, open, unlink }));
    const calls = [];
    const entered = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
    const ioError = code => Object.assign(Error('private ' + dest), { code });
    h.setSaveDialog(async () => ({ canceled: false, filePath: dest }));
    fs.promises.link = async () => {
      if (fault === 'before-open') h.getStatus().active = false;
      throw ioError('ENOTSUP');
    };
    fs.promises.unlink = async (file, ...args) => {
      if (file === dest) calls.push('unlink');
      return unlink(file, ...args);
    };
    const prefix = Buffer.from('{"format":"desket-model-bodies","schemaVersion":1');
    fs.promises.open = async (file, ...args) => {
      if (file !== dest) return open(file, ...args);
      calls.push('open');
      assert.deepEqual(args, ['wx', 0o600]);
      if (fault === 'denied') throw ioError('EACCES');
      const handle = await open(file, ...args);
      entered.resolve();
      await resume.promise;
      return {
        async writeFile(data) {
          calls.push('write');
          if (fault.startsWith('write')) {
            await handle.writeFile(data.subarray(0, prefix.length));
            throw ioError('EIO');
          }
          await handle.writeFile(data);
        },
        async sync() {
          calls.push('sync');
          if (fault === 'sync') throw ioError('EIO');
          await handle.sync();
        },
        async close() {
          calls.push('close');
          await handle.close();
          if (fault.endsWith('close')) throw ioError('EBADF');
        },
      };
    };
    const pending = h.invoke(h.trustedEvent, 'export-model-bodies', input);
    await Promise.race([entered.promise, pending]);
    const status = h.getStatus();
    const bob = h.records.get('e-bob-1').record;
    switch (fault) {
      case 'stop': status.active = false; break;
      case 'expiry': h.setStatus({ ...status, active: false, until: 0, batchId: null, items: [] }); break;
      case 'batch': status.batchId = 'b2'; break;
      case 'evict': status.items = status.items.filter(item => item.id !== bob.id); break;
      case 'side': bob.requestAvailable = false; break;
      case 'window': h.setWindow({ id: 101 }); break;
      case 'serialize': bob.request = 1n; break;
      case 'success': bob.request = 'FRESH_AFTER_OPEN'; break;
    }
    resume.resolve();
    const result = await pending;
    assert.equal(h.events.some(([name]) => name === 'diagnostics.exported'), fault === 'success');
    assert.equal(JSON.stringify([result, h.events]).includes('private '), false);
    assert.deepEqual(fs.readdirSync(h.tempDir), ['denied', 'before-open'].includes(fault) ? [] : ['direct.jsonl']);
    if (fault === 'before-open' || fault === 'denied') {
      assert.deepEqual(calls, fault === 'denied' ? ['open'] : []);
      assert.deepEqual(result, { error: '診斷操作未完成', code: fault === 'denied' ? 'write-failed' : 'selection-invalidated' });
      return;
    }
    const disk = fs.readFileSync(dest);
    if (['stop', 'expiry', 'batch', 'evict', 'side', 'window', 'serialize'].includes(fault)) {
      assert.deepEqual(calls, ['open', 'close']);
      assert.equal(disk.length, 0);
      const code = fault === 'window' ? 'window-untrusted' : fault === 'serialize' ? 'write-failed' : 'selection-invalidated';
      assert.deepEqual(result, { error: '診斷操作未完成', code, targetState: 'empty-possible' });
      return;
    }
    if (fault.startsWith('write')) {
      assert.deepEqual(disk, prefix);
      assert.deepEqual(calls, ['open', 'write', 'close']);
    } else {
      assert.deepEqual(calls, ['open', 'write', 'sync', 'close']);
      const rows = disk.toString('utf8').trimEnd().split('\n').map(line => JSON.parse(line));
      assert.equal(rows.length, 2);
      assert.equal(rows[0].response, h.records.get('e-alice-2').record.response);
      assert.equal('request' in rows[0], false);
      assert.equal(rows[1].request, bob.request);
      assert.equal('response' in rows[1], false);
    }
    if (fault === 'success') {
      assert.deepEqual(result, { ok: true, count: 2 });
      return;
    }
    assert.deepEqual(result, { error: '診斷操作未完成', code: 'write-failed', targetState: 'content-possible' });
    const failures = h.events.map(([, event]) => [event.details.stage, event.details.errorCode]);
    assert.deepEqual(failures, fault.split('+').map(stage => [stage, stage === 'close' ? 'EBADF' : 'EIO']));
    h.setSaveDialog(async () => ({ canceled: false, filePath: path.join(h.tempDir, 'retry.jsonl') }));
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', input), { ok: true, count: 2 });
    assert.deepEqual(fs.readFileSync(dest), disk);
  });
}

for (const fault of ['stat', 'stat-close', 'unknown-id', 'replace', 'symlink', 'missing', 'window', 'stop', 'link-race', 'unverified']) {
  test('model export verifies staging ownership: ' + fault, async t => {
    const h = createExportHarness(t);
    const input = { batchId: 'b1', items: [{ entryId: 'e-bob-1', requestId: 'req-bob-1', sides: ['request'] }] };
    const dest = path.join(h.tempDir, 'out.jsonl');
    const { open, lstat, link, unlink } = fs.promises;
    const calls = [];
    const removed = [];
    let staged;
    const replace = () => {
      fs.renameSync(staged, staged + '.moved');
      fs.writeFileSync(staged, 'FOREIGN', { flag: 'wx' });
    };
    const failure = () => Object.assign(Error('private ' + dest), { code: 'EIO' });
    fs.promises.open = async (file, ...args) => {
      staged = file;
      const handle = await open(file, ...args);
      return {
        stat: async options => {
          if (fault === 'stat' || fault === 'stat-close') throw failure();
          if (fault === 'unknown-id') return { isFile: () => true, dev: 0n, ino: 0n };
          return handle.stat(options);
        },
        writeFile: data => { calls.push('write'); return handle.writeFile(data); },
        sync: () => handle.sync(),
        close: async () => {
          calls.push('close');
          await handle.close();
          if (['stat', 'stat-close', 'unknown-id', 'replace'].includes(fault)) replace();
          if (fault === 'stat-close') throw failure();
          if (fault === 'missing') await unlink(staged);
        },
      };
    };
    fs.promises.lstat = async (file, ...args) => {
      if (file === staged) {
        if (fault === 'symlink') return { isSymbolicLink: () => true, isFile: () => false };
        if (fault === 'window') h.setWindow({ id: 201 });
        if (fault === 'stop') h.getStatus().active = false;
      }
      if (file === dest && fault === 'unverified') throw failure();
      return lstat(file, ...args);
    };
    fs.promises.link = async (src, dst) => {
      calls.push('link');
      if (fault === 'link-race') replace();
      return link(src, dst);
    };
    fs.promises.unlink = async file => { removed.push(file); return unlink(file); };
    let result;
    try {
      result = await h.invoke(h.trustedEvent, 'export-model-bodies', input);
    } finally {
      Object.assign(fs.promises, { open, lstat, link, unlink });
    }
    const linked = fault === 'link-race' || fault === 'unverified';
    const unknown = ['stat', 'stat-close', 'unknown-id'].includes(fault);
    assert.deepEqual(calls, unknown ? ['close'] : linked ? ['write', 'close', 'link'] : ['write', 'close']);
    assert.equal(fs.existsSync(dest), linked);
    assert.deepEqual(removed, ['window', 'stop', 'unverified'].includes(fault) ? [staged] : []);
    if (unknown || fault === 'replace' || fault === 'link-race') assert.equal(fs.readFileSync(staged, 'utf8'), 'FOREIGN');
    if (fault === 'link-race') assert.equal(fs.readFileSync(dest, 'utf8'), 'FOREIGN');
    if (fault === 'unverified') assert.equal(JSON.parse(fs.readFileSync(dest, 'utf8')).request, 'SENTINEL_BOB_REQ');
    const code = { window: 'window-untrusted', stop: 'selection-invalidated', missing: 'write-failed' }[fault];
    assert.deepEqual(result, { error: '診斷操作未完成', ...(linked ? {} : { code: code || 'cleanup-failed' }) });
    assert.equal(h.events.some(([name]) => name === 'diagnostics.exported'), false);
    assert.doesNotMatch(JSON.stringify([result, h.events]), /private |SENTINEL_BOB_REQ|out\.jsonl/);
    if (fault === 'stat') assert.equal(h.events[0][1].details.errorCode, 'EIO');
    if (fault === 'stat-close') {
      assert.deepEqual(h.events.map(([, event]) => event.details.stage), ['open', 'close', 'cleanup']);
    }
    h.getStatus().active = true;
    h.setSaveDialog(async () => ({ canceled: false, filePath: path.join(h.tempDir, 'retry.jsonl') }));
    assert.deepEqual(await h.invoke(h.trustedEvent, 'export-model-bodies', input), { ok: true, count: 1 });
  });
}
