// @ts-nocheck
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ProfileDatabase, FORMAT, SCHEMA_VERSION } = require('../../dist/runtime/platform/profile-database.cjs');

test('creates a transactional profile database with role and collection records', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-profile-db-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'profile', 'desket.db');
  const db = new ProfileDatabase(file);
  assert.equal(db.schemaVersion(), SCHEMA_VERSION);
  assert.equal(db.db.query('SELECT value FROM schema_meta WHERE key = ?').get('database.format').value, FORMAT);

  db.transaction(() => {
    db.upsertCollection({ collectionId: 'example.collection', name: '示例集合', manifest: { collectionId: 'example.collection' } });
    db.upsertCharacter({ characterId: 'example.character', name: '示例角色', collectionId: 'example.collection', manifest: { characterId: 'example.character' } });
    db.createProfile({ profileId: 'profile-1', characterId: 'example.character', label: '默认档案' });
  });

  assert.equal(db.db.query('SELECT COUNT(*) AS count FROM collections').get().count, 1);
  assert.equal(db.db.query('SELECT collection_id FROM characters').get().collection_id, 'example.collection');
  assert.equal(db.db.query('SELECT COUNT(*) AS count FROM role_profiles').get().count, 1);
  db.close();
  assert.ok(fs.existsSync(file));
});

test('rolls back a failed transaction', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-profile-db-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = new ProfileDatabase(path.join(root, 'desket.db'));
  assert.throws(() => db.transaction(() => {
    db.upsertCollection({ collectionId: 'example.collection', name: '示例集合', manifest: {} });
    throw Error('synthetic failure');
  }), /synthetic failure/);
  assert.equal(db.db.query('SELECT COUNT(*) AS count FROM collections').get().count, 0);
  db.close();
});
