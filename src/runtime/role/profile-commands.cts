function registerProfileCommands({
  handle,
  worldbook,
  dialog,
  app,
  characterPack,
  nativeUi,
  dataDir,
  roleName,
  lifecycle,
  saveBoundary,
  backupLease,
  listen,
  reminderReceipts,
  modelLogs,
  clipboard,
  ArchiveBridge,
  Canon,
  shell,
  platformContent,
  characterLibrary,
  settingsVersion,
  live,
}) {
  handle(
    'worldbook:run',
    require('./worldbook-controller.cjs').create({
      store: worldbook,
      dialog,
      getPanel: () => live.panel,
      documents: app.getPath('documents'),
      characterName: characterPack.manifest.name,
      text: nativeUi,
    }),
  );
  require('./platform/character-backup-controller.cjs').registerCharacterBackup({
    handle,
    panel: () => live.panel,
    root: dataDir,
    documents: app.getPath('documents'),
    characterId: characterPack.manifest.characterId,
    characterName: characterPack.manifest.name,
    displayName: roleName,
    busy: () =>
      !!(
        live.quitting ||
        lifecycle?.signal.aborted ||
        live.chatController ||
        live.touchGenerator?.current ||
        live.companion?.jobs.size
      ),
    save: (groups) => saveBoundary.backup(groups),
    dialog,
    translate: nativeUi,
    backup: require('./data-backup.cjs'),
    lease: backupLease,
  });
  listen('reminder:shown', (e, id) => {
    const receipt = reminderReceipts.get(id),
      owner = receipt?.owner === 'desktop' ? live.speechWindow : receipt?.owner;
    if (owner && !owner.isDestroyed() && owner.isVisible() && e.sender === owner.webContents)
      receipt.finish('presented');
  });
  listen('reminder:deferred', (e, id) => {
    const receipt = reminderReceipts.get(id);
    if (
      receipt?.owner &&
      receipt.owner !== 'desktop' &&
      !receipt.owner.isDestroyed() &&
      e.sender === receipt.owner.webContents
    )
      receipt.finish('deferred');
  });
  require('./platform/role-diagnostics.cjs').registerRoleDiagnostics({
    handle,
    panelSender: () => live.panel?.webContents,
    version: () => app.getVersion(),
    about: (version) => require('./about.cjs').info({ version }),
    logs: modelLogs,
    writeClipboard: (text) => clipboard.writeText(text),
    translate: nativeUi,
  });
  const archive = ArchiveBridge.createArchive({
    pack: characterPack,
    canon: Canon,
    shell,
    projection: platformContent
      ? () =>
          require('./character-archive.cjs').createProjection({
            library: characterLibrary,
            content: platformContent,
            characterId: characterPack.manifest.characterId,
            version: settingsVersion,
          })
      : undefined,
  });
  handle(
    'character:archive-read',
    ArchiveBridge.panelOnly(() => live.panel, archive.read),
  );
  handle(
    'character:archive-open',
    ArchiveBridge.panelOnly(() => live.panel, archive.open),
  );
}
module.exports = { registerProfileCommands };
