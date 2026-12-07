// @ts-nocheck
const fs = require('node:fs');
const path = require('node:path');

const { ProfileRepository } = require('../dist/runtime/platform/profile-repository.cjs');
const { ProfileDatabase } = require('../dist/runtime/platform/profile-database.cjs');

function readJSON(file) {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function migrate(root) {
  root = path.resolve(root);
  const profiles = new ProfileRepository(root);
  const database = new ProfileDatabase(path.join(root, 'desket.db'));
  let migrated = 0;
  try {
    database.transaction(() => {
      for (const location of profiles.listPrimary()) {
        const { profile, dataRoot } = location;
        const settingsFile = path.join(dataRoot, 'profile-settings.json');
        const settings = readJSON(settingsFile) || {};
        const characterName = settings.character?.name || settings.name || profile.characterId;
        database.upsertCharacter({
          characterId: profile.characterId,
          name: characterName,
          collectionId: settings.collectionId || null,
          manifest: settings.presentation || {},
        });
        database.createProfile({
          profileId: profile.profileId,
          characterId: profile.characterId,
          label: settings.label || '默认档案',
          settings,
        });

        const companion = readJSON(path.join(dataRoot, 'companion.json')) || {};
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
            ownerKind: 'profile',
            ownerId: profile.profileId,
            title: event.title,
            occurredAt: event.when || null,
            content: event.content || event.text || '',
            metadata: event,
            updatedAt: Number.isFinite(event.updated) ? event.updated : Date.now(),
          });
        }

        const worldbook = readJSON(path.join(dataRoot, 'worldbook.json')) || {};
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
    return { root, migrated, schemaVersion: database.schemaVersion() };
  } finally {
    database.close();
  }
}

function main(args) {
  const root = args.find((value) => value.startsWith('--root='))?.slice('--root='.length);
  if (!root) throw Error('用法：bun tools/migrate-profile-to-sqlite.cts --root=资料目录');
  console.log(JSON.stringify(migrate(root), null, 2));
}

module.exports = { migrate };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
