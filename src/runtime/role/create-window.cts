const path = require('node:path');
function createWindow({
  roleProtocol,
  sceneMedia,
  platformContent,
  characterPack,
  CharacterPacks,
  owned,
  roleSession,
  screen,
  G,
  place,
  selection,
  behavior,
  characterAppearance,
  dialogueComposition,
  ipcMain,
  BrowserWindow,
  roleTitle,
  prefs,
  roleLog,
  lifecycle,
  secureWindow,
  appearanceSnapshot,
  currentPose,
  S,
  wardrobeBlocked,
  applyWardrobe,
  retryWardrobeSave,
  broadcast,
  openPanel,
  wardrobeLabels,
  wardrobeGuideShown,
  dismissWardrobeGuide,
  interfaceLocale,
  runtimeServices,
  roleWindowVisibility,
  windows,
  updateRoleStatus,
  wardrobeFallback,
  app,
  registerWorldRole,
  wire,
  refreshRoleLanguage,
  failStartup,
  sendState,
  snapshot,
  platformHost,
  endDrag,
  mainLoop,
  live,
}) {
  roleProtocol.handle('desket-asset', (request) => {
    if (request.url.startsWith('desket-asset://stage/')) return sceneMedia.respond(request);
    if (request.url.startsWith('desket-asset://content/') && platformContent) {
      try {
        const file = platformContent.file(characterPack.manifest.characterId, request.url),
          ext = path.extname(file).toLowerCase(),
          type = {
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.webp': 'image/webp',
            '.gif': 'image/gif',
            '.ogg': 'audio/ogg',
            '.wav': 'audio/wav',
            '.mp3': 'audio/mpeg',
          }[ext];
        return require('./window-media.cjs').response(file, type || 'application/octet-stream');
      } catch {
        return new Response('', { status: 404 });
      }
    }
    if (request.url.startsWith('desket-asset://character/'))
      return CharacterPacks.mediaResponse(request.url, characterPack);
    return new Response('', { status: 404 });
  });
  owned?.own(async () => {
    roleProtocol.unhandle('desket-asset');
    if (roleSession) {
      await roleSession.closeAllConnections();
      await roleSession.clearCache();
      await roleSession.clearStorageData();
    }
  });
  const a = screen.getPrimaryDisplay().workArea;
  const size = G.sizeFor(live.state.settings.height, a);
  const b = place({
    ...size,
    x:
      live.state.bounds?.x ??
      a.x + (a.width * ((selection?.slot || 0) + 0.5)) / (selection?.capacity || 4) - size.width / 2,
    y: live.state.bounds?.y ?? a.y + a.height - size.height,
  });
  live.mover.reset(b.x);
  live.roamAnchor = b.x;
  behavior.reset(Date.now());
  const nativeFrames = require('./native-pet-frames.cjs').createNativePetFrames({
    pack: characterPack,
    appearance: characterAppearance,
    composition: dialogueComposition,
    preloadImages: (files) => live.pet.preloadNativeImages(files),
    invoke: (channel, data) => ipcMain.invokeNative(live.pet.webContents, channel, data),
    receipt: (channel, data) => ipcMain.sendNative(live.pet.webContents, channel, data),
  });
  live.pet = new BrowserWindow({
    ...b,
    title: roleTitle(($) => $['native-window-character-companion']),
    transparent: true,
    frame: false,
    thickFrame: false,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    alwaysOnTop: live.state.settings.alwaysOnTop,
    desketYieldToCapture: true,
    webPreferences: prefs(),
    ...(nativeFrames
      ? {
          desketNativePack: characterPack.root,
          desketTraceId: roleLog?.context().traceId,
          desketInstanceId: lifecycle?.context.instance.instanceId || 'standalone',
          desketInteractionRules: characterPack.read('interactionRules'),
          desketNativeFrames: nativeFrames,
        }
      : {}),
  });
  secureWindow(live.pet);

  live.wardrobeController = require('./wardrobe-controller.cjs').createWardrobeController({
    BrowserWindow,
    screen,
    pet: () => live.pet,
    pack: characterPack,
    instanceId: lifecycle?.context.instance.instanceId || 'standalone',
    appearance: characterAppearance,
    composition: dialogueComposition,
    rules: characterPack.read('appearanceRules'),
    expression: require('./expression.js'),
    edits: () => appearanceSnapshot().appearanceEdits,
    current: () => live.sceneSession?.settings ?? { ...live.state.settings, pose: currentPose() },
    validate: (patch, base) => S.validateSettings(patch, base),
    blocked: wardrobeBlocked,
    apply: applyWardrobe,
    retrySave: retryWardrobeSave,
    refreshFrame: () => {
      if (!live.sceneWindow) live.pet?.nativeFrames?.resync?.();
      broadcast();
    },
    manage: () => openPanel('interaction'),
    secure: secureWindow,
    labels: wardrobeLabels,
    guideShown: wardrobeGuideShown,
    dismissGuide: dismissWardrobeGuide,
    locale: interfaceLocale,
    hidden: () => runtimeServices.windowsHidden() || (!live.pet?.isVisible() && !live.sceneWindow),
    deferWindow: (window) => {
      if (runtimeServices.windowsHidden()) {
        roleWindowVisibility.hide(windows());
        roleWindowVisibility.deferShow(window);
      }
    },
    onChange: () => {
      if (!live.quitting) updateRoleStatus();
    },
    fallback: (tab) => live.sceneWindow ? false : wardrobeFallback(tab),
    diagnostics: roleLog,
  });
  owned?.own(() => live.wardrobeController?.dispose());
  if (!owned) app.once('will-quit', () => live.wardrobeController?.dispose());
  registerWorldRole();
  wire();
  if (owned) owned.listen(app, 'desket:language-changed', refreshRoleLanguage);
  else app.on('desket:language-changed', refreshRoleLanguage);

  live.pet
    .readyNativeSurface()
    .then(() =>
      roleLog?.event('instance.surface.ready', {
        module: 'render',
        category: 'state',
        details: { windowId: live.pet.id },
      }),
    )
    .catch(failStartup);
  if (nativeFrames) sendState(live.pet, snapshot());
  if (lifecycle)
    live.pet.on('close', (event) => {
      if (!live.quitting) {
        event.preventDefault();
        void platformHost?.stopInstance(lifecycle.context.instance.instanceId);
      }
    });
  live.pet.on('blur', () => {
    if (live.drag) endDrag(true);
  });
  live.pet.on('closed', () => {
    live.pet = null;
    if (!live.quitting) void platformHost?.stopInstance(lifecycle.context.instance.instanceId);
  });
  mainLoop();
}
module.exports = { createWindow };
