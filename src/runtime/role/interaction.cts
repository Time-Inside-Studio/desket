const crypto = require('node:crypto');
function createInteraction({
  live,
  roleInteraction,
  S,
  characterPack,
  appearanceTasks,
  replyInteraction,
  desktopInteraction,
  EdgeEmerge,
  currentPose,
  notify,
  localizedReason,
  areaFor,
  lifecycle,
  worldCoordinator,
  authorLocal,
  G,
  PeekGeometry,
  nativeUi,
  peekMotion,
  syncFloats,
  remember,
  DesktopInteraction,
  clock = Date.now,
}) {
  function doAction(...args) {
    live.worldRole?.interrupt('角色执行其他动作');
    return roleInteraction.doAction(...args);
  }
  function desktopUnavailable() {
    if (
      !live.pet ||
      live.pet.isDestroyed() ||
      !live.pet.isVisible() ||
      live.pet.isMinimized() ||
      live.suspended ||
      live.quitting
    )
      return '请先显示桌宠';
    if (live.sceneWindow || roleInteraction.bathSession) return '请先回到桌面';
    if (S.sleeping(live.state)) return characterPack.manifest.name + '正在休息';
    if (live.state.settings.focusMode) return '专注模式中';
    if (live.state.settings.clickThrough) return '点击穿透已开启';
    if (live.drag) return '正在拖动';
    if (live.resizeAnimation || appearanceTasks.size || live.desktopSession?.pending.size) return '正在切换外观';
    return '';
  }
  function hugUnavailable() {
    if (!roleInteraction.enabled) return '本地互动插件已停用';
    return (
      desktopUnavailable() ||
      (replyInteraction.blocked(live.chatController)
        ? '等' + characterPack.manifest.name + '说完再抱'
        : desktopInteraction.active || desktopInteraction.pending
          ? '正在互动'
          : '')
    );
  }
  function publishDesktopInteraction(event) {
    for (const w of [live.pet, live.speechWindow])
      if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('desktop:interaction', event);
  }
  function cancelDesktopInteraction() {
    if (!desktopInteraction.cancel()) return false;
    publishDesktopInteraction(null);
    return true;
  }
  function edgeEmergeUnavailable() {
    const unavailable = desktopUnavailable();
    if (unavailable) return unavailable;
    const anchors = authorLocal(live.pet.getBounds());
    if (!EdgeEmerge.supported(characterPack.manifest.characterId, anchors)) return '当前角色没有此效果';
    return (
      (!roleInteraction.enabled
        ? '本地互动已停用'
        : live.state.settings.mode !== 'original'
          ? '请先切回原作立绘'
          : live.state.settings.lockPosition
            ? '位置已锁定'
            : live.edgePeek
              ? '已经在边缘'
              : live.headSeatVisual || live.worldRole?.busy()
                ? '正在共同互动'
                : live.chatController ||
                    live.composerWanted ||
                    live.speechWanted ||
                    replyInteraction.blocked(live.chatController) ||
                    roleInteraction.touchWaiter.pending ||
                    live.touchGenerator?.current ||
                    desktopInteraction.active ||
                    desktopInteraction.pending
                  ? '正在互动'
                  : !live.hit?.mask ||
                      live.hit.pose !== currentPose() ||
                      !['standing', 'sitting'].includes(currentPose())
                    ? '请先切到正面站姿或坐姿'
                    : '')
    );
  }
  function startEdgeEmerge() {
    const unavailable = edgeEmergeUnavailable();
    if (unavailable) {
      notify(localizedReason(unavailable));
      return false;
    }
    const bounds = live.pet.getBounds(),
      area = areaFor(bounds),
      self = lifecycle?.context.instance.instanceId;
    const peers = (worldCoordinator?.rows() || [])
      .filter((r) => r.id !== self && r.visible)
      .map((r) => require('./platform/world-geometry.cjs').bodyAt(r));
    const next = EdgeEmerge.choose(
      {
        id: characterPack.manifest.characterId,
        pose: currentPose(),
        bounds,
        anchorPoints: authorLocal(bounds),
        shape: G.silhouette(live.hit, bounds),
        area,
        mode: live.state.settings.edgePeekMode,
        now: clock(),
      },
      {
        allowed: (side) => PeekGeometry.external(side, area, live.displays, live.state.settings.displayId !== 'auto'),
        blocked: (box) => peers.some((p) => require('./platform/world-geometry.cjs').overlaps(box, p)),
      },
    );
    if (!next) {
      notify(nativeUi(($) => $['native-edge-insufficient-space']));
      return false;
    }
    live.worldRole?.interrupt('从边缘冒头');
    cancelDesktopInteraction();
    next.hideToken = crypto.randomUUID();
    live.edgePeek = next;
    // Keep the native window at its origin until the renderer acknowledges hiding.
    live.pet.setIgnoreMouseEvents(true, { forward: true });
    live.ignored = true;
    peekMotion();
    syncFloats();
    remember();
    return true;
  }
  function desktopHitTransform(b, now) {
    if (!desktopInteraction.active || !live.hit?.canvas) return null;
    const box = G.silhouette(live.hit, b),
      r = live.hit.canvas,
      a = areaFor(b);
    return {
      ...DesktopInteraction.fit(DesktopInteraction.sample(desktopInteraction.active, now), box, {
        left: Math.max(r.x, a.x - b.x),
        right: Math.min(r.x + r.width, a.x + a.width - b.x),
        top: Math.max(r.y, a.y - b.y),
        bottom: Math.min(r.y + r.height, a.y + a.height - b.y),
      }),
      pivot: { x: box.x + box.width / 2, y: box.y + box.height },
    };
  }
  return {
    doAction,
    cancelDesktopInteraction,
    desktopUnavailable,
    hugUnavailable,
    publishDesktopInteraction,
    edgeEmergeUnavailable,
    startEdgeEmerge,
    desktopHitTransform,
  };
}
module.exports = { createInteraction };
