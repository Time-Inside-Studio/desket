import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getPackageListSelection,
  isActive,
  packageKey,
  runPackageBatch,
  selectPackageRows,
  type PackageRecord,
} from '../src/renderer/main/platform/package-management/inventory.ts';

function packageRecord(
  contentHash: string,
  options: {
    packageType?: string;
    packageId?: string;
    name?: string;
    version?: string;
    activation?: string;
    dependencies?: string[];
  } = {},
): PackageRecord {
  return {
    contentHash,
    activation: options.activation || 'disabled',
    availability: 'available',
    manifest: {
      packageType: options.packageType || 'function-plugin',
      packageId: options.packageId || contentHash,
      name: options.name || contentHash,
      version: options.version || '1.0.0',
      publisherId: 'publisher',
    },
    locks: (options.dependencies || []).map((sha256) => ({ sha256 })),
    inUse: [],
    trust: { status: 'trusted' },
  };
}

test('package rows group by package identity, choose saved or active versions, and filter localized names', () => {
  const oldVersion = packageRecord('character-old', {
    packageType: 'character',
    packageId: 'character',
    name: 'Old',
    version: '1.0.0',
  });
  const activeVersion = packageRecord('character-active', {
    packageType: 'character',
    packageId: 'character',
    name: 'New',
    version: '2.0.0',
    activation: 'running',
  });
  const savedVersion = packageRecord('plugin-saved', {
    packageId: 'plugin',
    name: 'Selected plugin',
    version: '3.0.0',
  });
  const fallbackVersion = packageRecord('plugin-fallback', { packageId: 'plugin', name: 'Fallback plugin' });
  const records = [oldVersion, activeVersion, savedVersion, fallbackVersion];
  const localizedName = (manifest: PackageRecord['manifest']) =>
    manifest.packageId === 'character' ? '月光角色' : manifest.name;
  const { grouped, rows } = selectPackageRows(
    records,
    { 'function-plugin:plugin': 'plugin-saved' },
    '',
    '',
    localizedName,
  );

  assert.equal(grouped.size, 2);
  assert.equal(grouped.get(packageKey(oldVersion))?.length, 2);
  assert.deepEqual(
    rows.map((record) => record.contentHash),
    ['character-active', 'plugin-saved'],
  );
  assert.deepEqual(
    selectPackageRows(records, {}, 'character', ' 月光 ', localizedName).rows.map((record) => record.contentHash),
    ['character-active'],
  );
  assert.deepEqual(
    selectPackageRows(
      records,
      { 'function-plugin:plugin': 'plugin-saved' },
      '',
      '  SELECTED PLUGIN ',
      localizedName,
    ).rows.map((record) => record.contentHash),
    ['plugin-saved'],
  );
});

test('package selection partitions enabled and disabled records by activation state', () => {
  const active = packageRecord('active', { activation: 'active' });
  const running = packageRecord('running', { activation: 'running' });
  const stopped = packageRecord('stopped', { activation: 'stopped' });
  const disabled = packageRecord('disabled');
  const selection = getPackageListSelection(
    [active, running, stopped, disabled],
    [active.contentHash, running.contentHash, stopped.contentHash, disabled.contentHash],
  );

  assert.deepEqual(
    selection.enabled.map((record) => record.contentHash),
    ['active', 'running', 'stopped'],
  );
  assert.deepEqual(
    selection.disabled.map((record) => record.contentHash),
    ['disabled'],
  );
  assert.equal(isActive(stopped), true);
});

test('package activation executes selected dependencies once in dependency order', async () => {
  const dependency = packageRecord('dependency');
  const dependent = packageRecord('dependent', { dependencies: ['dependency'] });
  const calls: string[] = [];
  const activated: string[] = [];
  const removed: string[] = [];
  const failures = await runPackageBatch(
    'activate',
    [dependent, dependency],
    4,
    async (command, record, generation) => {
      calls.push(`${command}:${record.contentHash}:${generation}`);
      return generation + 1;
    },
    (record) => activated.push(record.contentHash),
    (record) => removed.push(record.contentHash),
  );

  assert.deepEqual(calls, ['activate:dependency:4', 'activate:dependent:5']);
  assert.deepEqual(activated, ['dependency', 'dependent']);
  assert.deepEqual(removed, []);
  assert.deepEqual(failures, []);
});

test('failed batch items retain generation while uninstall syncs successful records', async () => {
  const dependent = packageRecord('dependent', { dependencies: ['dependency'] });
  const dependency = packageRecord('dependency');
  const sidePackage = packageRecord('side');
  const calls: string[] = [];
  const removed: string[] = [];
  const failures = await runPackageBatch(
    'uninstall',
    [dependent, dependency, sidePackage],
    7,
    async (command, record, generation) => {
      calls.push(`${command}:${record.contentHash}:${generation}`);
      if (record.contentHash === 'dependent') throw new Error('blocked');
      return generation + 1;
    },
    () => undefined,
    (record) => removed.push(record.contentHash),
  );

  assert.deepEqual(calls, ['uninstall:side:7', 'uninstall:dependent:8', 'uninstall:dependency:8']);
  assert.deepEqual(removed, ['side', 'dependency']);
  assert.deepEqual(failures, ['dependent 1.0.0: blocked']);
});
