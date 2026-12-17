function registerDragCommands({
  listen,
  fromPet,
  replyInteraction,
  live,
  setAnchoredBounds,
  screen,
  cancelDesktopInteraction,
  G,
  S,
  currentPose,
  dialogueComposition,
  compatiblePose,
  authorPoints,
  EdgeInteraction,
  mainLoop,
  dismissChatForDrag,
  publishMotion,
  dragMotion,
  updateDrag,
  handle,
  endDrag,
  canEdgePose,
  remember,
  persist,
  syncFloats,
  revealMini,
  settleSeatPose,
  notify,
  nativeUi,
  areaFor,
  movePet,
  clock = Date.now,
}) {
  listen('drag:start', function startDrag(e, input) {
    if (
      !fromPet(e) ||
      replyInteraction.exclusive() ||
      live.state.settings.focusMode ||
      live.state.settings.clickThrough ||
      live.drag
    )
      return;
    if (!live.worldRole?.view().seat) live.worldRole?.interrupt?.('用户拖动角色');
    if (live.resizeAnimation) {
      setAnchoredBounds(live.resizeAnimation.to);
      live.resizeAnimation = null;
    }
    const bounds = live.pet.getBounds(),
      p = input?.client;
    // Use the original pointer-down coordinates, not a later IPC-time sample.
    const cursor =
      p &&
      Number.isFinite(p.x) &&
      Number.isFinite(p.y) &&
      p.x >= 0 &&
      p.x <= bounds.width &&
      p.y >= 0 &&
      p.y <= bounds.height
        ? { x: bounds.x + p.x, y: bounds.y + p.y }
        : screen.getCursorScreenPoint();
    cancelDesktopInteraction();
    live.drag = {
      cursor,
      bounds,
      visible: G.silhouette(live.hit, bounds),
      pose: S.sleeping(live.state)
        ? currentPose()
        : Object.hasOwn(dialogueComposition.poseNames, input?.pose)
          ? compatiblePose(input.pose)
          : live.state.settings.pose,
      distance: 0,
      active: false,
      native: input?.native === true,
      time: clock(),
      gripShift: authorPoints(bounds).grip
        ? { x: cursor.x - authorPoints(bounds).grip.x, y: cursor.y - authorPoints(bounds).grip.y }
        : null,
    };
    live.drag.edge = new EdgeInteraction(live.drag.pose, cursor);
    live.drag.revision = 0;
    if (live.edgePeek) live.edgePeek.grab(cursor, clock());
    live.lastInteraction = clock();
    live.pet.setIgnoreMouseEvents(false);
    live.ignored = false;
    clearTimeout(live.loopTimer);
    live.loopTimer = setTimeout(mainLoop, 0);
  });
  listen('drag:native-active', (e) => {
    if (!fromPet(e) || !live.drag?.native || live.drag.active) return;
    live.worldRole?.interrupt?.('用户拖动角色');
    live.drag.active = true;
    dismissChatForDrag();
    publishMotion(dragMotion(live.drag, live.pet.getBounds()));
  });
  listen('drag:native-move', (e) => {
    if (fromPet(e) && live.drag?.native) live.drag.time = clock();
  });
  listen('drag:native-handoff', (e) => {
    if (!fromPet(e) || !live.drag?.native) return;
    live.drag.native = false;
    live.drag.time = clock();
    updateDrag(screen.getCursorScreenPoint(), live.drag.time);
  });
  handle('drag:end', (_e, input) => {
    if (live.drag?.native && Number.isFinite(input?.distance))
      live.drag.distance = Math.max(live.drag.distance, input.distance);
    if (live.drag?.native && input?.edgeEvent) live.drag.edge.event = input.edgeEvent;
    return endDrag(!!input?.cancel);
  });
  listen('drag:native-pose', (e, pose) => {
    if (!fromPet(e) || !live.drag?.native || !canEdgePose(pose)) return;
    live.drag.pose = pose;
    live.drag.edge.changed = true;
    publishMotion(dragMotion(live.drag, live.pet.getBounds()));
  });
  listen('drag:native-peek', (e, bounds) => {
    if (!fromPet(e)) return;
    live.nativePeekBounds =
      bounds && Number.isFinite((bounds.restore || bounds).X)
        ? {
            x: (bounds.restore || bounds).X,
            y: (bounds.restore || bounds).Y,
            width: (bounds.restore || bounds).Width,
            height: (bounds.restore || bounds).Height,
          }
        : null;
    live.nativePeek = live.nativePeekBounds
      ? {
          restore: live.nativePeekBounds,
          visible:
            bounds?.visible && Number.isFinite(bounds.visible.X)
              ? { x: bounds.visible.X, y: bounds.visible.Y, width: bounds.visible.Width, height: bounds.visible.Height }
              : null,
          side: bounds?.side || '',
        }
      : null;
    remember();
    persist();
    syncFloats();
    if (!live.nativePeekBounds && live.composerWanted && live.mini && !live.mini.isDestroyed()) revealMini();
  });
  listen('pet:hit', (e, h) => {
    if (
      !fromPet(e) ||
      !h ||
      !Number.isInteger(h.width) ||
      !Number.isInteger(h.height) ||
      h.width < 1 ||
      h.height < 1 ||
      h.width * h.height > 200000 ||
      h.mask?.length !== h.width * h.height
    )
      return;
    const rect = (r) =>
      r && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(r[k])) && r.width >= 0 && r.height >= 0;
    if (
      !rect(h.canvas) ||
      !h.frame ||
      !['width', 'height'].every((k) => Number.isFinite(h.frame[k]) && h.frame[k] > 0 && h.frame[k] < 10000) ||
      !Array.isArray(h.regions) ||
      h.regions.length > 10 ||
      !h.regions.every(rect)
    )
      return;
    if ((live.drag?.awaitingShape || h.poseRevision > 0) && h.poseRevision !== live.drag?.revision) return;
    live.hit = { ...h, mask: Uint8Array.from(h.mask) };
    settleSeatPose();
    if (
      live.worldRole &&
      !live.edgePeek &&
      !live.nativePeekBounds &&
      !live.headSeatVisual &&
      !live.drag?.awaitingShape &&
      !live.worldRole.reconcile()
    ) {
      notify(nativeUi(($) => $['native-notice-body-space']));
      live.pet.hide();
    }
    if (live.drag?.awaitingShape && h.poseRevision === live.drag.revision) {
      const d = live.drag;
      if (h.pose !== d.pose || h.outfit !== live.state.settings.outfit) {
        d.pose = d.previousPose;
        d.edge.pose = d.pose;
        d.edge.event = d.previousEvent;
        d.edge.changed = d.previousChanged;
        d.awaitingShape = false;
        d.bounds = live.pet.getBounds();
        d.cursor = screen.getCursorScreenPoint();
        d.edge.liftY = d.cursor.y;
        publishMotion(dragMotion(d, d.bounds));
        if (d.finishAfterShape) endDrag();
        return;
      }
      d.visible = G.silhouette(live.hit, live.pet.getBounds());
      const b = live.pet.getBounds(),
        next = G.clampVisible(
          { ...b, x: d.center - d.visible.x - d.visible.width / 2, y: d.foot - d.visible.y - d.visible.height },
          areaFor(b),
          d.visible,
        );
      movePet(next.x, next.y);
      d.bounds = next;
      d.cursor = screen.getCursorScreenPoint();
      d.lastCursor = d.cursor;
      d.lastTarget = next;
      d.awaitingShape = false;
      publishMotion(dragMotion(d, next));
      if (d.finishAfterShape) endDrag();
    }
  });
}
module.exports = { registerDragCommands };
