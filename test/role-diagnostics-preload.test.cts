const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('role preload forwards model log commands without an absent argument', async () => {
  const calls = [];
  let api;
  const ipcRenderer = { invoke: async (...args) => { calls.push(JSON.parse(JSON.stringify(args))); }, on() {}, send() {} };
  const source = fs.readFileSync(path.join(__dirname, '../dist/host/pet-preload.cjs'), 'utf8');
  vm.runInNewContext(source, { require: () => ({ contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } }, ipcRenderer }) });
  await api.logs('view');
  await api.logs('level', 'basic');
  await api.logs('copy', ['row-1']);
  assert.deepEqual(calls, [['model-log:run', 'view'], ['model-log:run', 'level', 'basic'], ['model-log:run', 'copy', ['row-1']]]);
});
