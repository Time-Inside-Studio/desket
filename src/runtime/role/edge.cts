function createEdge({
  activeAppearance,
  art,
  appearanceSnapshot,
  dialogueComposition,
  worldPressure,
  publishMotion,
  motionView,
  currentPose,
  place,
  movePetRaw,
  remember,
  worldCoordinator,
  lifecycle,
  positionFloats,
  notify,
  nativeUi,
  S,
  roleInteraction,
  G,
  EdgeMotion,
  PeekGeometry,
  characterPack,
  authorLocal,
  cancelDesktopInteraction,
  live,
}) {
  function canEdgePose(pose) {
    return require('./platform/edge-pose.cjs').canEdgePose({
      pose,
      active: activeAppearance(),
      art,
      edits: () => appearanceSnapshot().appearanceEdits,
      settings: () => live.desktopSession?.settings || live.state.settings,
      composition: dialogueComposition,
    });
  }
  function worldEdge(base: { x: number; y: number; horizontal?: string; vertical?: string } = { x: 0, y: 0 }) {
    const next = { ...base };
    for (const value of worldPressure.values())
      if (value.amount > 0) {
        if (value.axis === 'x' && value.amount >= (next.x || 0)) {
          next.x = value.amount;
          next.horizontal = value.side;
        }
        if (value.axis === 'y' && value.amount >= (next.y || 0)) {
          next.y = value.amount;
          next.vertical = value.side;
        }
      }
    return next;
  }
  function peekMotion() {
    publishMotion(
      motionView({
        walking: false,
        direction: live.direction,
        speed: 0,
        pose: live.edgePeek?.pose || currentPose(),
        dragging: !!live.drag?.active,
        phase: 'edge-peek',
        edge: null,
        edgePose: true,
        poseRevision: live.drag?.revision || 0,
      }),
    );
  }
  function seatPoseReady(pose) {
    return (
      live.hit?.pose === pose &&
      live.hit.outfit === live.state.settings.outfit &&
      (!live.uiAnchors?.selection ||
        (live.uiAnchors.settled &&
          live.uiAnchors.selection.pose === pose &&
          live.uiAnchors.selection.outfit === live.hit.outfit))
    );
  }
  function settleSeatPose() {
    if (!live.headSeatWaiter || !seatPoseReady('sitting')) return;
    const waiter = live.headSeatWaiter;
    live.headSeatWaiter = null;
    clearTimeout(waiter.timer);
    if (live.headSeatVisual) live.headSeatVisual.ready = true;
    waiter.resolve();
  }
  function recoverEdgePeek() {
    if (live.nativePeekBounds) {
      live.pet?.command('restoreNativePeek');
      return;
    }
    if (!live.edgePeek) return;
    const restored = live.edgePeek.restored();
    live.edgePeek = null;
    if (live.pet && !live.pet.isDestroyed()) {
      const b = place(restored);
      movePetRaw(b.x, b.y, false);
      live.worldRole?.reconcile();
      live.mover.reset(live.pet.getBounds().x);
      live.lastMotion = '';
      peekMotion();
      remember();
    }
  }
  function peekBlocked(candidate) {
    if (!worldCoordinator || !live.worldRole) return false;
    const id = lifecycle.context.instance.instanceId,
      body = candidate.visible();
    if (body.width <= 0 || body.height <= 0) return false;
    return worldCoordinator
      .rows()
      .some(
        (row) =>
          row.id !== id &&
          require('./platform/world-geometry.cjs').overlaps(body, require('./platform/world-geometry.cjs').bodyAt(row)),
      );
  }
  function applyPeek() {
    if (!live.edgePeek) return;
    const b = live.edgePeek.window();
    movePetRaw(b.x, b.y, false);
    peekMotion();
    positionFloats();
  }
  function advancePeek(now) {
    if (!live.edgePeek) return;
    if (live.edgePeek.pending && now - live.edgePeek.created > 2500) {
      recoverEdgePeek();
      notify(nativeUi(($) => $['native-notice-entrance-effect-failed']));
      return;
    }
    const before = { ...live.edgePeek.current },
      progress = live.edgePeek.progress,
      wasEmerging = live.edgePeek.emerging;
    live.edgePeek.tick(now);
    if (peekBlocked(live.edgePeek)) {
      if (wasEmerging) {
        live.edgePeek.emerging = true;
        recoverEdgePeek();
        notify(nativeUi(($) => $['native-notice-entrance-position-blocked']));
        return;
      }
      live.edgePeek.current = before;
      live.edgePeek.progress = progress;
      live.edgePeek.autonomous = false;
      notify(nativeUi(($) => $['native-notice-edge-blocked']));
    }
    applyPeek();
  }
  function maybePeek(d, measured, area, cursor, now) {
    if (
      d.awaitingShape ||
      S.sleeping(live.state) ||
      live.state.settings.mode !== 'original' ||
      !roleInteraction.enabled
    )
      return false;
    const b = G.clampVisible(measured, area, d.visible);
    const pressure = { left: b.x - measured.x, right: measured.x - b.x, bottom: measured.y - b.y };
    const atLimit = {
      left: cursor.x <= area.x,
      right: cursor.x >= area.x + area.width - 1,
      bottom: cursor.y >= area.y + area.height - 1,
    };
    const side = ['left', 'right', 'bottom'].find((side) => {
      const depth = side === 'bottom' ? d.visible.height : d.visible.width;
      return pressure[side] >= (atLimit[side] ? 6 : EdgeMotion.intentDistance(depth));
    });
    if (
      !side ||
      (side === 'bottom' && !d.pose.endsWith('sitting')) ||
      !PeekGeometry.external(side, area, live.displays, live.state.settings.displayId !== 'auto')
    )
      return false;
    if (live.worldRole?.view().seat) return false;
    const next = new PeekGeometry.Peek({
      id: characterPack.manifest.characterId,
      pose: d.pose,
      bounds: live.pet.getBounds(),
      anchorPoints: authorLocal(live.pet.getBounds()),
      shape: G.silhouette(live.hit, live.pet.getBounds()),
      area,
      side,
      mode: live.state.settings.edgePeekMode,
      anchor: cursor.y,
      now,
    });
    // Check the complete swept entrance before starting a rigid rotation.
    for (let i = 0; i <= 20; i++) {
      next.tick(now + (EdgeMotion.profile(characterPack.manifest.characterId.split('.').at(-1)).duration * i) / 20);
      if (peekBlocked(next)) return false;
    }
    live.edgePeek = new PeekGeometry.Peek({
      id: characterPack.manifest.characterId,
      pose: d.pose,
      bounds: live.pet.getBounds(),
      anchorPoints: authorLocal(live.pet.getBounds()),
      shape: G.silhouette(live.hit, live.pet.getBounds()),
      area,
      side,
      mode: live.state.settings.edgePeekMode,
      anchor: cursor.y,
      now,
    });
    d.peekHanded = true;
    d.peekPointer = { ...cursor };
    d.squash = { x: 0, y: 0 };
    cancelDesktopInteraction();
    applyPeek();
    return true;
  }

  return {
    canEdgePose,
    recoverEdgePeek,
    peekMotion,
    worldEdge,
    advancePeek,
    applyPeek,
    peekBlocked,
    maybePeek,
    settleSeatPose,
    seatPoseReady,
  };
}
module.exports = { createEdge };
