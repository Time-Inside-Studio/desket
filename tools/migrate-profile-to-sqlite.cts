// @ts-nocheck
const fs = require('node:fs');
const path = require('node:path');
const { prepareProfileRoot } = require('../sidecar/profile-root.ts');

const { ProfileRepository } = require('../dist/runtime/platform/profile-repository.cjs');
const { ProfileDatabase } = require('../dist/runtime/platform/profile-database.cjs');

function readData(file) {
  require('../dist/runtime/platform/package-files.cjs').safe(file, { missing: true });
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error('资料文件类型或大小无效：' + path.basename(file));
  return fs.readFileSync(file, 'utf8');
}

function copyJSON(source, target, name, validate = value => value) {
  const raw = readData(path.join(source, name));
  if (raw === null) return null;
  const value = validate(JSON.parse(raw));
  fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true });
  fs.writeFileSync(path.join(target, name), JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  return value;
}

function migrateData(source, target) {
  const profiles = new ProfileRepository(source);
  const database = new ProfileDatabase(path.join(target, 'desket.db'));
  const Packs = require('../dist/runtime/character-pack.cjs');
  const Companion = require('../dist/runtime/companion-store.cjs');
  const Worldbook = require('../dist/runtime/worldbook.cjs');
  let migrated = 0;
  try {
    copyJSON(source, target, 'platform-profiles.json', require('../dist/runtime/platform/profile-repository.cjs').validateIndex);
    copyJSON(source, target, 'platform-settings.json', value => {
      if (value?.format !== 'pet-platform-settings' || ![1, 2].includes(value.version)) throw Error('平台设置格式无效');
      return value;
    });
    database.transaction(() => {
      for (const location of profiles.listPrimary()) {
        const { profile, dataRoot } = location;
        const targetRole = Packs.storageRoot(target, profile.characterId);
        const settings = copyJSON(dataRoot, targetRole, 'profile-settings.json', value => {
          if (value?.format !== 'pet-profile-settings' || value.version !== 1 ||
              value.profileId !== profile.profileId || value.characterId !== profile.characterId) throw Error('角色设置身份无效');
          return value;
        }) || {};
        copyJSON(dataRoot, targetRole, 'state.json', value => {
          if (!value?.settings || !Number.isFinite(value.hunger)) throw Error('角色状态格式无效');
          return value;
        });
        copySessions(dataRoot, targetRole);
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
          settings,
        });

        const companion = copyJSON(dataRoot, targetRole, 'companion.json', Companion.validate) || {};
        for (const memory of companion.memories || []) {
          if (!memory?.id || typeof memory.text !== 'string') continue;
          database.upsertMemory({
            memoryId: `${profile.profileId}:${memory.id}`,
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
            eventId: `${profile.profileId}:${event.id}`,
            ownerKind: 'profile',
            ownerId: profile.profileId,
            title: event.title,
            occurredAt: event.when || null,
            content: event.content || event.text || '',
            metadata: event,
            updatedAt: Number.isFinite(event.updated) ? event.updated : Date.now(),
          });
        }

        const worldbook = copyJSON(dataRoot, targetRole, 'worldbook.json', value => Worldbook.validate(value, profile.characterId)) || {};
        for (const entry of worldbook.entries || []) {
          if (!entry?.id || typeof entry.title !== 'string' || typeof entry.content !== 'string') continue;
          database.upsertWorldbookEntry({
            entryId: `profile:${profile.profileId}:${entry.id}`,
            ownerKind: 'profile',
            ownerId: profile.profileId,
            title: entry.title,
            content: entry.content,
            metadata: entry,
          });
        }
        migrated++;
      }
    });
    return { migrated, schemaVersion: database.schemaVersion() };
  } finally {
    database.close();
  }
}

function copySessions(source, target) {
  const index = copyJSON(source, target, 'sessions/index.json', value => {
    if (value?.format !== 'desket-sessions' || value.version !== 1 || !Array.isArray(value.sessions) || value.sessions.length > 200) {
      throw Error('会话索引格式无效');
    }
    const ids = new Set(value.sessions.map(row => row?.id));
    if (ids.size !== value.sessions.length || !ids.has(value.activeSessionId) ||
        [...ids].some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id))) throw Error('会话标识无效');
    return value;
  });
  for (const session of index?.sessions || []) {
    const file = 'sessions/' + session.id + '.jsonl';
    const raw = readData(path.join(source, file));
    if (raw === null) continue;
    for (const line of raw.split('\n')) if (line.trim()) JSON.parse(line);
    fs.writeFileSync(path.join(target, file), raw, { encoding: 'utf8', flag: 'wx' });
  }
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
    prepareProfileRoot(stage);
    const result = migrateData(source, path.join(stage, 'appdata', 'Desket'));
    if (fs.lstatSync(target, { throwIfNoEntry: false })) throw Error('迁移目标已存在');
    fs.renameSync(stage, target);
    return { target, ...result };
  } finally {
    if (fs.existsSync(stage)) P.removeOwned(path.dirname(target), stage);
  }
}

function main(args) {
  const source = args.find(value => value.startsWith('--source='))?.slice('--source='.length);
  const target = args.find(value => value.startsWith('--target='))?.slice('--target='.length);
  if (!args.includes('--dev') || process.env.NODE_ENV === 'production') throw Error('资料迁移脚本仅供开发环境使用');
  if (!source || !target) throw Error('用法：bun run migrate:sqlite --source=旧资料目录 --target=新 v4 资料目录');
  console.log(JSON.stringify(migrate(source, target), null, 2));
}

module.exports = { migrate };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
