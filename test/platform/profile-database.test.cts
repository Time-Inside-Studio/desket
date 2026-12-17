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
  assert.equal(db.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='collection_workspaces'").get().name, 'collection_workspaces');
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

test('stores graph business overrides and collection workspaces in SQLite', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-profile-graph-db-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = new ProfileDatabase(path.join(root, 'desket.db'));
  db.replaceGraphProfileOverrides([{ groupId: 'group', nodeId: 'node', anchor: 'a'.repeat(64), fields: {}, additions: [], changes: [], updatedAt: 1 }]);
  db.replaceGraphRelationOverrides([{ groupId: 'group', a: 'a', b: 'b', anchors: ['a'.repeat(64), 'b'.repeat(64)], label: '关系', attitudes: ['', ''], notes: '', spoiler: false, updatedAt: 2 }]);
  db.writeCollectionWorkspace('group', { format: 'pet-collection-worldbook', version: 1, groupId: 'group', baseVersion: 'base', enabled: true, spoilers: false, displayName: '集合', overrides: [], additions: [] }, 3);
  assert.equal(db.listGraphProfileOverrides()[0].nodeId, 'node');
  assert.equal(db.listGraphRelationOverrides()[0].label, '关系');
  assert.equal(db.readCollectionWorkspace('group').workspace.displayName, '集合');
  db.close();
});

test('stores role memories, events and worldbook entries transactionally', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-profile-role-data-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = new ProfileDatabase(path.join(root, 'desket.db'));
  db.upsertCharacter({ characterId: 'character-1', name: '角色', manifest: {} });
  db.createProfile({ profileId: 'profile-1', characterId: 'character-1', label: '默认档案' });
  db.transaction(() => {
    db.replaceMemories('profile-1', [{ id: 'memory-1', text: '用户喜欢茶', fingerprint: 'fingerprint', created: 1, updated: 2, pinned: true }]);
    db.replaceImportantEvents('character', 'character-1', [{ id: 'event-1', title: '初次见面', when: '2026-01-01T12:00', enabled: true }]);
    db.replaceWorldbookEntries('character', 'character-1', [{ id: 'entry-1', title: '背景', content: '资料', enabled: true }]);
  });
  assert.equal(db.listMemories('profile-1')[0].text, '用户喜欢茶');
  assert.equal(db.listImportantEvents('character', 'character-1')[0].title, '初次见面');
  assert.equal(db.listWorldbookEntries('character', 'character-1')[0].content, '资料');
  assert.throws(() => db.transaction(() => {
    db.replaceMemories('profile-1', [{ id: 'memory-2', text: '临时写入' }]);
    throw Error('synthetic role data failure');
  }), /synthetic role data failure/);
  assert.equal(db.listMemories('profile-1')[0].id, 'memory-1');
  db.close();
});

test('upgrades populated v1 chat tables while preserving the profile and message order', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-profile-upgrade-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'desket.db');
  const { Database } = require('bun:sqlite');
  const previous = new Database(file);
  try {
    previous.run(`
      CREATE TABLE schema_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta VALUES ('schema.version', '1');
      CREATE TABLE package_records(content_hash TEXT PRIMARY KEY, package_type TEXT NOT NULL, package_id TEXT NOT NULL,
        publisher_id TEXT NOT NULL, version TEXT NOT NULL, manifest_json TEXT NOT NULL, index_json TEXT NOT NULL,
        installed_at TEXT NOT NULL, UNIQUE(package_type, package_id, publisher_id, version));
      CREATE TABLE package_activation(package_type TEXT NOT NULL, package_id TEXT NOT NULL,
        content_hash TEXT NOT NULL REFERENCES package_records(content_hash), activated_at TEXT NOT NULL,
        PRIMARY KEY(package_type, package_id));
      CREATE TABLE collections(collection_id TEXT PRIMARY KEY, package_hash TEXT REFERENCES package_records(content_hash));
      CREATE TABLE characters(character_id TEXT PRIMARY KEY, package_hash TEXT REFERENCES package_records(content_hash));
      CREATE TABLE role_profiles(profile_id TEXT PRIMARY KEY);
      INSERT INTO role_profiles VALUES ('previous');
      CREATE TABLE sessions(session_id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES role_profiles(profile_id),
        title TEXT NOT NULL, summary TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE messages(message_id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(session_id),
        role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE INDEX idx_sessions_profile ON sessions(profile_id, updated_at DESC);
      CREATE INDEX idx_messages_session ON messages(session_id, created_at);
      INSERT INTO sessions VALUES ('default', 'previous', '旧会话', '旧摘要', 1, 4);
      INSERT INTO messages VALUES ('second', 'default', 'assistant', '回复', 3), ('first', 'default', 'user', '问题', 2);
      INSERT INTO package_records VALUES ('old-mirror', 'collection', 'test.collection', 'test.author', '1.0.0', '{}', '[]', '');
      INSERT INTO package_activation VALUES ('collection', 'test.collection', 'old-mirror', '');
      INSERT INTO collections VALUES ('test.collection', 'old-mirror');
    `);
  } finally { previous.close(); }

  const database = new ProfileDatabase(file);
  try {
    const { SessionStore } = require('../../dist/runtime/session-store.cjs');
    const store = new SessionStore(database, { profileId: 'previous' });
    assert.equal(database.schemaVersion(), SCHEMA_VERSION);
    assert.equal(store.active().summary, '旧摘要');
    assert.deepEqual(store.readMessages().map(row => row.id), ['first', 'second']);
    assert.equal(new (require('../../dist/runtime/platform/package-registry-repository.cjs').PackageRegistryRepository)(database).read(), null);
    assert.equal(database.db.query('SELECT COUNT(*) AS count FROM package_records').get().count, 0);
    assert.equal(database.db.query('SELECT package_hash FROM collections').get().package_hash, null);
    assert.deepEqual(database.db.query('PRAGMA foreign_key_check').all(), []);
  } finally { database.close(); }
});

