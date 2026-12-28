function createVisibility({
  live,
  DesktopVisibility,
  refreshSpeechLayers,
  recoverEdgePeek,
  runtimeServices,
  roleWindowVisibility,
  windows,
  revealPanel,
  syncFloats,
  dialog,
  nativeUi,
  desktopUnavailable,
  cancelDesktopInteraction,
  broadcast,
  updateRoleStatus,
  cancelLocalPlayback,
  endDrag,
}) {
  function raiseFloats() {
    for (const w of [live.speechWindow, live.mini, live.toolbarWindow])
      if (w && !w.isDestroyed() && w.isVisible()) {
        w.moveTop();
        DesktopVisibility.setTopmost(w, live.state.settings.alwaysOnTop && !live.state.settings.focusMode);
      }
    refreshSpeechLayers();
  }
  function recoverPetVisibility() {
    if (live.quitting || live.suspended || (live.sceneWindow && !live.sceneWindow.isDestroyed())) return false;
    const recovered = DesktopVisibility.recoverWindow(
      live.pet,
      live.state.settings.alwaysOnTop && !live.state.settings.focusMode,
    );
    if (recovered) refreshSpeechLayers();
    return recovered;
  }
  function showPet() {
    recoverEdgePeek();
    if (live.quitting || !live.pet || live.pet.isDestroyed()) return;
    if (runtimeServices.windowsHidden()) {
      if (!live.petShowRequested) {
        roleWindowVisibility.hide(windows());
        roleWindowVisibility.deferShow(live.pet);
        live.petShowRequested = true;
      }
      return;
    }
    live.petShowRequested = true;
    if (live.worldRole && !live.worldRole.reconcile()) return;
    if (live.sceneWindow && !live.sceneWindow.isDestroyed()) {
      if (live.sceneRestore) live.sceneRestore.visible = true;
      revealPanel(live.sceneWindow);
      live.wardrobeController?.show();
      return;
    }
    live.pet.showInactive();
    live.wardrobeController?.show();
    recoverPetVisibility();
    syncFloats();
    raiseFloats();
    setRenderActivity();
  }
  function requestVisibleRole(action) {
    if (!runtimeServices.windowsHidden()) return action();
    if (!live.restoreWindowsPrompt)
      live.restoreWindowsPrompt = dialog
        .showMessageBox({
          type: 'question',
          message: nativeUi(($) => $['native-restore-windows-prompt']),
          buttons: [nativeUi(($) => $['native-tray-restore-all']), nativeUi(($) => $['native-confirm-cancel'])],
          defaultId: 0,
          cancelId: 1,
        })
        .then(async (result) => {
          if (result.response !== 0) return false;
          await runtimeServices.setWindowsHidden(false);
          return true;
        })
        .finally(() => {
          live.restoreWindowsPrompt = null;
        });
    void live.restoreWindowsPrompt
      .then((approved) => {
        if (approved && !live.quitting) action();
      })
      .catch(() => {});
  }
  function setRenderActivity() {
    if (live.state && desktopUnavailable() && cancelDesktopInteraction()) broadcast();
    for (const w of windows())
      if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) {
        const value = {
            active: w.isVisible() && !w.isMinimized() && !live.suspended,
            quiet: live.state.settings.focusMode,
          },
          key = JSON.stringify(value);
        if (w.__activityKey !== key) {
          w.__activityKey = key;
          w.webContents.send('pet:activity', value);
        }
      }
    updateRoleStatus();
  }
  function hidePet() {
    live.chatPlayback?.controller?.abort();
    recoverEdgePeek();
    live.worldRole?.interrupt('角色已隐藏');
    if (!live.pet || live.pet.isDestroyed()) return;
    if (live.desktopSession?.pending.size) live.desktopSession.invalidate();
    if (live.sceneRestore) live.sceneRestore.visible = false;
    if (live.lastSpeech) cancelLocalPlayback(live.lastSpeech.interactionOwner);
    if (live.drag) endDrag(true);
    live.wardrobeController?.hide();
    for (const window of [live.pet, live.mini, live.speechWindow, live.toolbarWindow])
      if (window && !window.isDestroyed()) window.hide();
    syncFloats();
    setRenderActivity();
    broadcast();
  }
  function hideRoleWindows() {
    live.chatPlayback?.controller?.abort();
    if (live.drag) endDrag(true);
    if (live.lastSpeech) cancelLocalPlayback(live.lastSpeech.interactionOwner);
    const failures = roleWindowVisibility.hide(windows());
    live.wardrobeController?.didHide();
    setRenderActivity();
    return failures;
  }
  function restoreRoleWindows() {
    const failures = roleWindowVisibility.restore();
    syncFloats();
    setRenderActivity();
    return failures;
  }
  function togglePet() {
    if (live.sceneWindow && !live.sceneWindow.isDestroyed()) {
      if (live.sceneWindow.isVisible() && !live.sceneWindow.isMinimized()) hidePet();
      else showPet();
      return;
    }
    if (live.pet?.isVisible()) hidePet();
    else showPet();
  }

  return {
    setRenderActivity,
    raiseFloats,
    hidePet,
    showPet,
    requestVisibleRole,
    recoverPetVisibility,
    togglePet,
    hideRoleWindows,
    restoreRoleWindows,
  };
}
module.exports = { createVisibility };
