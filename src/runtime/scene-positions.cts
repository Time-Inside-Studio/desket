const { createHash } = require('node:crypto');
const { join } = require('node:path');
const { atomic, read } = require('./platform/package-files.cjs');

type Position = [number, number];
const sceneryLayerIds = ['scenery:background', 'scenery:foreground', 'scenery:tea', 'scenery:food'];
export type SceneTransform = { position: Position; scale: number };
export type SceneMark = SceneTransform & { order?: string[] };
export type SceneLocks = { position: boolean; scale: boolean };
export type SceneLayer = {
  transform: SceneTransform;
  locks: SceneLocks;
  marks: Record<string, SceneMark>;
  hidden?: boolean;
  locked?: boolean;
};
export type SceneLayout = { locks: SceneLocks; layers: Record<string, SceneLayer>; order?: string[] };
const maxLayers = 24;
const maxLayoutBytes = 1024 * 1024;

function isPosition(value: unknown): value is Position {
  return Array.isArray(value) && value.length === 2 && [value[0], value[1]].every(part => Number.isFinite(part) && Math.abs(part) <= 1);
}

function scenePosition(root: string, scene: string, actor: string, position?: unknown): Position | null {
  const id = createHash('sha256').update(scene).update('\0').update(actor).digest('hex');
  const file = join(root, 'scene-positions', `${id}.json`);
  if (position !== undefined) {
    if (position !== null && !isPosition(position)) throw Error('Invalid scene position');
    atomic(file, Buffer.from(JSON.stringify(position), 'utf8'));
    return position as Position | null;
  }
  try {
    const value = JSON.parse(read(file, 128).toString('utf8'));
    return isPosition(value) ? value : null;
  } catch {
    return null;
  }
}

function sceneLayout(root: string, scene: string, ids: string[], update?: SceneLayout): SceneLayout {
  const id = createHash('sha256').update(scene).digest('hex');
  const file = join(root, 'scene-positions', `layout-${id}.json`);
  const emptyLocks = { position: false, scale: false };
  const validLocks = (value: SceneLocks) => typeof value?.position === 'boolean' && typeof value.scale === 'boolean';
  const validTransform = (value: SceneTransform) => isPosition(value?.position) && Number.isFinite(value.scale) && value.scale >= 0.25 && value.scale <= 3;
  function validMark(owner: string, mark: SceneMark) {
    if (!validTransform(mark)) return false;
    const { order } = mark;
    return order === undefined || (Array.isArray(order) && order.length <= maxLayers &&
      new Set(order).size === order.length && order.includes(owner) &&
      Array.from(order).every(key => typeof key === 'string' && key.length > 0 && key.length <= 100));
  }
  function validate(value: SceneLayout) {
    if (!validLocks(value?.locks) || !value.layers || Array.isArray(value.layers)) throw Error('Invalid scene layout');
    if (value.order !== undefined && (!Array.isArray(value.order) || value.order.length > ids.length ||
        new Set(value.order).size !== value.order.length || Array.from(value.order).some(key => !ids.includes(key)))) throw Error('Invalid scene layer order');
    const entries = Object.entries(value.layers);
    if (entries.length > maxLayers || entries.some(([key, layer]) =>
      !ids.includes(key) || !validLocks(layer?.locks) || !validTransform(layer.transform) ||
      (layer.locked !== undefined && typeof layer.locked !== 'boolean') ||
      (layer.hidden !== undefined && typeof layer.hidden !== 'boolean') || !layer.marks || Array.isArray(layer.marks) ||
      typeof layer.marks !== 'object' || Object.keys(layer.marks).length > 12 || Object.entries(layer.marks).some(([name, mark]) =>
        !name.trim() || name.length > 40 || /[\u0000-\u001f]/u.test(name) || !validMark(key, mark)))) throw Error('Invalid scene layer');
    return value;
  }
  let stored: SceneLayout | undefined;
  try { stored = JSON.parse(read(file, maxLayoutBytes).toString('utf8')); } catch { /* Legacy offset files are read below. */ }
  if (update !== undefined) {
    const value = validate(update);
    const otherLayers = Object.entries(stored?.layers ?? {}).filter(([key]) => !ids.includes(key));
    const previousOrder = Array.isArray(stored?.order) ? stored.order : [];
    const order = value.order ? mergeLayerOrder(previousOrder, value.order) : stored?.order;
    const bytes = Buffer.from(JSON.stringify({ ...value, order, layers: { ...Object.fromEntries(otherLayers), ...value.layers } }), 'utf8');
    if (bytes.length > maxLayoutBytes) throw Error('Scene layout exceeds the size limit');
    atomic(file, bytes);
    return value;
  }
  try {
    return validate({ ...stored, order: Array.isArray(stored?.order) ? stored.order.filter(key => ids.includes(key)) : undefined,
      layers: Object.fromEntries(Object.entries(stored!.layers).filter(([key]) => ids.includes(key))) } as SceneLayout);
  } catch {
    return { locks: emptyLocks, layers: Object.fromEntries(ids.flatMap(key => {
      const position = scenePosition(root, scene, key);
      return position ? [[key, { transform: { position, scale: 1 }, locks: emptyLocks, marks: {} }]] : [];
    })) };
  }
}

function mergeLayerOrder(previous: string[], current: string[]) {
  const moved = new Set(current);
  const replacements = current.values();
  return [...previous.map(key => moved.has(key) ? replacements.next().value : key), ...replacements];
}

function availableSceneMarks(layout: SceneLayout, actor: string) {
  const layer = layout.layers[actor];
  return layout.locks.position || layer?.locks.position || layer?.locked || layer?.hidden ? [] : Object.keys(layer?.marks ?? {});
}

function sceneWindowSize(area: { width: number; height: number }, preferred: number, canvas: [number, number] = [1920, 1080]) {
  const caption = 46;
  const ratio = canvas[0] / canvas[1];
  const width = Math.max(1, Math.floor(Math.min(preferred, area.width - 24, (area.height - caption - 24) * ratio)));
  return { width, height: caption + Math.round(width / ratio), useContentSize: true };
}

module.exports = { scenePosition, sceneLayout, sceneWindowSize, availableSceneMarks, sceneryLayerIds };
