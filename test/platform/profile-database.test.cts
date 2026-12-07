// @ts-nocheck
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ProfileDatabase, FORMAT, SCHEMA_VERSION } = require('../../dist/runtime/platform/profile-database.cjs');
const { migrate } = require('../../tools/migrate-profile-to-sqlite.cts');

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

test('migrates role settings, memories, events and worldbook entries', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-profile-migrate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'platform-profiles.json'), JSON.stringify({
    format: 'pet-platform-profiles', schemaVersion: 1, profiles: [{
      schemaVersion: 1, profileId: '00000000-0000-4000-8000-000000000001', characterId: 'example.character', storage: 'legacy-primary',
    }],
  }));
  const dataRoot = path.join(root, 'characters', 'example.character');
  fs.mkdirSync(dataRoot, { recursive: true });
  fs.writeFileSync(path.join(dataRoot, 'profile-settings.json'), JSON.stringify({ name: '示例角色', label: '默认档案' }));
  fs.writeFileSync(path.join(dataRoot, 'companion.json'), JSON.stringify({
    memories: [{ id: 'memory-1', text: '用户喜欢茶', created: 1, updated: 2 }],
    events: [{ id: 'event-1', title: '初次见面', when: '2026-01-01', text: '事件内容' }],
  }));
  fs.writeFileSync(path.join(dataRoot, 'worldbook.json'), JSON.stringify({ entries: [{ id: 'entry-1', title: '背景', content: '资料' }] }));
  const result = migrate(root);
  assert.equal(result.migrated, 1);
  const db = new ProfileDatabase(path.join(root, 'desket.db'));
  assert.equal(db.db.query('SELECT COUNT(*) AS count FROM memories').get().count, 1);
  assert.equal(db.db.query('SELECT COUNT(*) AS count FROM important_events').get().count, 1);
  assert.equal(db.db.query('SELECT COUNT(*) AS count FROM worldbook_entries').get().count, 1);
  db.close();
});
