// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./edge-motion.js'));
  else root.PetEdgePeek = factory(root.PetEdgeMotion);
})(typeof globalThis !== 'undefined' ? globalThis : this, (Motion) => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    mix = (a, b, t) => a + (b - a) * t;
  function inverse(t, x, y) {
    const dx = x - t.tx,
      dy = y - t.ty,
      c = Math.cos(t.angle),
      s = Math.sin(t.angle);
    return { x: (dx * c + dy * s) * (t.flipX ? -1 : 1) + t.px, y: -dx * s + dy * c + t.py };
  }
  function forward(t, x, y) {
    const c = Math.cos(t.angle),
      s = Math.sin(t.angle);
    return {
      x: t.tx + (x - t.px) * (t.flipX ? -1 : 1) * c - (y - t.py) * s,
      y: t.ty + (x - t.px) * (t.flipX ? -1 : 1) * s + (y - t.py) * c,
    };
  }
  function box(t, source) {
    const points = [
      [source.x, source.y],
      [source.x + source.width, source.y],
      [source.x, source.y + source.height],
      [source.x + source.width, source.y + source.height],
    ].map(([x, y]) => forward(t, x, y));
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    return {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    };
  }
  function intersect(a, b) {
    const x = Math.max(a.x, b.x),
      y = Math.max(a.y, b.y);
    return {
      x,
      y,
      width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
      height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
    };
  }
  function fitView(t, width) {
    if (t?.side !== 'right') return t;
    const right = t.clip.x + t.clip.width,
      offset = width - right;
    if (Math.abs(offset) > 2 || offset === 0) return t;
    return { ...t, tx: t.tx + offset, clip: { ...t.clip, x: t.clip.x + offset } };
  }
  function physicalBounds(d, minScale) {
    const s = d.scaleFactor > 0 ? d.scaleFactor : 1,
      b = d.bounds || d.workArea;
    return { x: b.x * minScale, y: b.y * minScale, width: b.width * s, height: b.height * s };
  }
  // Mixed-DPI displays keep a gap between their DIP bounds (each display is
  // anchored at its own scale), so a DIP probe at a real monitor seam falls
  // into that gap; reconstructing the physical layout keeps the seam crossable.
  function seamAdjacent(side, area, displays) {
    const cx = area.x + area.width / 2,
      cy = area.y + area.height / 2;
    const source = displays.find((d) => {
      const b = d.bounds || d.workArea;
      return cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height;
    });
    if (!source) return false;
    let minScale = source.scaleFactor > 0 ? source.scaleFactor : 1;
    for (const d of displays) {
      const s = d.scaleFactor > 0 ? d.scaleFactor : 1;
      if (s < minScale) minScale = s;
    }
    const a = physicalBounds(source, minScale),
      tolerance = 2;
    return displays.some((d) => {
      if (d === source) return false;
      const b = physicalBounds(d, minScale);
      switch (side) {
        case 'left':
          return Math.abs(b.x + b.width - a.x) <= tolerance && b.y < a.y + a.height && b.y + b.height > a.y;
        case 'right':
          return Math.abs(b.x - (a.x + a.width)) <= tolerance && b.y < a.y + a.height && b.y + b.height > a.y;
        case 'top':
          return Math.abs(b.y + b.height - a.y) <= tolerance && b.x < a.x + a.width && b.x + b.width > a.x;
        case 'bottom':
          return Math.abs(b.y - (a.y + a.height)) <= tolerance && b.x < a.x + a.width && b.x + b.width > a.x;
      }
      return false;
    });
  }
  function external(side, area, displays, restricted = false) {
    if (restricted || side === 'bottom') return true;
    const edge = side === 'left' ? area.x : area.x + area.width,
      cx = area.x + area.width / 2,
      cy = area.y + area.height / 2;
    const adjoining = displays.some((d) => {
      const b = d.bounds || d.workArea;
      if (cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height) return false;
      return side === 'left'
        ? b.x < edge - 1 && b.x + b.width >= edge - 1 && b.y < area.y + area.height && b.y + b.height > area.y
        : b.x <= edge + 1 && b.x + b.width > edge + 1 && b.y < area.y + area.height && b.y + b.height > area.y;
    });
    return !adjoining && !seamAdjacent(side, area, displays);
  }
  class Peek {
    constructor({ id, pose, bounds, shape, area, side, mode = 'horizontal', anchor, anchorPoints, now = Date.now() }) {
      this.id = id;
      this.pose = pose;
      this.size = { width: bounds.width, height: bounds.height };
      this.source = { ...shape };
      this.area = { ...area };
      this.side = side;
      this.mode = mode;
      this.progress = 0;
      this.started = now;
      this.autonomous = true;
      this.grabbed = null;
      this.hh = shape.height * (pose.endsWith('sitting') ? 0.32 : 0.23);
      if (id.endsWith('tojiro')) this.hh = shape.height * (pose.endsWith('sitting') ? 0.28 : 0.2);
      // Keep a readable head silhouette exposed at the bottom edge. Author
      // anchors can be too shallow for asymmetric artwork, which previously
      // left only ears or hair above the screen boundary.
      const minimumVisible =
        side === 'bottom' ? shape.height * (pose.endsWith('sitting') ? 0.34 : 0.28) : shape.height * 0.18;
      this.hh = Math.max(this.hh, minimumVisible);
      const authored = anchorPoints?.[side === 'left' ? 'edgeLeft' : side === 'right' ? 'edgeRight' : 'edgeBottom'];
      this.px = authored?.x ?? shape.x + shape.width / 2;
      this.py = authored?.y ?? shape.y + this.hh / 2;
      if (authored) {
        if (side === 'bottom' && this.py < shape.y + minimumVisible / 2) this.py = shape.y + minimumVisible / 2;
        this.hh = Math.max(minimumVisible, Math.min(shape.height, 2 * (this.py - shape.y)));
      }
      this.from = { tx: bounds.x + this.px, ty: bounds.y + this.py };
      this.anchor = clamp(anchor ?? this.from.ty, area.y + shape.width / 2, area.y + area.height - shape.width / 2);
      this.current = { ...this.from, angle: 0 };
      this.sample = {};
      this.tick(now);
    }
    theta() {
      return ((this.mode === 'upward' ? 15 : 90) * Math.PI) / 180;
    }
    target() {
      const a = this.area,
        theta = this.theta();
      return {
        tx:
          this.side === 'bottom'
            ? this.from.tx
            : this.side === 'left'
              ? a.x + (this.hh / 2) * (this.mode === 'upward' ? 1.2 : Math.sin(theta)) - 1
              : a.x + a.width - (this.hh / 2) * (this.mode === 'upward' ? 1.2 : Math.sin(theta)) + 1,
        ty: this.side === 'bottom' ? a.y + a.height - this.hh / 2 : this.anchor,
        angle: this.side === 'bottom' ? 0 : this.side === 'left' ? theta : -theta,
      };
    }
    tick(now) {
      if (this.autonomous) {
        const candidate = this.id.split('.').at(-1),
          id = ['tojiro', 'kumade'].includes(candidate) ? candidate : 'generic',
          s = Motion.sample(id, this.side, now - this.started);
        this.sample = s;
        this.progress = s.progress;
        const end = this.target();
        this.current = {
          tx: mix(this.from.tx, end.tx, s.progress),
          ty: mix(this.from.ty, end.ty, s.progress) - (s.inward || 0),
          angle: end.angle * s.progress,
        };
        if (s.done) this.autonomous = false;
      }
      if (this.transition) {
        const t = clamp((now - this.transition.at) / 240, 0, 1),
          e = t * t * (3 - 2 * t),
          end = this.target();
        this.current.angle = mix(this.transition.angle, end.angle * this.progress, e);
        if (!this.grabbed && this.progress === 1) this.current.tx = mix(this.transition.tx, end.tx, e);
        if (t === 1) this.transition = null;
      }
      return this;
    }
    setMode(mode, now) {
      this.tick(now);
      this.transition = { at: now, angle: this.current.angle, tx: this.current.tx };
      this.mode = mode;
    }
    transform() {
      return { ...this.current, px: this.px, py: this.py, flipX: this.side === 'right' && this.mode === 'upward' };
    }
    visible() {
      return intersect(box(this.transform(), this.source), this.area);
    }
    window() {
      const b = this.visible(),
        a = this.area;
      return {
        ...this.size,
        x: Math.round(clamp(b.x - 8, a.x, a.x + a.width - this.size.width)),
        y: Math.round(clamp(b.y - 64, a.y, a.y + a.height - this.size.height)),
      };
    }
    view(bounds = this.window()) {
      const t = this.transform(),
        a = this.area;
      return {
        ...t,
        tx: t.tx - bounds.x,
        ty: t.ty - bounds.y,
        frame: { ...this.size },
        side: this.side,
        mode: this.mode,
        progress: this.progress,
        clip: { x: a.x - bounds.x, y: a.y - bounds.y, width: a.width, height: a.height },
        pose: this.pose,
      };
    }
    distances(start, point) {
      const dx = point.x - start.x,
        dy = point.y - start.y;
      return {
        inward: this.side === 'left' ? dx : this.side === 'right' ? -dx : -dy,
        tangent: this.side === 'bottom' ? dx : dy,
      };
    }
    followEntry(start, point) {
      const { inward, tangent } = this.distances(start, point);
      if (!this.autonomous || inward > 18) return false;
      const area = this.area,
        half = this.source.width / 2;
      if (this.side === 'bottom') {
        this.from.tx = clamp(this.from.tx + tangent, area.x + half, area.x + area.width - half);
        start.x = point.x;
      } else {
        this.anchor = clamp(this.anchor + tangent, area.y + half, area.y + area.height - half);
        start.y = point.y;
      }
      if (inward < Math.abs(tangent)) Object.assign(start, point);
      return true;
    }
    grab(point, now) {
      this.tick(now);
      this.autonomous = false;
      this.transition = null;
      this.grabbed = {
        point: { ...point },
        local: inverse(this.transform(), point.x, point.y),
        progress: this.progress,
        angle: this.current.angle,
        distance:
          this.side === 'bottom'
            ? Math.max(40, this.current.ty - (this.area.y + this.area.height - this.source.height + this.hh / 2))
            : Math.max(80, this.source.width + this.hh) * Math.max(0.01, this.progress),
      };
    }
    drag(point) {
      const g = this.grabbed;
      if (!g) return false;
      const { inward, tangent } = this.distances(g.point, point);
      const slide = inward < 6 || (inward <= 18 && inward < Math.abs(tangent));
      const k = slide ? 1 : 1 - clamp(inward / g.distance, 0, 1);
      const angle = g.angle * k,
        c = Math.cos(angle),
        s = Math.sin(angle);
      const lx = (g.local.x - this.px) * (this.side === 'right' && this.mode === 'upward' ? -1 : 1);
      const ly = g.local.y - this.py;
      const side = this.side,
        a = this.area;
      const x = slide && side !== 'bottom' ? g.point.x : point.x;
      const y = slide && side === 'bottom' ? g.point.y : point.y;
      this.progress = g.progress * k;
      this.current = { tx: x - lx * c + ly * s, ty: y - lx * s - ly * c, angle };
      if (side === 'bottom')
        this.current.tx = clamp(this.current.tx, a.x + this.source.width / 2, a.x + a.width - this.source.width / 2);
      else
        this.current.ty = clamp(
          this.current.ty,
          a.y + this.hh / 2,
          a.y + a.height - this.source.height + this.hh / 2 + (this.source.height - this.hh) * this.progress,
        );
      return this.progress <= 0;
    }
    release() {
      const g = this.grabbed;
      this.grabbed = null;
      return !!g && this.progress < g.progress;
    }
    restored() {
      return { ...this.size, x: Math.round(this.current.tx - this.px), y: Math.round(this.current.ty - this.py) };
    }
  }
  return { Peek, inverse, forward, box, intersect, external, fitView };
});
