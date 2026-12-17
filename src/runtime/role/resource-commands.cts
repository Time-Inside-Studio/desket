function registerResourceCommands({
  handle,
  characterPack,
  characterWindowTheme,
  characterState,
  activeAppearance,
  ensureDesktopAppearance,
  appearanceSnapshot,
  platformContent,
  characterLibrary,
  remember,
  persist,
  app,
  BrowserWindow,
  interfaceLocale,
  confirmDialog,
  platformHost,
  live,
}) {
  handle('character:pack', () => characterPack.summary());
  const themedWindows = () => [live.panel, live.longChat, live.mini, live.speechWindow, live.sceneWindow];
  handle('panel:appearance', (event) =>
    themedWindows().some((window) => window?.webContents === event.sender)
      ? platformHost?.appearance?.() || 'light'
      : null,
  );
  handle('character:panel-theme', (event) =>
    themedWindows().some((window) => window?.webContents === event.sender) ? characterWindowTheme() : null,
  );
  handle('character:resource', (_e, name) => {
    if (name === 'appearanceCapabilities')
      return {
        pack: characterPack.summary(),
        data:
          characterState.capabilities?.view(
            (activeAppearance() || ensureDesktopAppearance()).settings,
            appearanceSnapshot().appearanceEdits,
          ) || null,
      };
    if (!['appearance', 'layerCatalog'].includes(name)) throw Error('Unknown renderer character resource');
    const data =
      name === 'appearance'
        ? {
            ...characterPack.read(name),
            bathPresentation: characterState.capabilities?.bath(),
            characterRules: {
              appearance: characterPack.read('appearanceRules'),
              interactions: characterPack.read('interactionRules'),
            },
          }
        : characterPack.catalog();
    if (name === 'appearance' && platformContent) {
      data.scenes = structuredClone(data.scenes);
      for (const [scene, reference] of Object.entries(live.managedConfig.view.meta.content?.scenes || {})) {
        try {
          const asset = platformContent.choice(characterPack.manifest.characterId, reference);
          if (asset?.kind === 'image' && data.scenes[scene])
            data.scenes[scene] = { ...data.scenes[scene], file: asset.url };
        } catch {}
      }
      try {
        data.sceneMusic =
          platformContent.choice(
            characterPack.manifest.characterId,
            live.managedConfig.view.meta.content?.music || null,
          )?.url || null;
      } catch {
        data.sceneMusic = null;
      }
    }
    return { pack: characterPack.summary(), data };
  });
  handle('character:library', async (e, command, input: { characterId?: string; version?: string; packageId?: string; enabled?: boolean } = {}) => {
    if (e.sender !== live.panel?.webContents) return { error: '请从偏好设置管理角色资源。' };
    try {
      if (command === 'view')
        return {
          ...characterLibrary.view(),
          loadedId: characterPack.manifest.characterId,
          loadedVersion: characterPack.manifest.packageVersion,
        };
      if (command === 'select' || command === 'restart' || command === 'extension') {
        if (command === 'select') characterLibrary.resolve(input.characterId, input.version);
        remember();
        persist();
        if (live.saveError) throw Error(live.saveError);
        await live.journal?.flush();
        if (live.journal?.error) throw Error(live.journal.error);
        if (command === 'select') characterLibrary.select(input.characterId, input.version);
        if (command === 'extension') characterLibrary.enable(input.packageId, input.enabled);

        app.relaunch();
        app.quit();
        return { ok: true, restarting: true };
      }
      return { error: '未知角色资源操作。' };
    } catch (error) {
      return { error: error.message };
    }
  });
  handle('ui:confirm', (e, message) => {
    const owner = BrowserWindow.fromWebContents(e.sender);
    if (
      !owner ||
      ![live.panel, live.longChat].includes(owner) ||
      typeof message !== 'string' ||
      !message.trim() ||
      message.length > 1000
    )
      return false;
    const locale = interfaceLocale(),
      tr = (key) => require('./platform/language.cjs').nativeText(locale, key),
      name = characterPack.display?.(locale)?.name || characterPack.manifest.name;
    return confirmDialog(owner, {
      title: name + ' · ' + tr(($) => $['native-confirm-title']),
      message,
      buttons: [tr(($) => $['native-confirm-no']), tr(($) => $['native-confirm-yes'])],
    });
  });
}
module.exports = { registerResourceCommands };
