function createDragEnd({
  live,
  updateDrag,
  screen,
  recoverEdgePeek,
  peekMotion,
  remember,
  persist,
  appearanceSnapshot,
  poseHold,
  behavior,
  dialogueComposition,
  broadcast,
  place,
  movePet,
  publishMotion,
  motionView,
  currentPose,
  edgeReply,
  clock = Date.now,
}) {
  function endDrag(cancelSystem = false) {
    const d = live.drag;

    if (d?.awaitingShape && !cancelSystem) {
      d.finishAfterShape = true;
      return { distance: d.distance, moved: true, pending: true };
    }

    if (d && !d.native && !cancelSystem && !live.quitting && !live.suspended)
      updateDrag(screen.getCursorScreenPoint(), clock());
    if (d?.awaitingShape && !cancelSystem) {
      d.finishAfterShape = true;
      return { distance: d.distance, moved: true, pending: true };
    }
    const seatReady =
      d?.active && !cancelSystem && !live.edgePeek && !live.nativePeekBounds && live.worldRole?.seatPreview()?.ready;
    live.drag = null;
    if (d && !seatReady) live.worldRole?.seatCancel();
    if (live.edgePeek) {
      if (live.edgePeek.release() && !cancelSystem) recoverEdgePeek();
      else {
        peekMotion();
        remember();
      }
      persist();
      return { distance: d?.distance || 0, moved: !!d?.active };
    }
    if (d?.edge.changed && !cancelSystem) {
      const edits = appearanceSnapshot().appearanceEdits;
      live.desktopSession?.followPose(d.pose, edits);
      if (live.state.settings.behaviorMode === 'free') {
        poseHold.set(d.pose, clock());
        behavior.phase = dialogueComposition.seated(d.pose) ? 'sit' : 'idle';
        behavior.until = clock() + 60000;
      } else
        live.state.settings =
          dialogueComposition.poseSettings(edits, live.state.settings, d.pose) || live.state.settings;
    }
    if (live.nativePeekBounds) {
      peekMotion();
      remember();
      persist();
      if (d?.edge.changed) broadcast();
      return { distance: d?.distance || 0, moved: !!d?.active };
    }
    if (d && !seatReady && live.pet && !live.pet.isDestroyed() && !live.quitting && !live.suspended) {
      const b = live.pet.getBounds(),
        next = place(b);
      if (b.x !== next.x || b.y !== next.y) movePet(next.x, next.y);
    }
    if (live.pet && !live.pet.isDestroyed()) {
      const b = live.pet.getBounds();
      live.mover.reset(b.x);
      live.roamAnchor = b.x;
      if (d)
        publishMotion(
          motionView(
            {
              walking: false,
              direction: live.direction,
              speed: 0,
              pose: cancelSystem ? currentPose() : d.pose,
              dragging: false,
              edge: null,
              phase: dialogueComposition.seated(d.pose) ? 'sit' : 'idle',
            },
            b,
          ),
        );
    }
    if (d) {
      remember();
      persist();
    }
    if (d?.edge.changed) broadcast();
    if (d?.active && !cancelSystem) {
      if (seatReady) void live.worldRole.seatCommit();
      else edgeReply(d);
    }

    return { distance: d?.distance || 0, moved: !!d?.active };
  }
  return { endDrag };
}
module.exports = { createDragEnd };
