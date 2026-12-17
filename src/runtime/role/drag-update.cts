function createDragUpdate({
  live,
  advancePeek,
  applyPeek,
  dismissChatForDrag,
  peekBlocked,
  place,
  movePet,
  G,
  publishMotion,
  dragMotion,
  areaFor,
  canEdgePose,
  S,
  maybePeek,
  clock = Date.now,
}) {
  function updateDrag(cursor, now = clock()) {
    if (!live.drag || !live.pet || live.pet.isDestroyed()) return;
    const d = live.drag,
      dx = cursor.x - d.cursor.x,
      dy = cursor.y - d.cursor.y;
    d.distance = Math.max(d.distance, Math.hypot(dx, dy));
    if (live.edgePeek) {
      if (d.peekHanded) {
        const q = d.peekPointer,
          mx = cursor.x - q.x,
          my = cursor.y - q.y,
          outward = live.edgePeek.side === 'left' ? -mx : live.edgePeek.side === 'right' ? mx : my,
          tangent = live.edgePeek.side === 'bottom' ? mx : my;
        if (outward >= -4 && Math.abs(tangent) <= 4) {
          if (outward > 0)
            d.peekPointer = live.edgePeek.side === 'bottom' ? { x: q.x, y: cursor.y } : { x: cursor.x, y: q.y };
          advancePeek(now);
          return;
        }
        live.edgePeek.grab(q, now);
        d.peekHanded = false;
      }
      if (d.distance < 6 && !d.active) {
        applyPeek();
        return;
      }
      if (!d.active) {
        live.worldRole?.interrupt?.('用户拖动角色');
        d.active = true;
        dismissChatForDrag();
      }
      const previous = { ...live.edgePeek.current },
        progress = live.edgePeek.progress,
        done = live.edgePeek.drag(cursor);
      if (peekBlocked(live.edgePeek)) {
        live.edgePeek.current = previous;
        live.edgePeek.progress = progress;
      } else if (done) {
        const restored = live.edgePeek.restored();
        live.edgePeek = null;
        const b = place(restored);
        movePet(b.x, b.y);
        d.bounds = live.pet.getBounds();
        d.cursor = { ...cursor };
        d.visible = G.silhouette(live.hit, d.bounds);
        d.lastCursor = { ...cursor };
        d.lastTarget = d.bounds;
      }
      if (live.edgePeek) applyPeek();
      else publishMotion(dragMotion(d, live.pet.getBounds()));
      return;
    }
    if (d.lastCursor?.x !== cursor.x || d.lastCursor?.y !== cursor.y) {
      d.time = now;
      d.lastCursor = cursor;
    }
    if (d.distance >= 6 && !live.state.settings.lockPosition) {
      // Dismiss once, before hiding floats; a click must keep the current reply.
      if (!d.active) {
        live.worldRole?.interrupt?.('用户拖动角色');
        d.active = true;
        dismissChatForDrag();
      }
      // Windows may adjust the DIP size while crossing a display DPI boundary.
      const actual = live.pet.getBounds();
      d.visible = G.silhouette(live.hit, actual);
      const proposed = {
          ...actual,
          x: d.bounds.x + dx + (d.gripShift?.x || 0),
          y: d.bounds.y + dy + (d.gripShift?.y || 0),
        },
        area = areaFor(proposed);
      // Bottom-only movement still measures pressure from the real cursor, not the pinned Y.
      const measured = { ...proposed };
      if (live.state.settings.activityArea === 'bottom')
        measured.y = area.y + area.height - d.visible.y - d.visible.height + dy;
      if (live.worldRole) {
        const target = { ...proposed };
        if (live.state.settings.activityArea === 'bottom')
          target.y = area.y + area.height - d.visible.y - d.visible.height;
        const collision = live.worldRole.move(target, { source: 'drag' });
        // A blocked body has not reached the screen edge. Keep the original
        // single-role edge gesture only on axes that actually reach that edge.
        for (const axis of ['x', 'y'])
          if (collision?.contacts.some((c) => c.axis === axis)) measured[axis] = collision.bounds[axis];
      }
      const previousEvent = d.edge.event,
        previousChanged = d.edge.changed;
      const edge = d.edge.step({
        bounds: measured,
        area,
        visible: d.visible,
        cursor,
        canPose: canEdgePose,
        sleeping: S.sleeping(live.state),
      });
      let next = edge.bounds;
      if (live.state.settings.activityArea === 'bottom')
        next = { ...next, y: Math.round(area.y + area.height - d.visible.y - d.visible.height) };
      d.squash = edge.squash;
      if (edge.pose) {
        d.previousPose = d.pose;
        d.previousEvent = previousEvent;
        d.previousChanged = previousChanged;
        d.pose = edge.pose;
        d.revision = ++live.dragPoseRevision;
        d.awaitingShape = true;
        d.shapeDeadline = now + 2500;
        d.foot = next.y + d.visible.y + d.visible.height;
        d.center = next.x + d.visible.x + d.visible.width / 2;
        d.bounds = { ...next };
        d.cursor = { ...cursor };
        d.lastCursor = { ...cursor };
      }
      if (d.awaitingShape) {
        d.foot = next.y + d.visible.y + d.visible.height;
        d.center = next.x + d.visible.x + d.visible.width / 2;
      }
      // Keep client-area dragging: SC_MOVE | HTCAPTION enables Windows Aero Shake.
      // movePet uses SetWindowPos with NOSIZE; the drag loop samples every 8 ms.
      if (live.worldRole || !d.lastTarget || next.x !== d.lastTarget.x || next.y !== d.lastTarget.y)
        movePet(next.x, next.y);
      d.lastTarget = next;
      const seatPreview = live.worldRole?.seatPreview?.();
      publishMotion(dragMotion(d, next));
      if (!seatPreview) maybePeek(d, measured, area, cursor, now);
      return next;
    }
  }
  return { updateDrag };
}
module.exports = { createDragUpdate };
