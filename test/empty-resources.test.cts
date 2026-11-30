// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

function loadWithoutApprovedWorldbook() {
  const filename = path.resolve(__dirname, '../dist/runtime/collection-worldbook.cjs');
  const approved = path.resolve(__dirname, '../assets/series-canon/example-work/approved-background-lore.json');
  const localRequire = createRequire(filename);
  const fakeFs = Object.create(fs);
  fakeFs.readFileSync = (file, ...args) => {
    if (path.resolve(String(file)) === approved) {
      const error = new Error('missing approved worldbook');
      error.code = 'ENOENT';
      throw error;
    }
    return fs.readFileSync(file, ...args);
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module,
    require: (name) => name === 'node:fs' ? fakeFs : localRequire(name),
    __dirname: path.dirname(filename),
    process: { type: 'browser' },
    console: { warn() {} },
    structuredClone,
    Buffer,
  }, { filename });
  return module.exports;
}

test('missing shared worldbook preserves saved data and falls back to personal entries', (t) => {
  const book = loadWithoutApprovedWorldbook();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-empty-worldbook-'));
  t.after(() => {
    const realRoot = fs.realpathSync(root);
    assert.equal(path.dirname(realRoot), fs.realpathSync(os.tmpdir()));
    assert.match(path.basename(realRoot), /^desket-empty-worldbook-/);
    fs.rmSync(realRoot, { recursive: true, force: true });
  });
  const file = path.join(root, book.FILE);
  const before = Buffer.from('existing collection data', 'utf8');
  fs.writeFileSync(file, before);
  const store = new book.Store(root);
  assert.equal(book.available, false);
  assert.equal(store.snapshot('example-work'), null);
  assert.throws(() => store.save({}, 'new', book.BASE.version), /资料尚未安装/);
  assert.throws(() => store.mutate('edit', {}, 'new', book.BASE.version), /资料尚未安装/);
  assert.throws(() => store.sources('entry'), /资料尚未安装/);
  assert.throws(() => store.backup(), /资料尚未安装/);
  assert.deepEqual(fs.readFileSync(file), before);

  const personal = require('../dist/runtime/worldbook.cjs').empty('example.role');
  personal.entries.push({ id: 'entry', title: '个人资料', content: '自己的背景', keywords: [], enabled: true, always: true, priority: 0 });
  assert.match(book.select(null, personal, '').text, /自己的背景/);
});

test('missing scene resources leave catalog operations unavailable', async () => {
  const { createCatalogHost } = require('../dist/runtime/scenario-stage/catalog-host.cjs');
  const host = createCatalogHost({ library: {}, directory: {} });
  assert.equal(host.available, false);
  assert.throws(() => host.load(), /找不到本机场景素材/);
  assert.throws(() => host.select({}, {}), /找不到本机场景素材/);
});
