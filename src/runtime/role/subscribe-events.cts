function subscribeEvents({
  lifecycle,
  owned,
  roleRoutes,
  DesktopVisibility,
  NativeWindow,
  screen,
  recoverPetVisibility,
  syncFloats,
  raiseFloats,
  roleInteraction,
  periodicCheck,
  qqCheck,
  recoverEdgePeek,
  endDrag,
  refreshDisplays,
  fitPet,
  broadcast,
  cancelTouchLibrary,
  setRenderActivity,
  scheduleTouchLibrary,
  armTouchMidnight,
  S,
  persist,
  powerMonitor,
  togglePet,
  openMini,
  setSettings,
  normalAppearance,
  showPet,
  hidePet,
  hideRoleWindows,
  restoreRoleWindows,
  cancelLocalPlayback,
  runtimeServices,
  roleWindowVisibility,
  live,
}) {
  const interval = (fn, ms) => (owned ? owned.interval(fn, ms) : setInterval(fn, ms).unref());
  const subscribe = (emitter, event, fn) =>
    roleRoutes
      ? roleRoutes.subscribe(emitter, event, fn)
      : owned
        ? owned.listen(emitter, event, fn)
        : emitter.on(event, fn);
  const visibilityRecovery = DesktopVisibility.createRecovery({
    readFullscreen: () => NativeWindow.foregroundFullscreen(screen, live.displays),
    shouldRecover: () =>
      !live.quitting &&
      !live.suspended &&
      !live.state.settings.focusMode &&
      !!live.pet &&
      !live.pet.isDestroyed() &&
      live.pet.isVisible() &&
      !live.pet.isMinimized() &&
      (!live.sceneWindow || live.sceneWindow.isDestroyed()),
    recover: () => {
      recoverPetVisibility();
      syncFloats();
      raiseFloats();
    },
  });
  owned?.own(() => visibilityRecovery.dispose());
  interval(() => visibilityRecovery.poll(), 1000);
  roleInteraction.start();
  interval(periodicCheck, 30000);
  qqCheck();
  interval(qqCheck, 1000);
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed'])
    subscribe(screen, event, () => {
      recoverEdgePeek();
      live.worldRole?.interrupt('显示器已改变');
      if (live.drag) endDrag(true);
      refreshDisplays();
      fitPet();
      recoverPetVisibility();
      broadcast();
    });
  const suspend = () => {
    recoverEdgePeek();
    live.worldRole?.interrupt('系统暂停');
    cancelTouchLibrary();
    live.companion?.cancel('events');
    live.companion?.proactiveService()?.cancel(live.companion, '系统暂停');
    live.companion?.cancel('proactive');
    if (live.companion?.qq) live.companion.qq.paused = true;
    if (live.activeChatChannel === 'qq') live.chatController?.abort();
    live.suspended = true;
    if (live.drag) endDrag(true);
    broadcast();
    setRenderActivity();
  };
  const resume = (now) => {
    live.suspended = false;
    if (live.companion?.qq) {
      live.companion.qq.paused = false;
      live.companion.qq.nextCheck = 0;
      live.companion.qq.wake();
    }
    scheduleTouchLibrary();
    armTouchMidnight();
    live.lastTick = now;
    S.advance(live.state, now, true);
    live.mover.reset(live.pet.getBounds().x);
    fitPet();
    recoverPetVisibility();
    syncFloats();
    setRenderActivity();
    persist();
    broadcast();
  };
  subscribe(powerMonitor, 'suspend', () => lifecycle.activity('sleep', true));
  subscribe(powerMonitor, 'lock-screen', () => lifecycle.activity('lock', true));
  subscribe(powerMonitor, 'resume', () => lifecycle.activity('sleep', false));
  subscribe(powerMonitor, 'unlock-screen', () => lifecycle.activity('lock', false));
  const { roleShortcuts } = require('./desktop-shortcuts.cjs');
  const shortcutActions = {
    [roleShortcuts.visibility]: togglePet,
    [roleShortcuts.quickChat]: openMini,
    [roleShortcuts.focus]: () => setSettings({ focusMode: !live.state.settings.focusMode }),
    [roleShortcuts.appearance]: normalAppearance,
  };
  const shortcutRejected = (key) => {
    if (live.shortcutErrors.includes(key)) return;
    live.shortcutErrors.push(key);
    broadcast();
  };
  const shortcutRegistered = (key) => {
    if (!live.shortcutErrors.includes(key)) return;
    live.shortcutErrors = live.shortcutErrors.filter(shortcut => shortcut !== key);
    broadcast();
  };
  roleRoutes.actions({
    ...shortcutActions,
    visible: () => !!(live.sceneWindow?.isVisible() || live.pet?.isVisible()),
    show: showPet,
    hide: hidePet,
    hideAll: hideRoleWindows,
    showAll: restoreRoleWindows,
    shortcutRejected,
    shortcutRegistered,
    quietChanged: (value) => {
      if (value) {
        live.companion?.proactiveService()?.cancel(live.companion, '桌面免打扰');
        live.companion?.cancel('proactive');
        if (live.lastSpeech && ['proactive', 'important-event'].includes(live.lastSpeech.source))
          cancelLocalPlayback(live.lastSpeech.interactionOwner);
      }
      broadcast();
    },
  });
  if (!runtimeServices.windowsHidden() && roleWindowVisibility.active()) restoreRoleWindows();
  return (suspended, now) => suspended ? suspend() : resume(now);
}
module.exports = { subscribeEvents };
