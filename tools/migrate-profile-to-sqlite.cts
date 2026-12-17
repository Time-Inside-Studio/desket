// @ts-nocheck
const fs = require('node:fs');
const path = require('node:path');
const { prepareLegacyProfileRoot } = require('../sidecar/profile-root.ts');

const { ProfileRepository } = require('../dist/runtime/platform/profile-repository.cjs');
const { ProfileDatabase } = require('../dist/runtime/platform/profile-database.cjs');
const { SessionStore, MAX_SESSIONS, MEMORY_POLICIES, safeId } = require('../dist/runtime/session-store.cjs');

function readData(file) {
  require('../dist/runtime/platform/package-files.cjs').safe(file, { missing: true });
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error('资料文件类型或大小无效：' + path.basename(file));
  return fs.readFileSync(file, 'utf8');
}

function copyJSON(source, target, name, validate = value => value, serialize = value => value) {
  const raw = readData(path.join(source, name));
  if (raw === null) return null;
  const value = validate(JSON.parse(raw));
  fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true });
  fs.writeFileSync(path.join(target, name), JSON.stringify(serialize(value), null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  return value;
}

function migrateData(source, target) {
  const profiles = new ProfileRepository(source);
  const database = new ProfileDatabase(path.join(target, 'desket.db'));
  const Packs = require('../dist/runtime/character-pack.cjs');
  const Companion = require('../dist/runtime/companion-store.cjs');
  const Worldbook = require('../dist/runtime/worldbook.cjs');
  let migrated = 0;
  let sessions = 0;
  let messages = 0;
  try {
    copyJSON(source, target, 'platform-profiles.json', require('../dist/runtime/platform/profile-repository.cjs').validateIndex);
    const platformSettings = copyJSON(source, target, 'platform-settings.json', value => {
      if (value?.format !== 'pet-platform-settings' || ![1, 2].includes(value.version)) throw Error('平台设置格式无效');
      return value;
    }, value => {
      const { graphProfiles: _graphProfiles, graphRelations: _graphRelations, ...configuration } = value;
      return configuration;
    });
    database.transaction(() => {
      database.replaceGraphProfileOverrides(platformSettings?.graphProfiles?.entries || []);
      database.replaceGraphRelationOverrides(platformSettings?.graphRelations?.entries || []);
      for (const location of profiles.listPrimary()) {
        const { profile, dataRoot } = location;
        const targetRole = Packs.storageRoot(target, profile.characterId);
        const settings = copyJSON(dataRoot, targetRole, 'profile-settings.json', value => {
          if (value?.format !== 'pet-profile-settings' || value.version !== 1 ||
              value.profileId !== profile.profileId || value.characterId !== profile.characterId) throw Error('角色设置身份无效');
          return value;
        }) || {};
        const state = copyJSON(dataRoot, targetRole, 'state.json', value => {
          if (!value?.settings || !Number.isFinite(value.hunger)) throw Error('角色状态格式无效');
          return value;
        }, ({ history: _history, ...state }) => state);
        const characterName = settings.character?.name || settings.name || profile.characterId;
        database.upsertCharacter({
          characterId: profile.characterId,
          name: characterName,
          manifest: settings.presentation || {},
        });
        database.createProfile({
          profileId: profile.profileId,
          characterId: profile.characterId,
          label: settings.label || '默认档案',
        });
        const chat = readSessions(dataRoot, state?.history);
        if (chat) {
          new SessionStore(database, { ...profile, name: characterName }, chat);
          sessions += chat.sessions.length;
          messages += chat.sessions.reduce((total, item) => total + item.rows.length, 0);
        }

        const companionRaw = readData(path.join(dataRoot, 'companion.json'));
        const companion = companionRaw === null ? {} : Companion.validate(JSON.parse(companionRaw));
        copyJSON(dataRoot, targetRole, 'companion.json', Companion.validate, value => ({ ...value, memories: [], events: [] }));
        for (const memory of companion.memories || []) {
          if (!memory?.id || typeof memory.text !== 'string') continue;
          database.upsertMemory({
            memoryId: memory.id,
            profileId: profile.profileId,
            content: memory.text,
            metadata: memory,
            createdAt: Number.isFinite(memory.created) ? memory.created : Date.now(),
            updatedAt: Number.isFinite(memory.updated) ? memory.updated : Date.now(),
          });
        }
        for (const event of companion.events || []) {
          if (!event?.id || typeof event.title !== 'string') continue;
          database.upsertImportantEvent({
            eventId: event.id,
            ownerKind: 'character',
            ownerId: profile.characterId,
            title: event.title,
            occurredAt: event.when || null,
            content: event.content || event.text || '',
            metadata: event,
            updatedAt: Number.isFinite(event.updated) ? event.updated : Date.now(),
          });
        }

        const worldbookRaw = readData(path.join(dataRoot, 'worldbook.json'));
        const worldbook = worldbookRaw === null ? Worldbook.empty(profile.characterId) : Worldbook.validate(JSON.parse(worldbookRaw), profile.characterId);
        database.upsertWorldbookEntry({
          entryId: '__desket_worldbook_meta__',
          ownerKind: 'character',
          ownerId: profile.characterId,
          title: '',
          content: '',
          metadata: { enabled: worldbook.enabled, budget: worldbook.budget },
        });
        for (const entry of worldbook.entries || []) {
          if (!entry?.id || typeof entry.title !== 'string' || typeof entry.content !== 'string') continue;
          database.upsertWorldbookEntry({
            entryId: entry.id,
            ownerKind: 'character',
            ownerId: profile.characterId,
            title: entry.title,
            content: entry.content,
            metadata: entry,
          });
        }
        migrated++;
      }
    });
    const collectionRaw = readData(path.join(source, 'collection-worldbook.json'));
    if (collectionRaw !== null) {
      const Collection = require('../dist/runtime/collection-worldbook-model.cjs');
      const workspace = Collection.validate(JSON.parse(collectionRaw));
      database.transaction(() => database.writeCollectionWorkspace('example-work', workspace));
    }
    return { migrated, sessions, messages, schemaVersion: database.schemaVersion() };
  } finally {
    database.close();
  }
}

function readSessions(source, history) {
  const raw = readData(path.join(source, 'sessions', 'index.json'));
  if (raw === null) {
    if (!Array.isArray(history) || history.length === 0) return null;
    const now = Date.now();
    const rows = history.flatMap((row, index) => ['user', 'assistant'].includes(row?.role) && typeof row.content === 'string'
      ? [{ id: 'migrated-' + index, role: row.role, text: row.content, time: now - (history.length - index) * 1000 }] : []);
    return { activeSessionId: 'default', sessions: [{
      session: { id: 'default', title: '默认会话', automaticTitle: 'default', timelineId: 'default', timelineOrder: null,
        memoryPolicy: 'timeline', pinned: false, archived: false, summary: '', createdAt: now, updatedAt: now },
      rows,
    }] };
  }
  const index = JSON.parse(raw);
  if (index?.format !== 'desket-sessions' || index.version !== 1 || !Array.isArray(index.sessions) ||
      index.sessions.length === 0 || index.sessions.length > MAX_SESSIONS) throw Error('会话索引格式无效');
  const ids = new Set(index.sessions.map(row => row?.id));
  if (ids.size !== index.sessions.length || !ids.has(index.activeSessionId) || ![...ids].every(safeId)) throw Error('会话标识无效');
  const sessions = index.sessions.map(session => {
    if (typeof session.title !== 'string' || !session.title.trim() || !Number.isFinite(session.createdAt) ||
        !Number.isFinite(session.updatedAt)) throw Error('会话资料格式无效');
    const numbered = /^会话 ([1-9][0-9]*)$/.exec(session.title);
    const automatic = session.id === 'default' && session.title === '默认会话' ? 'default' : numbered ? Number(numbered[1]) : null;
    const rawMessages = readData(path.join(source, 'sessions', session.id + '.jsonl'));
    if (rawMessages === null && session.messageCount > 0) throw Error('会话缺少消息文件：' + session.id);
    const rows = (rawMessages ?? '').split('\n').filter(line => line.trim()).map(line => JSON.parse(line));
    return {
      session: {
        ...session,
        automaticTitle: session.automaticTitle === undefined ? automatic : session.automaticTitle,
        timelineId: session.timelineId ?? 'default',
        timelineOrder: session.timelineOrder ?? null,
        memoryPolicy: MEMORY_POLICIES.includes(session.memoryPolicy) ? session.memoryPolicy : 'timeline',
        pinned: session.pinned === true,
        archived: session.archived === true,
        summary: session.summary ?? '',
      },
      rows,
      ...(session.id === index.activeSessionId && Array.isArray(history) ? { contextTexts: activeContext(rows, history) } : {}),
    };
  });
  return { activeSessionId: index.activeSessionId, sessions };
}

function activeContext(rows, history) {
  // Keep the active session's saved context boundary and its separate model input.
  const texts = Array(rows.length).fill(null);
  let current = rows.length - 1;
  for (const item of history.slice(-12).reverse()) {
    const { role, content } = item ?? {};
    if (!['user', 'assistant'].includes(role) || typeof content !== 'string') continue;
    for (let index = current; index >= 0; --index) {
      const row = rows[index];
      const match = row?.text === content || (role === 'user' && typeof row?.text === 'string' &&
        (content.startsWith(row.text + '\n[本轮图片') || row.text.slice(0, 2000) === content));
      if (row?.role !== role || row.incomplete || !match) continue;
      texts[index] = content;
      current = index - 1;
      break;
    }
  }
  return texts;
}

function migrate(source, target) {
  if (!path.isAbsolute(source) || !path.isAbsolute(target)) throw Error('迁移需要使用绝对路径');
  const P = require('../dist/runtime/platform/package-files.cjs');
  source = path.resolve(source);
  target = path.resolve(target);
  P.safe(source, { directory: true });
  P.safe(path.dirname(target), { directory: true });
  if (P.contained(source, target) || P.contained(target, source) || fs.lstatSync(target, { throwIfNoEntry: false })) {
    throw Error('目标须为独立且尚未建立的 v4 资料目录');
  }
  if (readData(path.join(source, 'platform-profiles.json')) === null) throw Error('源资料目录缺少平台档案索引');
  const stage = fs.mkdtempSync(path.join(path.dirname(target), '.desket-v4-migration-'));
  try {
    prepareLegacyProfileRoot(stage);
    const result = migrateData(source, path.join(stage, 'appdata', 'Desket'));
    if (fs.lstatSync(target, { throwIfNoEntry: false })) throw Error('迁移目标已存在');
    fs.renameSync(stage, target);
    return { target, ...result };
  } finally {
    if (fs.existsSync(stage)) P.removeOwned(path.dirname(target), stage);
  }
}

async function migratePackageRegistry(root) {
  if (!path.isAbsolute(root)) throw Error('迁移需要使用绝对路径');
  const P = require('../dist/runtime/platform/package-files.cjs');
  const C = require('../dist/runtime/platform/package-contract.cjs');
  const R = require('../dist/runtime/platform/package-registry.cjs');
  P.safe(root, { directory: true });
  const profileIndex = readData(path.join(root, 'platform-profiles.json'));
  if (profileIndex === null) throw Error('源资料目录缺少平台档案索引');
  require('../dist/runtime/platform/profile-repository.cjs').validateIndex(JSON.parse(profileIndex));
  const file = path.join(root, 'desket.db');
  for (const suffix of ['', '-wal', '-shm', '-journal']) P.safe(file + suffix, { missing: true });
  const database = new ProfileDatabase(file);
  try {
    const snapshot = R.snapshot(root);
    if (snapshot.error) throw Error(snapshot.error);
    const registry = new R.PackageRegistry(root, { ...snapshot.options, database });
    return await registry.mutate(0, async next => {
      const pointer = C.parse(P.read(path.join(registry.root, 'registry.json')));
      if (pointer?.format !== 'pet-package-manager-pointer' ||
          !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(pointer.id) ||
          !/^[0-9a-f]{64}$/.test(pointer.sha256)) throw Error('旧包登记指针格式无效');
      const bytes = P.read(path.join(registry.root, 'generations', pointer.id + '.json'));
      if (C.digest(bytes) !== pointer.sha256) throw Error('旧包登记校验失败');
      const previous = R.validate(C.parse(bytes));
      for (const record of previous.records) await registry.verifyObject(record);
      Object.assign(next, previous, { generation: next.generation });
    });
  } finally {
    database.close();
  }
}

async function main(args) {
  const source = args.find(value => value.startsWith('--source='))?.slice('--source='.length);
  const target = args.find(value => value.startsWith('--target='))?.slice('--target='.length);
  const registryRoot = args.find(value => value.startsWith('--registry-root='))?.slice('--registry-root='.length);
  if (!args.includes('--dev') || process.env.NODE_ENV === 'production') throw Error('资料迁移脚本仅供开发环境使用');
  if (registryRoot) {
    if (source || target) throw Error('包登记迁移独立使用 --registry-root');
    console.log(JSON.stringify(await migratePackageRegistry(registryRoot), null, 2));
    return;
  }
  if (!source || !target) throw Error('用法：bun run migrate:sqlite --source=旧资料目录 --target=新 v4 资料目录');
  console.log(JSON.stringify(migrate(source, target), null, 2));
}

module.exports = { migrate, migratePackageRegistry };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
