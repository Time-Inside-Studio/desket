// @ts-nocheck
const fs = require('node:fs');
const path = require('node:path');
const { Database } = require('bun:sqlite');

const FORMAT = 'desket-profile-database';
const SCHEMA_VERSION = 4;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS schema_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS package_records (
    content_hash TEXT PRIMARY KEY,
    package_type TEXT NOT NULL,
    package_id TEXT NOT NULL,
    publisher_id TEXT NOT NULL,
    version TEXT NOT NULL,
    manifest_json TEXT NOT NULL,
    index_json TEXT NOT NULL,
    installed_at TEXT NOT NULL,
    UNIQUE(package_type, package_id, publisher_id, version)
  )`,
  `CREATE TABLE IF NOT EXISTS package_activation (
    package_type TEXT NOT NULL,
    package_id TEXT NOT NULL,
    content_hash TEXT NOT NULL REFERENCES package_records(content_hash),
    activated_at TEXT NOT NULL,
    PRIMARY KEY(package_type, package_id)
  )`,
  `CREATE TABLE IF NOT EXISTS collections (
    collection_id TEXT PRIMARY KEY,
    package_hash TEXT REFERENCES package_records(content_hash),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    manifest_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS characters (
    character_id TEXT PRIMARY KEY,
    package_hash TEXT REFERENCES package_records(content_hash),
    name TEXT NOT NULL,
    collection_id TEXT REFERENCES collections(collection_id),
    manifest_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS role_profiles (
    profile_id TEXT PRIMARY KEY,
    character_id TEXT NOT NULL REFERENCES characters(character_id),
    label TEXT NOT NULL,
    settings_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES role_profiles(profile_id),
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    message_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(session_id),
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS memories (
    memory_id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES role_profiles(profile_id),
    content TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS worldbook_entries (
    entry_id TEXT PRIMARY KEY,
    owner_kind TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS important_events (
    event_id TEXT PRIMARY KEY,
    owner_kind TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    title TEXT NOT NULL,
    occurred_at TEXT,
    content TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS graph_profile_overrides (
    group_id TEXT NOT NULL,
    node_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(group_id, node_id)
  )`,
  `CREATE TABLE IF NOT EXISTS graph_relation_overrides (
    group_id TEXT NOT NULL,
    endpoint_a TEXT NOT NULL,
    endpoint_b TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(group_id, endpoint_a, endpoint_b)
  )`,
  `CREATE TABLE IF NOT EXISTS collection_workspaces (
    collection_id TEXT PRIMARY KEY,
    workspace_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_characters_collection ON characters(collection_id)',
  'CREATE INDEX IF NOT EXISTS idx_profiles_character ON role_profiles(character_id)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_profile ON sessions(profile_id, updated_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_memories_profile ON memories(profile_id, updated_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_worldbook_owner ON worldbook_entries(owner_kind, owner_id)',
  'CREATE INDEX IF NOT EXISTS idx_events_owner ON important_events(owner_kind, owner_id, occurred_at)',
  'CREATE INDEX IF NOT EXISTS idx_graph_profile_group ON graph_profile_overrides(group_id)',
  'CREATE INDEX IF NOT EXISTS idx_graph_relation_group ON graph_relation_overrides(group_id)',
];

function json(value) {
  return JSON.stringify(value ?? {});
}

class ProfileDatabase {
  constructor(file, { readonly = false } = {}) {
    this.file = path.resolve(file);
    this.readonly = readonly;
    if (!readonly) fs.mkdirSync(path.dirname(this.file), { recursive: true });
    this.db = Database.open(this.file, { readonly });
    try {
      this.db.run('PRAGMA busy_timeout = 5000');
      if (readonly) {
        if (this.schemaVersion() !== SCHEMA_VERSION) throw Error('Unsupported Desket database schema');
        return;
      }
      this.db.run('PRAGMA foreign_keys = ON');
      this.db.run('PRAGMA journal_mode = WAL');
      this.migrate();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  migrate() {
    const apply = this.db.transaction(() => {
      this.db.run(SCHEMA[0]);
      const row = this.db.query('SELECT value FROM schema_meta WHERE key = ?').get('schema.version');
      const version = row ? Number(row.value) : 0;
      if (!Number.isInteger(version) || version < 0 || version > SCHEMA_VERSION) throw Error('Unsupported Desket database schema');
      if (version === 0) for (const statement of SCHEMA.slice(1)) this.db.run(statement);
      if (version < 2) this.db.run(require('./profile-schema-v2.cjs'));
      if (version > 0 && version < 3) this.db.run(require('./profile-schema-v3.cjs'));
      if (version < 4) this.db.run(require('./profile-schema-v4.cjs'));
      if (version < SCHEMA_VERSION) {
        const write = this.db.query('INSERT OR REPLACE INTO schema_meta(key, value) VALUES (?, ?)');
        write.run('schema.version', String(SCHEMA_VERSION));
        write.run('database.format', FORMAT);
      }
    });
    apply.immediate();
  }

  transaction(callback) {
    return this.db.transaction(callback)();
  }

  schemaVersion() {
    const row = this.db.query('SELECT value FROM schema_meta WHERE key = ?').get('schema.version');
    return Number(row?.value || 0);
  }

  upsertCollection({ collectionId, packageHash = null, name, description = '', manifest, updatedAt = Date.now() }) {
    this.db.query(`INSERT INTO collections(collection_id, package_hash, name, description, manifest_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(collection_id) DO UPDATE SET package_hash=excluded.package_hash, name=excluded.name,
      description=excluded.description, manifest_json=excluded.manifest_json, updated_at=excluded.updated_at`)
      .run(collectionId, packageHash, name, description, json(manifest), updatedAt);
  }

  upsertCharacter({ characterId, packageHash = null, name, collectionId = null, manifest, updatedAt = Date.now() }) {
    this.db.query(`INSERT INTO characters(character_id, package_hash, name, collection_id, manifest_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(character_id) DO UPDATE SET package_hash=excluded.package_hash, name=excluded.name,
      collection_id=excluded.collection_id, manifest_json=excluded.manifest_json, updated_at=excluded.updated_at`)
      .run(characterId, packageHash, name, collectionId, json(manifest), updatedAt);
  }

  createProfile({ profileId, characterId, label, settings = {}, now = Date.now() }) {
    this.db.query(`INSERT INTO role_profiles(profile_id, character_id, label, settings_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(profile_id) DO UPDATE SET character_id=excluded.character_id, label=excluded.label,
      settings_json=excluded.settings_json, updated_at=excluded.updated_at`)
      .run(profileId, characterId, label, json(settings), now, now);
  }

  ensureChatProfile({ profileId, characterId, name }) {
    this.db.query(`INSERT INTO characters(character_id, name, manifest_json, updated_at)
      VALUES (?, ?, '{}', ?) ON CONFLICT(character_id) DO NOTHING`).run(characterId, name, Date.now());
    this.db.query(`INSERT INTO role_profiles(profile_id, character_id, label, settings_json, created_at, updated_at)
      VALUES (?, ?, ?, '{}', ?, ?) ON CONFLICT(profile_id) DO NOTHING`).run(profileId, characterId, '默认档案', Date.now(), Date.now());
    const row = this.db.query('SELECT character_id FROM role_profiles WHERE profile_id = ?').get(profileId);
    if (row?.character_id !== characterId) throw Error('聊天档案的角色身份不匹配。');
  }

  upsertMemory({ memoryId, profileId, content, metadata = {}, createdAt = Date.now(), updatedAt = createdAt }) {
    this.db.query(`INSERT INTO memories(memory_id, profile_id, content, metadata_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(memory_id) DO UPDATE SET profile_id=excluded.profile_id, content=excluded.content,
      metadata_json=excluded.metadata_json, updated_at=excluded.updated_at`)
      .run(memoryId, profileId, content, json(metadata), createdAt, updatedAt);
  }

  listMemories(profileId) {
    return this.db.query(`SELECT memory_id, profile_id, content, metadata_json, created_at, updated_at
      FROM memories WHERE profile_id = ? ORDER BY created_at, memory_id`).all(profileId).map(row => ({
      ...JSON.parse(row.metadata_json || '{}'),
      id: row.memory_id,
      text: row.content,
      created: row.created_at,
      updated: row.updated_at,
    }));
  }

  replaceMemories(profileId, memories) {
    this.db.query('DELETE FROM memories WHERE profile_id = ?').run(profileId);
    for (const memory of memories || []) {
      const { id, text, created, updated, ...metadata } = memory;
      this.upsertMemory({
        memoryId: id,
        profileId,
        content: text,
        metadata,
        createdAt: Number.isFinite(created) ? created : Date.now(),
        updatedAt: Number.isFinite(updated) ? updated : Date.now(),
      });
    }
  }

  listWorldbookEntries(ownerKind, ownerId) {
    return this.db.query(`SELECT entry_id, title, content, metadata_json, updated_at
      FROM worldbook_entries WHERE owner_kind = ? AND owner_id = ? ORDER BY updated_at, entry_id`).all(ownerKind, ownerId).map(row => ({
      ...JSON.parse(row.metadata_json || '{}'),
      id: row.entry_id,
      title: row.title,
      content: row.content,
      updatedAt: row.updated_at,
    }));
  }

  replaceWorldbookEntries(ownerKind, ownerId, entries) {
    this.db.query('DELETE FROM worldbook_entries WHERE owner_kind = ? AND owner_id = ?').run(ownerKind, ownerId);
    for (const entry of entries || []) {
      const { id, title, content, updatedAt, ...metadata } = entry;
      this.upsertWorldbookEntry({
        entryId: id,
        ownerKind,
        ownerId,
        title,
        content,
        metadata,
        updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
      });
    }
  }

  upsertWorldbookEntry({ entryId, ownerKind, ownerId, title, content, metadata = {}, updatedAt = Date.now() }) {
    this.db.query(`INSERT INTO worldbook_entries(entry_id, owner_kind, owner_id, title, content, metadata_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(entry_id) DO UPDATE SET owner_kind=excluded.owner_kind, owner_id=excluded.owner_id,
      title=excluded.title, content=excluded.content, metadata_json=excluded.metadata_json, updated_at=excluded.updated_at`)
      .run(entryId, ownerKind, ownerId, title, content, json(metadata), updatedAt);
  }

  upsertImportantEvent({ eventId, ownerKind, ownerId, title, occurredAt = null, content, metadata = {}, updatedAt = Date.now() }) {
    this.db.query(`INSERT INTO important_events(event_id, owner_kind, owner_id, title, occurred_at, content, metadata_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(event_id) DO UPDATE SET owner_kind=excluded.owner_kind, owner_id=excluded.owner_id,
      title=excluded.title, occurred_at=excluded.occurred_at, content=excluded.content,
      metadata_json=excluded.metadata_json, updated_at=excluded.updated_at`)
      .run(eventId, ownerKind, ownerId, title, occurredAt, content, json(metadata), updatedAt);
  }

  listImportantEvents(ownerKind, ownerId) {
    return this.db.query(`SELECT event_id, title, occurred_at, content, metadata_json, updated_at
      FROM important_events WHERE owner_kind = ? AND owner_id = ? ORDER BY updated_at, event_id`).all(ownerKind, ownerId).map(row => ({
      ...JSON.parse(row.metadata_json || '{}'),
      id: row.event_id,
      title: row.title,
      when: row.occurred_at,
      content: row.content,
      updatedAt: row.updated_at,
    }));
  }

  replaceImportantEvents(ownerKind, ownerId, events) {
    this.db.query('DELETE FROM important_events WHERE owner_kind = ? AND owner_id = ?').run(ownerKind, ownerId);
    for (const event of events || []) {
      const { id, title, when, content = '', updatedAt, ...metadata } = event;
      this.upsertImportantEvent({
        eventId: id,
        ownerKind,
        ownerId,
        title,
        occurredAt: when || null,
        content,
        metadata,
        updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
      });
    }
  }

  listGraphProfileOverrides() {
    return this.db.query('SELECT payload_json FROM graph_profile_overrides ORDER BY group_id, node_id').all()
      .map(row => JSON.parse(row.payload_json));
  }

  replaceGraphProfileOverrides(entries) {
    this.db.run('DELETE FROM graph_profile_overrides');
    for (const entry of entries || []) this.db.query(`INSERT INTO graph_profile_overrides(group_id, node_id, payload_json, updated_at)
      VALUES (?, ?, ?, ?)`).run(entry.groupId, entry.nodeId, json(entry), Number.isFinite(entry.updatedAt) ? entry.updatedAt : Date.now());
  }

  listGraphRelationOverrides() {
    return this.db.query('SELECT payload_json FROM graph_relation_overrides ORDER BY group_id, endpoint_a, endpoint_b').all()
      .map(row => JSON.parse(row.payload_json));
  }

  replaceGraphRelationOverrides(entries) {
    this.db.run('DELETE FROM graph_relation_overrides');
    for (const entry of entries || []) {
      const [endpointA, endpointB] = [entry.a, entry.b].sort();
      this.db.query(`INSERT INTO graph_relation_overrides(group_id, endpoint_a, endpoint_b, payload_json, updated_at)
        VALUES (?, ?, ?, ?, ?)`).run(entry.groupId, endpointA, endpointB, json(entry), Number.isFinite(entry.updatedAt) ? entry.updatedAt : Date.now());
    }
  }

  readCollectionWorkspace(collectionId) {
    const row = this.db.query('SELECT workspace_json, updated_at FROM collection_workspaces WHERE collection_id = ?').get(collectionId);
    return row ? { workspace: JSON.parse(row.workspace_json), updatedAt: row.updated_at } : null;
  }

  writeCollectionWorkspace(collectionId, workspace, updatedAt = Date.now()) {
    this.db.query(`INSERT INTO collection_workspaces(collection_id, workspace_json, updated_at)
      VALUES (?, ?, ?) ON CONFLICT(collection_id) DO UPDATE SET workspace_json=excluded.workspace_json, updated_at=excluded.updated_at`)
      .run(collectionId, json(workspace), updatedAt);
  }

  readPackageRegistry() {
    return this.transaction(() => {
      const head = this.db.query('SELECT generation, transaction_id, metadata_json FROM package_registry WHERE singleton = 1').get();
      if (!head) return null;
      const records = this.db.query(`SELECT content_hash, manifest_json, index_json, installed_at, registry_json
        FROM package_records ORDER BY registry_order`).all().map(row => ({
        ...JSON.parse(row.registry_json),
        contentHash: row.content_hash,
        manifest: JSON.parse(row.manifest_json),
        index: JSON.parse(row.index_json),
        installedAt: row.installed_at,
      }));
      const active = Object.fromEntries(this.db.query('SELECT package_type, package_id, content_hash FROM package_activation').all()
        .map(row => [row.package_type + ':' + row.package_id, row.content_hash]));
      return { transactionId: head.transaction_id, state: { ...JSON.parse(head.metadata_json), generation: head.generation, records, active } };
    });
  }

  writePackageRegistry(state, transactionId) {
    return this.db.transaction(() => {
      const { generation, records, active, ...metadata } = state;
      const head = this.db.query('SELECT generation FROM package_registry WHERE singleton = 1').get();
      if (generation !== (head?.generation ?? 0) + 1) throw require('./package-contract.cjs').fault('pkg-revision-conflict');

      this.db.run('DELETE FROM package_activation');
      const hashes = new Set(records.map(record => record.contentHash));
      for (const { content_hash: hash } of this.db.query('SELECT content_hash FROM package_records').all()) {
        if (hashes.has(hash)) continue;
        this.db.query('UPDATE collections SET package_hash = NULL WHERE package_hash = ?').run(hash);
        this.db.query('UPDATE characters SET package_hash = NULL WHERE package_hash = ?').run(hash);
        this.db.query('DELETE FROM package_records WHERE content_hash = ?').run(hash);
      }
      const saveRecord = this.db.query(`INSERT INTO package_records(content_hash, package_type, package_id, publisher_id,
        version, manifest_json, index_json, installed_at, registry_json, registry_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(content_hash) DO UPDATE SET manifest_json=excluded.manifest_json, index_json=excluded.index_json,
        installed_at=excluded.installed_at, registry_json=excluded.registry_json, registry_order=excluded.registry_order`);
      const activate = this.db.query(`INSERT INTO package_activation(package_type, package_id, content_hash, activated_at)
        VALUES (?, ?, ?, ?)`);
      for (const [position, record] of records.entries()) {
        const { contentHash, manifest, index, installedAt, ...details } = record;
        const { packageType, packageId, publisherId, version } = manifest;
        saveRecord.run(contentHash, packageType, packageId, publisherId, version, json(manifest), json(index),
          installedAt, json(details), position);
        if (active[packageType + ':' + packageId] === contentHash) activate.run(packageType, packageId, contentHash, new Date().toISOString());
      }
      this.db.query(`INSERT INTO package_registry(singleton, generation, transaction_id, metadata_json) VALUES (1, ?, ?, ?)
        ON CONFLICT(singleton) DO UPDATE SET generation=excluded.generation, transaction_id=excluded.transaction_id,
        metadata_json=excluded.metadata_json`).run(generation, transactionId, json(metadata));
    }).immediate();
  }

  close() {
    try {
      if (!this.readonly) this.db.run('PRAGMA wal_checkpoint(TRUNCATE)');
    } finally {
      this.db.close();
    }
  }
}

module.exports = { FORMAT, SCHEMA_VERSION, ProfileDatabase };
