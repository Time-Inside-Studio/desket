const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('role preload forwards backup requests without an absent argument', async () => {
  const calls = [];
  let api;
  const ipcRenderer = { invoke: async (...args) => { calls.push(JSON.parse(JSON.stringify(args))); }, on() {}, send() {} };
  const source = fs.readFileSync(path.join(__dirname, '../dist/host/pet-preload.cjs'), 'utf8');
  vm.runInNewContext(source, { require: () => ({ contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } }, ipcRenderer }) });
  await api.data('inventory');
  await api.data('export', { groups: ['state'] });
  assert.deepEqual(calls, [['data:run', 'inventory'], ['data:run', 'export', { groups: ['state'] }]]);
});
