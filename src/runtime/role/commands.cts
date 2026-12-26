function createCommands({
  activity,
  owned,
  roleRoutes,
  requestBudget,
  lifecycle,
  readyReject,
  aiProbes,
  appearanceTasks,
  appearanceFlushes,
  roleInteraction,
  cancelTouchLibrary,
  windows,
  startup,
  runtimeReady,
  roleStatus,
  requestVisibleRole,
  showPet,
  hidePet,
  openMini,
  setSettings,
  openLongChat,
  normalAppearance,
  openPanel,
  recoverEdgePeek,
  place,
  movePet,
  remember,
  persist,
  broadcast,
  saveBoundary,
  live,
}) {
  owned.own(() => {
    live.quitting = true;
    clearTimeout(live.loopTimer);
    clearTimeout(live.toolbarTimer);
    live.companion?.stop();
    live.chatController?.abort();
  });
  let stopTouchTask;
  const stopStages = require('./platform/stop-stages.cjs').createStopStages([
    () => {
      live.worldRole?.interrupt('角色正在停止');
      live.quitting = true;
      live.wardrobeController?.dispose();
      roleRoutes?.pause();
      requestBudget.cancel(lifecycle.context.instance.instanceId);
      owned.pause();
      readyReject(Error('角色已停止'));
      clearTimeout(live.loopTimer);
      clearTimeout(live.toolbarTimer);
      live.chatPlayback?.controller?.abort();
      live.chatEpoch++;
      live.chatController?.abort();
      for (const controller of aiProbes.values()) controller.abort();
      for (const task of appearanceTasks.values()) task.finish(false);
      for (const task of appearanceFlushes.values()) task.finish();
      stopTouchTask = live.stoppingTouchTask || live.touchGenerator?.current?.promise;
    },
    () => roleInteraction.quiesce(),
    () => cancelTouchLibrary(),
    () => live.companion?.stop(),

    () => {
      live.sceneSession?.invalidate();
      live.desktopSession?.invalidate();

      for (const window of windows())
        if (window && !window.isDestroyed()) {
          window.hide();
          window.webContents.setAudioMuted(true);
        }
    },
    () => Promise.resolve(stopTouchTask).catch(() => {}),
    () => live.companion?.drain(),
  ]);
  return {
    start: async () => {
      await owned.run(startup);
      await runtimeReady;
    },
    view: roleStatus,
    activity,
    show: () => requestVisibleRole(showPet),
    hide: hidePet,
    chat: openMini,
    command: (name, value) =>
      owned.run(() => {
        if (name === 'restoreInteraction') {
          const result = setSettings({ focusMode: false, clickThrough: false }, { forceInput: true });
          if (value?.show) showPet();
          return result;
        }
        if (name === 'chatWindow') return requestVisibleRole(openLongChat);
        if (name === 'journal') return requestVisibleRole(() => openPanel('companion'));
        if (name === 'normalAppearance') return normalAppearance();
        if (name === 'wardrobe') return live.wardrobeController?.open(value || 'outfit');
        if (name === 'cancelPending') return { ok: !!live.wardrobeController?.cancelPending() };
        if (name === 'locate') {
          recoverEdgePeek();
          if (live.pet && !live.pet.isDestroyed()) {
            const bounds = place(live.pet.getBounds());
            movePet(bounds.x, bounds.y);
            showPet();
            remember();
            persist();
            broadcast();
          }
          return { ok: true };
        }
        if (name === 'settings') return setSettings(value);
        throw Error('角色操作不可用');
      }),
    confirmClose: async () => (await live.wardrobeController?.prepareClose()) ?? true,
    quiesce: stopStages,
    retryQuiesce: stopStages,
    save: saveBoundary.close,
  };
}
module.exports = { createCommands };
