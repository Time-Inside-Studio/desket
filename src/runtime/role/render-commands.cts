function registerRenderCommands({
  handle,
  snapshot,
  doAction,
  listen,
  systemLog,
  lifecycle,
  selection,
  fromPet,
  live,
  applyPeek,
  roleLog,
  readyReject,
  showPet,
  readyTimeout,
  readyResolve,
  authorPoints,
  place,
  movePet,
  settleSeatPose,
  positionFloats,
  notify,
}) {
  handle('state:get', () => snapshot());
  handle('pet:action', (_e, action) => doAction(action));
  listen('diagnostics:renderer-error', (e, detail) => {
    if (!['script', 'resource', 'unhandled-rejection'].includes(detail?.kind)) return;
    systemLog?.event('renderer.error', {
      module: 'renderer',
      process: 'renderer',
      category: 'error',
      level: 'error',
      status: 'failed',
      scope: {
        instanceId: lifecycle?.context.instance.instanceId,
        profileId: lifecycle?.context.profile.profileId,
        characterId: selection?.characterId,
        packageVersion: selection?.version,
      },
      details: {
        reason: detail.kind,
        count: detail.count,
        windowId: e.sender.id,
        resourceType: detail.resourceType,
        resourceScheme: detail.resourceScheme,
        resource: detail.resource,
      },
    });
  });
  listen('pet:silent-reaction-receipt', (e, token) => {
    if (fromPet(e) && live.worldSilentWaiter?.token === token) live.worldSilentWaiter.finish('presented');
  });
  listen('pet:rendered', (e, frame) => {
    if (frame?.edgeEmerge) {
      if (fromPet(e) && live.edgePeek?.pending && frame.edgeEmerge === live.edgePeek.hideToken) {
        live.edgePeek.confirmHide(Date.now());
        applyPeek();
      }
      return;
    }
    if (!fromPet(e) || lifecycle?.signal.aborted) return;
    if (!live.firstFrameLogged) {
      live.firstFrameLogged = true;
      roleLog?.event('instance.first-frame.rendered', {
        module: 'render',
        category: 'state',
        details: { windowId: live.pet.id },
      });
      if (live.worldRole && !live.worldRole.reconcile()) {
        readyReject(Error('屏幕空间不足，角色未能就位'));
        return;
      }
      showPet();
    }
    clearTimeout(readyTimeout);
    readyResolve();
  });
  listen('pet:anchors', (e, a) => {
    if (!fromPet(e) || !a?.head || !a?.toolbar || !a?.frame) return;
    const valid = (r) =>
      ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(r[k]) && Math.abs(r[k]) < 20000) &&
      r.width >= 0 &&
      r.height >= 0;
    if (
      !valid(a.head) ||
      !valid(a.toolbar) ||
      !Number.isFinite(a.frame.width) ||
      !Number.isFinite(a.frame.height) ||
      a.frame.width <= 0 ||
      a.frame.height <= 0
    )
      return;
    if (
      a.points &&
      (!Object.keys(a.points).every((k) => Object.hasOwn(require('./anchors.js').names, k)) ||
        !Object.values<{ x: number; y: number }>(a.points).every(
          (p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) < 20000 && Math.abs(p.y) < 20000,
        ))
    )
      return;
    const previous = live.settledAuthorFoot;
    live.uiAnchors = a;
    const key = a.selection && JSON.stringify([a.selection.pose, a.selection.outfit, a.selection.substate]);
    if (a.settled && key) {
      const foot = authorPoints().feet;
      if (
        foot &&
        previous &&
        previous.key !== key &&
        !live.drag &&
        !live.edgePeek &&
        !live.nativePeekBounds &&
        !live.worldVisual &&
        !live.headSeatVisual &&
        !live.resizeAnimation
      ) {
        const b = live.pet.getBounds(),
          next = place({ ...b, x: b.x + previous.point.x - foot.x, y: b.y + previous.point.y - foot.y });
        movePet(next.x, next.y);
      }
      live.settledAuthorFoot = foot ? { key, point: authorPoints().feet } : null;
    }
    settleSeatPose();
    positionFloats();
  });
  listen('pet:notice', (e, text) => {
    if (fromPet(e) && typeof text === 'string') notify(text.slice(0, 1000));
  });
}
module.exports = { registerRenderCommands };