test('migrates role settings, memories, events and worldbook entries', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-profile-migrate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'old');
  const target = path.join(root, 'v4');
  fs.mkdirSync(source);
  const profileId = '00000000-0000-4000-8000-000000000001';
  fs.writeFileSync(path.join(source, 'platform-profiles.json'), JSON.stringify({
    format: 'pet-platform-profiles', schemaVersion: 1, profiles: [{
      schemaVersion: 1, profileId, characterId: 'example.character', storage: 'legacy-primary',
    }],
  }));
  const dataRoot = path.join(source, 'characters', 'example.character');
  fs.mkdirSync(dataRoot, { recursive: true });
  const Companion = require('../../dist/runtime/companion-store.cjs');
  const Worldbook = require('../../dist/runtime/worldbook.cjs');
  const { SessionStore } = require('../../dist/runtime/session-store.cjs');
  const companion = Companion.defaults();
  Companion.putMemory(companion, { text: '用户喜欢茶' }, 1);
  companion.events.push(require('../../dist/runtime/important-events.cjs').event({ title: '初次见面', when: '2026-01-01T12:00' }));
  fs.writeFileSync(path.join(dataRoot, 'companion.json'), JSON.stringify(companion));
  const book = Worldbook.empty('example.character');
  book.entries.push({ id: 'entry-1', title: '背景', content: '资料', enabled: true, always: true, keywords: [], priority: 0 });
  fs.writeFileSync(path.join(dataRoot, 'worldbook.json'), JSON.stringify(book));
  const sessions = path.join(dataRoot, 'sessions');
  fs.mkdirSync(sessions);
  fs.writeFileSync(path.join(sessions, 'index.json'), JSON.stringify({
    format: 'desket-sessions', version: 1, activeSessionId: 'festival',
    sessions: [
      { id: 'festival', title: '祭典', timelineId: 'event', timelineOrder: 5, memoryPolicy: 'isolated',
        pinned: true, createdAt: 100, updatedAt: 200, summary: '旧摘要' },
      { id: 'default', title: '默认会话', createdAt: 1, updatedAt: 1 },
    ],
  }), 'utf8');
  const rows = [
    { id: 'u1', role: 'user', text: '已有消息', time: 50 },
    { id: 'a1', role: 'assistant', text: '已有回复', time: 40, presentation: [{ text: '已有回复' }] },
  ];
  fs.writeFileSync(path.join(sessions, 'festival.jsonl'), rows.map(row => JSON.stringify(row)).join('\n'), 'utf8');
  fs.writeFileSync(path.join(dataRoot, 'state.json'), JSON.stringify({
    settings: {}, hunger: 76, history: [{ role: 'user', content: '旧上下文缓存' }],
  }), 'utf8');
  const result = migrate(source, target);
  assert.equal(result.migrated, 1);
  assert.equal(result.sessions, 2);
  assert.equal(result.messages, 2);
  const appData = path.join(target, 'appdata', 'Desket');
  const db = new ProfileDatabase(path.join(appData, 'desket.db'));
  try {
    assert.equal(db.db.query('SELECT COUNT(*) AS count FROM memories').get().count, 1);
    assert.equal(db.db.query('SELECT COUNT(*) AS count FROM important_events').get().count, 1);
    assert.equal(db.db.query('SELECT COUNT(*) AS count FROM worldbook_entries').get().count, 2);
    assert.equal(db.db.query("SELECT COUNT(*) AS count FROM worldbook_entries WHERE entry_id = '__desket_worldbook_meta__'").get().count, 1);
    const chat = new SessionStore(db, { profileId, characterId: 'example.character' });
    assert.deepEqual(chat.readMessages(), rows);
    assert.deepEqual(chat.list().sessions.map(session => session.id), ['festival', 'default']);
    assert.equal(chat.active().summary, '旧摘要');
    assert.equal(chat.active().timelineOrder, 5);
    assert.equal(chat.active().memoryPolicy, 'isolated');
    assert.deepEqual(chat.historyForContext(), []);
  } finally {
    db.close();
  }
  assert.equal(fs.readFileSync(path.join(target, 'desket-profile-version'), 'utf8'), '4\n');
  assert.equal(fs.existsSync(path.join(appData, 'characters/example.character/sessions')), false);
  assert.equal(fs.existsSync(path.join(appData, 'characters/example.character/worldbook.json')), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(appData, 'characters/example.character/state.json'), 'utf8')).history, undefined);
  assert.match(fs.readFileSync(path.join(sessions, 'festival.jsonl'), 'utf8'), /已有消息/);
  assert.throws(() => migrate(source, target), /目标须/);
  const corruptTarget = path.join(root, 'corrupt');
  fs.appendFileSync(path.join(sessions, 'festival.jsonl'), '\n{malformed', 'utf8');
  assert.throws(() => migrate(source, corruptTarget));
  assert.equal(fs.existsSync(corruptTarget), false);
  assert.equal(fs.existsSync(path.join(source, 'desket.db')), false);
});
