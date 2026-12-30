// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DesketAnchors = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const names = Object.freeze({
    feet: '脚底',
    speech: '发言',
    head: '头顶承托',
    grip: '拖拽抓取',
    edgeLeft: '左边探头',
    edgeRight: '右边探头',
    edgeBottom: '底边冒头',
    badge: '徽章参考',
    toolbar: '工具栏参考',
    composer: '输入框参考',
  });
  const defaults = {
    feet: { x: 0.5, y: 1 },
    speech: { x: 0.5, y: 0.08 },
    head: { x: 0.5, y: 0.06 },
    grip: { x: 0.5, y: 0.12 },
    edgeLeft: { x: 0.15, y: 0.16 },
    edgeRight: { x: 0.85, y: 0.16 },
    edgeBottom: { x: 0.5, y: 0.18 },
    badge: { x: 1, y: 0.5 },
    toolbar: { x: 0.5, y: 1 },
    composer: { x: 0.5, y: 1 },
  };
  const own = (o, k) => Object.hasOwn(o || {}, k),
    plain = (o) => o && typeof o === 'object' && !Array.isArray(o),
    point = (p) =>
      plain(p) &&
      Object.keys(p).every((k) => ['x', 'y'].includes(k)) &&
      ['x', 'y'].every((k) => Number.isFinite(p[k]) && p[k] >= 0 && p[k] <= 1);
  const safeKey = (k) =>
    typeof k === 'string' && k.length > 0 && k.length <= 160 && !['__proto__', 'constructor', 'prototype'].includes(k);
  function profile(p) {
    if (!plain(p) || Object.keys(p).some((k) => !own(names, k)) || Object.values(p).some((v) => !point(v)))
      throw Error('锚点名称或坐标无效（坐标范围0–1）');
    return p;
  }
  // Optional appearance.composition.anchorProfiles. Nested maps avoid parsing
  // arbitrary IDs with a delimiter; old pose.anchors remains readable.
  function validate(value) {
    if (value === undefined) return;
    if (
      !plain(value) ||
      value.version !== 1 ||
      Object.keys(value).some((k) => !['version', 'defaults', 'poses'].includes(k))
    )
      throw Error('锚点配置版本无效');
    profile(value.defaults || {});
    if (value.poses !== undefined && !plain(value.poses)) throw Error('姿态锚点配置无效');
    for (const [pose, p] of Object.entries(value.poses || {})) {
      if (!safeKey(pose) || !plain(p) || Object.keys(p).some((k) => !['defaults', 'outfits'].includes(k)))
        throw Error('姿态锚点无效：' + pose);
      profile(p.defaults || {});
      if (p.outfits !== undefined && !plain(p.outfits)) throw Error('衣装锚点无效');
      for (const [outfit, o] of Object.entries(p.outfits || {})) {
        if (!safeKey(outfit) || !plain(o) || Object.keys(o).some((k) => !['defaults', 'states'].includes(k)))
          throw Error('衣装锚点无效：' + outfit);
        profile(o.defaults || {});
        if (o.states !== undefined && !plain(o.states)) throw Error('子状态锚点无效');
        for (const [id, s] of Object.entries(o.states || {})) {
          if (!safeKey(id)) throw Error('子状态标识无效');
          profile(s);
        }
      }
    }
  }
  function resolve(appearance, { pose = 'standing', outfit = '', substate = 'original' } = {}) {
    const c = appearance?.composition || {},
      v = c.anchorProfiles;
    validate(v);
    const p = v?.poses?.[pose],
      o = p?.outfits?.[outfit];
    const legacy = c.poses?.[pose]?.anchors || {},
      result = {};
    for (const source of [legacy, v?.defaults, p?.defaults, o?.defaults, o?.states?.[substate]])
      for (const [key, value] of Object.entries(source || {}))
        if (own(names, key) && point(value)) result[key] = { ...value };
    return result; // Missing points intentionally use each existing consumer's fallback.
  }
  function transform(
    p,
    box,
    { flip = false, angle = 0, pivot = { x: box.x + box.width / 2, y: box.y + box.height / 2 } } = {},
  ) {
    const x = box.x + (flip ? 1 - p.x : p.x) * box.width,
      y = box.y + p.y * box.height,
      r = (angle * Math.PI) / 180,
      dx = x - pivot.x,
      dy = y - pivot.y;
    return { x: pivot.x + dx * Math.cos(r) - dy * Math.sin(r), y: pivot.y + dx * Math.sin(r) + dy * Math.cos(r) };
  }
  function project(appearance, state, box, options) {
    return Object.fromEntries(
      Object.entries(resolve(appearance, state)).map(([key, p]) => [key, transform(p, box, options)]),
    );
  }
  function set(appearance, scope, key, value) {
    if (
      !own(names, key) ||
      !point(value) ||
      !['default', 'pose', 'outfit', 'state'].includes(scope.level) ||
      ['pose', 'outfit', 'substate'].some((k) => scope[k] !== undefined && !safeKey(scope[k]))
    )
      throw Error('锚点或作用范围无效');
    const next = structuredClone(appearance);
    validate(next.composition.anchorProfiles);
    const v = (next.composition.anchorProfiles ||= { version: 1, defaults: {}, poses: {} });
    let target = (v.defaults ||= {});
    if (scope.level !== 'default') {
      if (!scope.pose) throw Error('请选择姿态');
      const p = ((v.poses ||= {})[scope.pose] ||= { defaults: {}, outfits: {} });
      target = p.defaults ||= {};
      if (['outfit', 'state'].includes(scope.level)) {
        if (!scope.outfit) throw Error('请选择衣装');
        const o = ((p.outfits ||= {})[scope.outfit] ||= { defaults: {}, states: {} });
        target = o.defaults ||= {};
        if (scope.level === 'state') {
          if (!scope.substate || scope.substate === 'original') throw Error('请选择实际子状态');
          target = (o.states ||= {})[scope.substate] ||= {};
        }
      }
    }
    target[key] = { ...value };
    validate(v);
    return next;
  }
  function unset(appearance, scope, key) {
    if (
      !own(names, key) ||
      !['default', 'pose', 'outfit', 'state'].includes(scope.level) ||
      ['pose', 'outfit', 'substate'].some((k) => scope[k] !== undefined && !safeKey(scope[k]))
    )
      throw Error('锚点作用范围无效');
    const next = structuredClone(appearance),
      v = next.composition?.anchorProfiles;
    validate(v);
    const p = v?.poses?.[scope.pose],
      o = p?.outfits?.[scope.outfit],
      target =
        scope.level === 'default'
          ? v?.defaults
          : scope.level === 'pose'
            ? p?.defaults
            : scope.level === 'outfit'
              ? o?.defaults
              : o?.states?.[scope.substate];
    if (target && own(target, key)) delete target[key];
    return next;
  }
  function validateExtension(patch, base) {
    const v = patch.composition?.anchorProfiles;
    if (!v) return;
    validate(v);
    if (Object.keys(v.defaults || {}).length) throw Error('素材扩展不能覆盖角色默认锚点');
    for (const [pose, p] of Object.entries(v.poses || {})) {
      if (Object.keys(p.defaults || {}).length) throw Error('素材扩展不能覆盖姿态默认锚点');
      for (const outfit of Object.keys(p.outfits || {}))
        if (!patch.composition?.poses?.[pose]?.bodies?.[outfit] || base?.composition?.poses?.[pose]?.bodies?.[outfit])
          throw Error('扩展锚点必须属于本扩展新增的衣装：' + outfit);
    }
  }
  function mergeExtension(appearance, patch) {
    validateExtension(patch, appearance);
    const next = structuredClone(appearance);
    if (!patch.composition?.anchorProfiles) return next;
    const v = (next.composition.anchorProfiles ||= { version: 1, defaults: {}, poses: {} });
    for (const [pose, p] of Object.entries(patch.composition.anchorProfiles.poses || {})) {
      const to = ((v.poses ||= {})[pose] ||= { defaults: {}, outfits: {} });
      for (const [outfit, o] of Object.entries(p.outfits || {})) {
        if (own(to.outfits, outfit)) throw Error('扩展锚点重复：' + outfit);
        (to.outfits ||= {})[outfit] = structuredClone(o);
      }
    }
    return next;
  }
  return {
    names,
    defaults,
    point,
    profile,
    validate,
    resolve,
    transform,
    project,
    set,
    unset,
    validateExtension,
    mergeExtension,
  };
});
