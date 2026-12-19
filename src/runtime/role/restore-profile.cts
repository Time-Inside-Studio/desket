const fs = require('node:fs');
const path = require('node:path');
async function restoreProfile({
  refreshDisplays,
  dataDir,
  platformSettings,
  characterPack,
  settingsVersion,
  S,
  stateFile,
  TouchCache,
  AI,
  broadcast,
  ensureSessionStore,
  refreshHome,
  Journal,
  assertStarting,
  safeStorage,
  globalDir,
  VisionConfig,
  live,
}) {
  refreshDisplays();
  let restored = '';
  try {
    restored = require('./data-backup.cjs').applyPending(dataDir);
  } catch (error) {
    throw Object.assign(Error('资料恢复未完成，待恢复任务和已有原件备份保留；请检查磁盘或权限，完全退出后重试。'), {
      code: 'restore-failed',
      cause: error,
    });
  }
  // Resolve again after applying profile preferences. The constructor's earlier
  // snapshot still describes the pre-restore installation settings.
  if (restored && platformSettings)
    live.managedConfig = platformSettings.resolve(characterPack.manifest.characterId, settingsVersion);
  live.state = require('./role-startup.cjs').initializeRoleState({ stateContext: S, stateFile, restored });
  try {
    live.characterProfile = characterPack.read('profile');
  } catch {
    live.characterProfile = null;
  }
  if (TouchCache) {
    live.touchLibrary = new TouchCache.TouchLibrary(path.join(dataDir, 'touch-library.json'), {
      defaultCombo: `${live.state.settings.pose}:${live.state.settings.outfit}:${live.state.settings.outfit === 'work' && live.state.settings.helmet ? 'helmet' : 'bare'}`,
    });
    live.touchGenerator = new TouchCache.LibraryGenerator(live.touchLibrary, AI.reply, broadcast);
  }
  require('./role-startup.cjs').restoreRoleHistory(live.state, ensureSessionStore());
  refreshHome();
  live.journal = new Journal(path.join(dataDir, 'journal'), {
    onChange: (revision) => {
      if (live.panel && !live.panel.isDestroyed()) live.panel.webContents.send('journal:update', { revision });
    },
    onError: () => {
      if (live.pet && !live.pet.isDestroyed()) broadcast();
    },
  });
  try {
    await live.journal.migrate({ events: live.state.events, history: [] });
  } catch {
    live.journal.error = '旧记录导入暂未完成，原存档仍保留。';
  }
  assertStarting();
  if (!platformSettings)
    try {
      if (safeStorage.isEncryptionAvailable()) {
        live.key = safeStorage.decryptString(fs.readFileSync(path.join(globalDir, 'credential.bin')));
        live.keyPersisted = !!live.key;
      }
    } catch {}
  try {
    if (live.state.ai.visionTarget !== VisionConfig.identity(live.state.ai, live.key)) {
      live.state.ai.vision = 'unknown';
      live.state.ai.visionVerified = false;
    }
  } catch {
    live.state.ai.vision = 'unknown';
    live.state.ai.visionVerified = false;
  }
}
module.exports = { restoreProfile };
