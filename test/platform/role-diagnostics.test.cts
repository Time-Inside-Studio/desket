const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerRoleDiagnostics } = require('../../dist/runtime/platform/role-diagnostics.cjs');
const Native = require('../../dist/runtime/platform/native-dialog-i18n.cjs');

test('role diagnostics isolates its panel, validates commands and caches about information', () => {
  const handlers = new Map(), calls = [], copied = [], panel = {}, other = {};
  let activePanel = panel, aboutCalls = 0, locale = 'en';
  registerRoleDiagnostics({ handle: (name, handler) => handlers.set(name, handler), panelSender: () => activePanel,
    version: () => 'test-version', about: version => { aboutCalls++; return { version }; },
    logs: {
      view: () => { calls.push('view'); return { rows: [] }; },
      setPrice: value => { calls.push(['price', value]); return { ok: true }; },
      setLevel: value => { calls.push(['level', value]); return { ok: true }; },
      clear: () => { calls.push('clear'); return { rows: [] }; },
      export: ids => { calls.push(['copy', ids]); return 'log text'; },
    }, writeClipboard: value => copied.push(value), translate: selector => Native.text(locale, selector) });
  const about = handlers.get('app:about'), logs = handlers.get('model-log:run'), trusted = { sender: panel };
  assert.throws(() => about({ sender: other }), /Invalid panel window/);
  assert.throws(() => logs({ sender: other }, 'clear'), /Invalid panel window/);
  assert.deepEqual(about(trusted), { version: 'test-version' });
  assert.deepEqual(about(trusted), { version: 'test-version' });
  assert.equal(aboutCalls, 1);
  for (const [command, input] of [['copy', 'all'], ['level', 'unknown'], ['price', {}], ['unknown', undefined]]) {
    assert.deepEqual(logs(trusted, command, input), { code: 'model-log-invalid-request', error: 'Invalid model log request.' });
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(logs(trusted, 'view'), { rows: [] });
  assert.deepEqual(logs(trusted, 'level', 'detailed'), { ok: true });
  const price = { model: 'model', input: 1, output: 2, currency: 'USD' };
  assert.deepEqual(logs(trusted, 'price', price), { ok: true });
  assert.deepEqual(logs(trusted, 'copy', ['row-1']), { ok: true });
  assert.deepEqual(logs(trusted, 'clear', null), { rows: [] });
  assert.deepEqual(copied, ['log text']);
  assert.deepEqual(calls, ['view', ['level', 'detailed'], ['price', price], ['copy', ['row-1']], 'clear']);
  locale = 'zh-TW';
  assert.equal(logs(trusted, 'level', 'bad').error, '模型日誌請求參數無效。');
  activePanel = undefined;
  assert.throws(() => logs({ sender: undefined }, 'view'), /Invalid panel window/);
});

test('about failures can be retried and log failures never copy partial data', () => {
  const handlers = new Map(), panel = {}, copied = [];
  let attempts = 0;
  registerRoleDiagnostics({ handle: (name, handler) => handlers.set(name, handler), panelSender: () => panel,
    version: () => 'test', about: () => { if (!attempts++) throw Error('unavailable'); return { ok: true }; },
    logs: { view() {}, setPrice() {}, setLevel() {}, clear() {}, export() { throw Error('empty'); } },
    writeClipboard: value => copied.push(value), translate: selector => Native.text('en', selector) });
  const event = { sender: panel };
  assert.equal(handlers.get('app:about')(event).error, 'Version and component information is temporarily unavailable. Please try again.');
  assert.deepEqual(handlers.get('app:about')(event), { ok: true });
  assert.deepEqual(handlers.get('model-log:run')(event, 'copy', []), { error: 'empty' });
  assert.deepEqual(copied, []);
});
