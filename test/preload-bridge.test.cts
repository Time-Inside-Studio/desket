// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('platform preload omits optional IPC inputs across the JSON bridge', async () => {
  const calls = [];
  const apis = {};
  const ipcRenderer = { invoke: async (...args) => calls.push(JSON.parse(JSON.stringify(args))) };
  const contextBridge = { exposeInMainWorld: (name, value) => { apis[name] = value; } };
  const source = fs.readFileSync(path.join(__dirname, '../dist/electron/platform-preload.cjs'), 'utf8');
  vm.runInNewContext(source, { require: () => ({ contextBridge, ipcRenderer }), process: { argv: [] } });

  await apis.platform.settings('platform');
  await apis.platform.settings('role', { characterId: 'test.role' });
  assert.equal(apis.platform.devMemory, undefined);
  assert.deepEqual(calls, [
    ['platform:settings', 'platform'],
    ['platform:settings', 'role', { characterId: 'test.role' }],
  ]);
});

test('platform preload opens memory sampling behind the development argument', async () => {
  let platform;
  const ipcRenderer = { invoke: async (...args) => args };
  const contextBridge = { exposeInMainWorld: (name, value) => { if (name === 'platform') platform = value; } };
  const source = fs.readFileSync(path.join(__dirname, '../dist/electron/platform-preload.cjs'), 'utf8');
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
  const source = fs.readFileSync(path.join(__dirname, '../dist/electron/pet-preload.cjs'), 'utf8');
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
