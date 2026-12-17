const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ProfileDatabase } = require('../../dist/runtime/platform/profile-database.cjs');
const { PackageRegistryRepository } = require('../../dist/runtime/platform/package-registry-repository.cjs');

function fixture(context) {
  const temp = fs.realpathSync(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'desket-registry-repo-'));
  const database = new ProfileDatabase(path.join(root, 'desket.db'));
  context.after(() => {
    database.close();
    const target = fs.realpathSync(root);
    assert.equal(path.dirname(target).toLowerCase(), temp.toLowerCase());
    assert.ok(path.basename(target).startsWith('desket-registry-repo-'));
    fs.rmSync(target, { recursive: true, force: true });
  });
  return { database, repository: new PackageRegistryRepository(database) };
}

function record(hash) {
  return { contentHash: hash, manifest: { packageType: 'character', packageId: 'example.role', publisherId: 'example.author', version: '1.0.0' },
    index: [], installedAt: '2026-01-01T00:00:00.000Z', locks: [], trust: { status: 'local-unsigned' } };
}

function state(generation, records) {
  return { format: 'pet-package-manager-registry', version: 1, generation, records,
    active: records.length ? { 'character:example.role': records[0].contentHash } : {}, deliveries: [] };
}

test('registry writes roll back activation, records and character references together', context => {
  const { database, repository } = fixture(context), original = record('a'.repeat(64));
  const initial = state(1, [original]);
  repository.write(initial, 'transaction-one');
  database.upsertCharacter({ characterId: 'example.role', packageHash: original.contentHash, name: 'Role', manifest: {} });
  const before = repository.read();
  assert.equal(before.transactionId, 'transaction-one');
  assert.deepEqual(before.state, initial);
  assert.throws(() => repository.write(state(2, [record('b'.repeat(64)), record('c'.repeat(64))]), 'transaction-two'));
  assert.deepEqual(repository.read(), before);
  assert.equal(database.db.query('SELECT package_hash FROM characters WHERE character_id = ?').get('example.role').package_hash, original.contentHash);
  assert.throws(() => repository.write(state(1, []), 'stale-transaction'), { code: 'pkg-revision-conflict' });
  assert.deepEqual(repository.read(), before);
  repository.write(state(2, []), 'transaction-three');
  assert.deepEqual(repository.read().state, state(2, []));
  assert.equal(database.db.query('SELECT package_hash FROM characters WHERE character_id = ?').get('example.role').package_hash, null);
});

test('registry publication participates in the application transaction', context => {
  const { database, repository } = fixture(context);
  assert.throws(() => database.transaction(() => {
    repository.write(state(1, [record('d'.repeat(64))]), 'nested-transaction');
    assert.equal(repository.read().state.generation, 1);
    throw Error('rollback registry');
  }), /rollback registry/);
  assert.equal(repository.read(), null);
  assert.equal(database.db.query('SELECT COUNT(*) AS count FROM package_records').get().count, 0);
});
