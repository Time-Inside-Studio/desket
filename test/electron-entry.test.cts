// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function dispatch(args) {
  const calls = [];
  const app = {
    disableHardwareAcceleration: () => calls.push('software-rendering'),
    whenReady: () => Promise.resolve(),
    exit: (code) => calls.push(['exit', code]),
  };
  const fakeRequire = (name) => {
    if (name === 'electron') return { app, dialog: { showErrorBox: () => calls.push('scenario-unavailable') } };
    if (name === 'node:fs') return { existsSync: () => false };
    if (name === 'node:path') return path;
    if (name.endsWith(path.join('dist', 'runtime', 'main.cjs'))) return { startApplication: () => calls.push('application') };
    return { run: ({ root }) => { calls.push(path.relative(root, name).replaceAll('\\', '/')); return Promise.resolve(); } };
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/electron/main.cjs'), 'utf8'), {
    require: fakeRequire,
    __dirname: path.join(__dirname, '../dist/electron'),
    process: { argv: args },
    console,
  });
  return calls;
}

test('Electron entry routes startup and update modes to their existing services', async () => {
  assert.deepEqual(dispatch([]), ['application']);
  assert.deepEqual(dispatch(['--smoke-test', '--generic-software-rendering']), ['software-rendering', 'application']);
  assert.deepEqual(dispatch(['--update-health']), ['dist/runtime/platform/engine-health.cjs']);
  assert.deepEqual(dispatch(['--engine-update-supervisor']), ['dist/runtime/platform/engine-supervisor.cjs']);
  assert.deepEqual(dispatch(['--offline-update-tool=check']), ['dist/runtime/platform/update-tool.cjs']);
  const scenario = dispatch(['--scenario-travel']);
  await Promise.resolve();
  assert.deepEqual(scenario, ['scenario-unavailable', ['exit', 1]]);
});
