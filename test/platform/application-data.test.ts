import { strict as assert } from 'node:assert';
import { linkSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const { createApplicationData, createServiceDisposer } = require('../../dist/runtime/platform/application-data.cjs');
const { PackageService } = require('../../dist/runtime/platform/package-service.cjs');

test('application owns one database shared by settings and package services', async (context) => {
  const temporary = mkdtempSync(join(tmpdir(), 'desket-app-data-'));
  context.after(() => {
    assert.equal(dirname(realpathSync(temporary)).toLowerCase(), realpathSync(tmpdir()).toLowerCase());
    rmSync(temporary, { recursive: true, force: true });
  });
  const root = join(temporary, 'profile');
  const settings: { root: string; database?: any; core(): object } = {
    root,
    core: () => ({ data: { groups: [], assets: [] } }),
  };
  const application = createApplicationData({ root, hostVersion: '0.1.0-dev', settings, empty: true });
  assert.equal(settings.database, application.database);
  assert.equal(application.packageService.database, application.database);
  assert.equal(application.packageService.registry.database, application.database);
  assert.throws(() => application.close(), /package service/);
  await Promise.all([application.packageService.close(), application.packageService.close()]);
  assert.equal(application.database.schemaVersion(), 4);
  application.close();
  application.close();
  assert.equal(settings.database, undefined);
  assert.throws(() => application.database.schemaVersion());
  assert.throws(() => new PackageService({ root, hostVersion: '0.1.0-dev' }), /application database/);
});

test('database ownership rejects hard-linked profile files before opening them', (context) => {
  const temporary = mkdtempSync(join(tmpdir(), 'desket-app-link-'));
  context.after(() => {
    assert.equal(dirname(realpathSync(temporary)).toLowerCase(), realpathSync(tmpdir()).toLowerCase());
    rmSync(temporary, { recursive: true, force: true });
  });
  const original = join(temporary, 'original.db');
  const linked = join(temporary, 'desket.db');
  writeFileSync(original, 'unchanged');
  linkSync(original, linked);
  assert.throws(() => createApplicationData({ root: temporary, hostVersion: '0.1.0-dev' }), /pkg-filesystem/);
  assert.equal(readFileSync(original, 'utf8'), 'unchanged');
});

test('service disposal coalesces requests and retries only unfinished steps', async () => {
  const calls: string[] = [];
  let pluginAttempts = 0;
  let memoryAttempts = 0;
  const dispose = createServiceDisposer({
    packageService: {
      close: async () => {
        calls.push('package');
      },
    },
    plugins: {
      dispose: async () => {
        calls.push('plugins');
        if (++pluginAttempts === 1) throw Error('plugin failed');
      },
    },
    settings: {
      _memoryEngine: {
        close: async () => {
          calls.push('memory');
          if (++memoryAttempts === 1) throw Error('memory failed');
        },
      },
    },
    applicationData: {
      close: () => {
        calls.push('database');
      },
    },
  });
  const first = dispose();
  assert.equal(dispose(), first);
  await assert.rejects(first, /plugin failed/);
  assert.deepEqual(calls, ['package', 'plugins']);
  await assert.rejects(dispose(), /memory failed/);
  assert.deepEqual(calls, ['package', 'plugins', 'plugins', 'memory']);
  await dispose();
  await dispose();
  assert.deepEqual(calls, ['package', 'plugins', 'plugins', 'memory', 'memory', 'database']);
});
