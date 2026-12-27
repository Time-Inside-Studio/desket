// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

for (const [preload, channel] of [['platform-preload', 'platform:renderer-error'], ['pet-preload', 'diagnostics:renderer-error']]) {
  test(`${preload} reports bounded resource identities without private URLs`, () => {
    const handlers = new Map(), sent = [];
    const window = {
      location: { href: 'file:///C:/Users/private-user/Desket/dist/renderer/platform/index.html' },
      addEventListener: (name, callback) => handlers.set(name, callback),
    };
    class ScriptError { constructor(filename) { this.filename = filename; this.target = window; } }
    const ipcRenderer = { send: (...args) => sent.push(args), on() {}, invoke: async () => ({}) };
    const source = fs.readFileSync(path.join(__dirname, `../dist/host/${preload}.cjs`), 'utf8');
    vm.runInNewContext(source, {
      require: () => ({ contextBridge: { exposeInMainWorld() {} }, ipcRenderer }),
      process: { argv: [] }, window, ErrorEvent: ScriptError, URL,
    });
    const emit = (target) => handlers.get('error')({ target });
    const character = { tagName: 'IMG', src: 'desket-asset://character/test.role/folder%20name/body.png?token=s3cr3t' };
    emit(character);emit(character);
    emit({ tagName: 'LINK', href: 'file:///C:/Users/private-user/Desket/dist/renderer/platform/missing.css?key=s3cr3t' });
    emit({ tagName: 'IMG', src: 'file:///C:/Users/private-user/Documents/private-image.png' });
    emit({ tagName: 'IMG', src: 'https://private-user:s3cr3t@example.org/private-image.png?key=s3cr3t' });
    handlers.get('error')(new ScriptError('file:///C:/Users/private-user/Desket/dist/renderer/platform/app.js?key=s3cr3t'));
    assert.equal(sent.length, 5);
    assert.ok(sent.every(([name]) => name === channel));
    assert.equal(sent[0][1].resource, 'payload/folder name/body.png');
    assert.equal(sent[0][1].resourceType, 'image');
    assert.equal(sent[1][1].resource, 'dist/renderer/platform/missing.css');
    assert.equal(sent[2][1].resource, undefined);
    assert.equal(sent[3][1].resourceScheme, 'https');
    assert.equal(sent[3][1].resource, undefined);
    assert.equal(sent[4][1].kind, 'script');
    assert.equal(sent[4][1].resource, 'dist/renderer/platform/app.js');
    for (let index = 0; index < 60; index++) emit({ tagName: 'IMG', src: `desket-asset://character/test.role/item-${index}.png` });
    assert.equal(sent.length, 30);
    assert.equal(JSON.stringify(sent).includes('private-user'), false);
    assert.equal(JSON.stringify(sent).includes('s3cr3t'), false);
    assert.equal(JSON.stringify(sent).includes('private-image'), false);
  });
}

test('platform preload omits optional IPC inputs across the JSON bridge', async () => {
  const calls = [];
  const apis = {};
  const ipcRenderer = { invoke: async (...args) => calls.push(JSON.parse(JSON.stringify(args))) };
  const contextBridge = { exposeInMainWorld: (name, value) => { apis[name] = value; } };
  const source = fs.readFileSync(path.join(__dirname, '../dist/host/platform-preload.cjs'), 'utf8');
  vm.runInNewContext(source, { require: () => ({ contextBridge, ipcRenderer }), process: { argv: [] } });

  await apis.platform.settings('platform');
  await apis.platform.settings('role', { characterId: 'test.role' });
  assert.equal(apis.platform.devMemory, undefined);
  assert.deepEqual(calls, [
    ['platform:settings', 'platform'],
    ['platform:settings', 'role', { characterId: 'test.role' }],
  ]);
});

test('pet preload omits an optional companion input across the JSON bridge', async () => {
  let api;
  const calls = [];
  const ipcRenderer = {
    invoke: async (...args) => {
      calls.push(JSON.parse(JSON.stringify(args)));
      return {};
    },
    on() {},
    send() {},
  };
  const contextBridge = { exposeInMainWorld: (_name, value) => { api = value; } };
  const source = fs.readFileSync(path.join(__dirname, '../dist/host/pet-preload.cjs'), 'utf8');
  vm.runInNewContext(source, { require: () => ({ contextBridge, ipcRenderer }) });

  await api.companion('view');
  await api.companion('memory:save', { text: '测试记忆' });
  assert.deepEqual(calls, [
    ['companion:run', 'view'],
    ['companion:run', 'memory:save', { text: '测试记忆' }],
  ]);
});

test('platform preload opens memory sampling behind the development argument', async () => {
  let platform;
  const ipcRenderer = { invoke: async (...args) => args };
  const contextBridge = { exposeInMainWorld: (name, value) => { if (name === 'platform') platform = value; } };
  const source = fs.readFileSync(path.join(__dirname, '../dist/host/platform-preload.cjs'), 'utf8');
  vm.runInNewContext(source, {
    require: () => ({ contextBridge, ipcRenderer }), process: { argv: ['--desket-devtools'] },
  });
  assert.deepEqual(await platform.devMemory(true), ['platform:dev-memory', true]);
});

test('pet preload keeps the latest appearance update when an older request returns', async () => {
  const listeners = [];
  const replies = [];
  let api;
  const ipcRenderer = {
    invoke: () => new Promise((resolve) => replies.push(resolve)),
    on: (event, callback) => { if (event === 'state:update') listeners.push(callback); },
    send() {},
  };
  const source = fs.readFileSync(path.join(__dirname, '../dist/host/pet-preload.cjs'), 'utf8');
  vm.runInNewContext(source, {
    require: () => ({ contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } }, ipcRenderer }),
  });

  const pending = api.get();
  for (const listener of listeners) listener(null, { appearanceEdits: { revision: 2, entries: { fresh: true } } });
  replies.shift()({ settings: { outfit: 'work' }, appearanceEdits: { revision: 1, entries: { old: true } } });
  assert.equal((await pending).appearanceEdits.revision, 2);
  let seen;
  api.onUpdate((value) => { seen = value; });
  for (const listener of listeners) listener(null, { settings: { outfit: 'casual' } });
  assert.equal(seen.appearanceEdits.entries.fresh, true);
});
