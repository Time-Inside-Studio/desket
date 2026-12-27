function subscribeEvents({
  lifecycle,
  owned,
  roleRoutes,
  screen,
  recoverPetVisibility,
  syncFloats,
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
      syncFloats();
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
  const { roleShortcuts, roleShortcutActions } = require('./desktop-shortcuts.cjs');
  const shortcutActions = {
    [roleShortcuts.visibility]: togglePet,
    [roleShortcuts.quickChat]: openMini,
    [roleShortcuts.focus]: () => setSettings({ focusMode: !live.state.settings.focusMode }),
    [roleShortcuts.appearance]: normalAppearance,
  };
  function updateShortcutLabels() {
    const bindings = runtimeServices.shortcutBindings();
    const status = runtimeServices.shortcutStatus();
    live.shortcutLabels = runtimeServices.shortcutLabels();
    live.shortcutErrors = roleShortcutActions
      .filter(action => status[bindings[action]] === 'unavailable')
      .map(action => live.shortcutLabels[action]);
  }
  function shortcutsChanged() {
    updateShortcutLabels();
    broadcast();
  }
  roleRoutes.actions({
    ...shortcutActions,
    visible: () => !!(live.sceneWindow?.isVisible() || live.pet?.isVisible()),
    show: showPet,
    hide: hidePet,
    hideAll: hideRoleWindows,
    showAll: restoreRoleWindows,
    shortcutRejected: shortcutsChanged,
    shortcutRegistered: () => {
      if (live.shortcutErrors.length) shortcutsChanged();
    },
    shortcutsChanged,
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
  updateShortcutLabels();
  if (!runtimeServices.windowsHidden() && roleWindowVisibility.active()) restoreRoleWindows();
  return (suspended, now) => suspended ? suspend() : resume(now);
}
module.exports = { subscribeEvents };
