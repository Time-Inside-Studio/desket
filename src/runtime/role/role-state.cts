function createRoleState({ live, roleInteraction, S, platformHost }) {
  function windows() {
    return [
      live.pet,
      live.panel,
      live.sceneWindow,
      live.mini,
      live.speechWindow,
      live.longChat,
      roleInteraction.bathWindow,
      live.toolbarWindow,
      live.wardrobeController?.window(),
    ];
  }
  function roleStatus() {
    const settings = live.state?.settings || {},
      scene = !!live.sceneWindow && !live.sceneWindow.isDestroyed();
    return {
      visible: scene ? !!live.sceneRestore?.visible : !!live.pet && !live.pet.isDestroyed() && live.pet.isVisible(),
      minimized: !!live.pet && !live.pet.isDestroyed() && live.pet.isMinimized(),
      surface: scene ? 'scene' : 'desktop',
      sceneVisible: scene && live.sceneWindow.isVisible(),
      focusMode: !!settings.focusMode,
      clickThrough: !!settings.clickThrough,
      sleeping: !!live.state && S.sleeping(live.state),
      alwaysOnTop: !!settings.alwaysOnTop,
      lockPosition: !!settings.lockPosition,
      lockSize: !!settings.lockSize,
      pendingOutfit: !!live.wardrobeController?.view().pending,
    };
  }
  function updateRoleStatus() {
    if (live.quitting || !live.state) return;
    const next = JSON.stringify(roleStatus());
    if (next !== live.lastRoleStatus) {
      live.lastRoleStatus = next;
      platformHost?.changed();
    }
  }
  return { windows, updateRoleStatus, roleStatus };
}
module.exports = { createRoleState };
