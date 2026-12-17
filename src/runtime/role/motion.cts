function createMotion({
  screen,
  toolbarUI,
  desktopInteraction,
  desktopUnavailable,
  cancelDesktopInteraction,
  broadcast,
  setAnchoredBounds,
  remember,
  persist,
  endDrag,
  publishMotion,
  dragMotion,
  updateDrag,
  roleInteraction,
  recoverEdgePeek,
  advancePeek,
  G,
  trackToolbar,
  place,
  movePet,
  desktopHitTransform,
  poseHold,
  runtimeServices,
  replyInteraction,
  S,
  behavior,
  roleCare,
  areaFor,
  orientation,
  art,
  motionView,
  dialogueComposition,
  worldEdge,
  roleRoutine,
  Dialogue,
  speak,
  live,
  clock = Date.now,
}) {
  function tick() {
    const cursor = screen.getCursorScreenPoint();
    toolbarUI.tick(cursor);
    live.toolbarHovered = toolbarUI.hovered;
    const interactionEnded = desktopInteraction.tick(clock());
    if (desktopUnavailable() && cancelDesktopInteraction()) broadcast();
    if (interactionEnded) broadcast();
    const now = clock(),
      dt = Math.min(100, now - live.lastTick) / 1000;
    live.lastTick = now;
    if (live.quitting || !live.pet || live.pet.isDestroyed() || !live.pet.isVisible() || live.suspended) return;
    if (live.resizeAnimation) {
      const r = live.resizeAnimation,
        t = Math.min(1, (now - r.start) / 180),
        ease = 1 - Math.pow(1 - t, 3),
        b = {};
      for (const k of ['x', 'y', 'width', 'height']) b[k] = Math.round(r.from[k] + (r.to[k] - r.from[k]) * ease);
      setAnchoredBounds(b);
      live.mover.reset(live.pet.getBounds().x);
      if (t >= 1) {
        live.resizeAnimation = null;
        remember();
        persist();
      }
      return;
    }
    if (live.drag) {
      if (live.drag.native) {
        if (now - live.drag.time > 45000) endDrag(true);
        else if (live.drag.active && !live.nativePeekBounds && live.worldRole) {
          live.worldRole.seatPreview();
          publishMotion(dragMotion(live.drag, live.pet.getBounds()));
        }
        return;
      }
      if (live.drag.awaitingShape && now > live.drag.shapeDeadline) {
        endDrag(true);
        return;
      }
      if (live.drag.finishAfterShape) return;
      if (now - live.drag.time > 45000) {
        endDrag();
        return;
      }
      updateDrag(screen.getCursorScreenPoint(), now);
      if (live.ignored) {
        live.pet.setIgnoreMouseEvents(false);
        live.ignored = false;
      }
      return;
    }
    if (live.edgePeek) {
      if (!roleInteraction.enabled) {
        recoverEdgePeek();
        return;
      }
      advancePeek(now);
      if (!live.edgePeek) return;
      const b = live.pet.getBounds(),
        hover = !toolbarUI.hovered && G.hitTest(cursor, b, live.hit, live.edgePeek.view(b));
      const pass = live.state.settings.clickThrough || live.state.settings.focusMode || !hover;
      if (live.ignored !== pass) {
        live.pet.setIgnoreMouseEvents(pass, { forward: true });
        live.ignored = pass;
      }
      trackToolbar(cursor, hover);
      return;
    }
    if (live.nativePeekBounds) {
      if (!roleInteraction.enabled) {
        recoverEdgePeek();
        return;
      }
      const b = live.nativePeek?.visible || live.pet.getBounds(),
        hover =
          !toolbarUI.hovered &&
          cursor.x >= b.x &&
          cursor.x < b.x + b.width &&
          cursor.y >= b.y &&
          cursor.y < b.y + b.height;
      trackToolbar(cursor, hover);
      return;
    }
    let b = live.pet.getBounds();
    // Recover stale/off-screen coordinates, including a DPI resize after drop.
    const safe = place(b);
    if (safe.x !== b.x || safe.y !== b.y) {
      movePet(safe.x, safe.y);
      b = live.pet.getBounds();
      live.mover.reset(b.x);
    }
    const overFloat =
      toolbarUI.hovered ||
      [live.mini, live.speechWindow].some((w) => {
        if (!w || w.isDestroyed() || !w.isVisible()) return false;
        const r = w.getBounds();
        return cursor.x >= r.x && cursor.x < r.x + r.width && cursor.y >= r.y && cursor.y < r.y + r.height;
      });
    const hover = !overFloat && G.hitTest(cursor, b, live.hit, desktopHitTransform(b, now));
    const pass = live.state.settings.clickThrough || live.state.settings.focusMode || !hover;
    if (live.ignored !== pass) {
      live.pet.setIgnoreMouseEvents(pass, { forward: true });
      live.ignored = pass;
    }
    trackToolbar(cursor, hover);
    const heldPose = poseHold.get(now);
    const paused =
      runtimeServices.quiet() ||
      !!live.worldRole?.busy() ||
      !!desktopInteraction.active ||
      replyInteraction.exclusive() ||
      !!heldPose ||
      hover ||
      overFloat ||
      toolbarUI.tracking ||
      live.speechHovered ||
      toolbarUI.menuOpen ||
      live.composerWanted ||
      live.state.settings.focusMode ||
      live.state.settings.clickThrough ||
      live.state.settings.lockPosition ||
      [live.panel, live.sceneWindow, live.mini, live.longChat, roleInteraction.bathWindow].some(
        (w) => w && !w.isDestroyed() && w.isVisible(),
      ) ||
      S.sleeping(live.state);
    const free = live.state.settings.behaviorMode === 'free';
    const phase = behavior.step(now, {
      free,
      paused,
      tired: roleCare.enabled && live.state.energy < (live.state.settings.careMode === 'light' ? 40 : 25),
    });
    if (Math.abs(live.mover.x - b.x) > 2) live.mover.reset(b.x);
    const range = G.roamRange(
      b,
      areaFor(b),
      live.state.settings.activityArea,
      live.roamAnchor ?? b.x,
      G.silhouette(live.hit, b),
    );
    const m = live.mover.step(dt, { moving: phase === 'walk' && !paused, min: range.min, max: range.max, now });
    live.direction = m.direction;
    const x = Math.round(m.x);
    if (x !== b.x) movePet(x, b.y);
    const pose = orientation.choose(now, {
      free: free && !heldPose,
      phase: behavior.phase,
      phaseId: behavior.phaseId,
      pose: heldPose || live.state.settings.pose,
      outfit: live.state.settings.outfit,
      sleeping: S.sleeping(live.state),
      walking: m.walking,
      speaking: live.speechWanted || !!live.chatController,
      available: art.poses,
    });
    const result = motionView({
      walking: m.walking,
      direction: live.worldVisual?.direction ?? live.direction,
      speed: m.speed,
      pose: live.worldVisual?.pose || pose,
      dragging: false,
      phase: m.turning ? 'turn' : m.walking ? 'walk' : dialogueComposition.seated(pose) ? 'sit' : 'idle',
      edge: worldEdge(),
      worldAction: live.worldVisual?.action || null,
    });
    publishMotion(result);
  }
  function mainLoop() {
    if (live.quitting) return;
    const started = performance.now();
    tick();
    void live.wardrobeController?.check()?.catch(() => {});
    const interval =
      !live.pet || !live.pet.isVisible() || live.suspended ? 250 : live.drag?.native ? 32 : live.drag ? 8 : 16;
    live.loopTimer = setTimeout(mainLoop, Math.max(1, interval - (performance.now() - started)));
    live.loopTimer.unref();
  }
  function proactiveTick() {
    const blocked =
      runtimeServices.quiet() ||
      live.state.settings.focusMode ||
      S.sleeping(live.state) ||
      !live.pet?.isVisible() ||
      live.suspended ||
      live.chatController ||
      live.composerWanted ||
      live.speechWanted ||
      [live.panel, live.sceneWindow, live.mini, live.longChat, roleInteraction.bathWindow].some(
        (w) => w && !w.isDestroyed() && w.isVisible(),
      );
    const proactiveState = live.companion?.store.data.proactive;
    const result =
      live.companion?.proactiveService() &&
      (['generating', 'sending', 'queued'].includes(proactiveState?.task?.status) ||
        clock() - (proactiveState?.lastDelivery || 0) < 1800000)
        ? null
        : roleRoutine.proactive({
            now: clock(),
            lastInteraction: live.lastInteraction,
            state: { ...live.state, careEnabled: roleCare.enabled },
            blocked,
            dialogue: Dialogue,
          });
    if (result) {
      speak(result);
      persist();
    }
  }
  return { proactiveTick, mainLoop, tick };
}
module.exports = { createMotion };
