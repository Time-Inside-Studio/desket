import type { Appearance, FrameAPI, SlotPatch } from '../shared/domain/appearance-frame.cts';

const { resolveAppearance, evaluateFrame }: FrameAPI = require('./appearance-frame.cjs');
const path = require('node:path');
const Files = require('./platform/package-files.cjs');
const Contract = require('./platform/package-contract.cjs');
const { strictJSON } = require('./platform/update-contract.cjs');
const { validateCharacterInfo, contained } = require('./character-pack.cjs');

const idPattern = /^[a-z][a-z0-9-]{0,79}$/;
const signalPattern = /^[a-z][a-zA-Z0-9.-]{0,79}$/;
const numericProperties = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity', 'order'] as const;
const slotProperties = ['attachment', 'visible', ...numericProperties];
const labelFields = ['name', 'description', 'localized'];
const maxCoordinate = 32768;
const maxDimension = 4096;
type Row = Record<string, unknown>;

function need(condition: unknown, location: string, message: string): asserts condition {
  if (!condition) throw new Error(`角色外观 ${location}：${message}`);
}

function record(value: unknown): value is Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

function fields(value: unknown, allowed: readonly string[], location: string): Row {
  need(record(value), location, '需要一个对象');
  need(Object.keys(value).every(key => allowed.includes(key)), location, '含有未知字段');
  return value;
}

function id(value: unknown): value is string {
  return typeof value === 'string' && idPattern.test(value) && !Object.hasOwn(Object.prototype, value);
}

function entries(value: unknown, location: string, max = 1024): [string, unknown][] {
  need(record(value), location, '需要一个按 ID 索引的对象');
  const items = Object.entries(value);
  need(items.length <= max && items.every(([key]) => id(key)), location, 'ID 或条目数量无效');
  return items;
}

function array(value: unknown, location: string, max: number, min = 0): unknown[] {
  need(Array.isArray(value) && value.length >= min && value.length <= max, location, '列表长度无效');
  return value;
}

function list(value: unknown, location: string, known: Set<string>): string[] {
  const items = array(value, location, known.size);
  need(items.every(item => typeof item === 'string' && known.has(item)) && new Set(items).size === items.length,
    location, '引用不存在或重复');
  return items as string[];
}

function number(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function integer(value: unknown, min: number, max: number): value is number {
  return number(value, min, max) && Number.isInteger(value);
}

function bool(value: unknown, location: string) {
  need(value === undefined || typeof value === 'boolean', location, '需要布尔值');
}

function point(value: unknown, location: string, width = maxCoordinate, height = width) {
  need(Array.isArray(value) && value.length === 2 && number(value[0], 0, width) && number(value[1], 0, height),
    location, '坐标超出范围');
}

function text(value: unknown, limit: number, name: boolean) {
  return typeof value === 'string' && value.length <= limit && (name ? !!value.trim() && !/[\u0000-\u001f]/.test(value) : !value.includes('\0'));
}

function labels(row: Row, location: string) {
  need(text(row.name, 80, true), location, '名称无效');
  need(row.description === undefined || text(row.description, 2000, false), location, '描述无效');
  if (row.localized === undefined) return;
  need(record(row.localized) && Object.keys(row.localized).length <= 64, location, '多语言字段无效');
  for (const [language, value] of Object.entries(row.localized)) {
    const translation = fields(value, ['name', 'description'], location + '.localized');
    let canonical;
    try { [canonical] = Intl.getCanonicalLocales(language); } catch { /* Report the field below. */ }
    need(canonical === language && Object.keys(translation).length > 0 &&
      (translation.name === undefined || text(translation.name, 80, true)) &&
      (translation.description === undefined || text(translation.description, 2000, false)),
    location, '语言标签或翻译无效');
  }
}

function numberProperty(property: string, value: unknown) {
  if (property === 'opacity') return number(value, 0, 1);
  if (property === 'scaleX' || property === 'scaleY') return number(value, -32, 32);
  if (property === 'order') return integer(value, -1024, 1024);
  if (property === 'rotation') return number(value, -36000, 36000);
  return number(value, -maxCoordinate, maxCoordinate);
}

function validateAppearance(input: unknown): Appearance {
  const root = fields(input, ['version', 'defaultPose', 'assets', 'slots', 'poses', 'outfits',
    'variantGroups', 'presets', 'clips', 'motionBindings'], '根');
  need(root.version === 1, 'version', '需要统一外观文档版本 1');
  const assets = new Map<string, { width: number; height: number }>();
  for (const [key, value] of entries(root.assets, 'assets', 4096)) {
    const at = 'assets.' + key;
    const asset = fields(value, ['file', 'width', 'height', 'restricted'], at);
    need(typeof asset.file === 'string' && /\.(?:png|webp)$/i.test(asset.file) &&
      asset.file.length <= 232 && !/[\\:%?#\u0000-\u001f]/.test(asset.file) &&
      asset.file.split('/').every(part => part && part !== '.' && part !== '..'), at, '需要包内静态 PNG 或 WebP 图片路径');
    need(integer(asset.width, 1, maxDimension) && integer(asset.height, 1, maxDimension), at, '素材尺寸无效');
    bool(asset.restricted, at);
    assets.set(key, { width: asset.width, height: asset.height });
  }

  const slots = new Map<string, Set<string>>();
  for (const [key, value] of entries(root.slots, 'slots', 128)) {
    const at = 'slots.' + key;
    const slot = fields(value, [...labelFields, 'attachments', 'defaultAttachment'], at);
    labels(slot, at);
    const semantics = array(slot.attachments, at, 128, 1);
    need(semantics.every(id) && new Set(semantics).size === semantics.length &&
      typeof slot.defaultAttachment === 'string' && semantics.includes(slot.defaultAttachment), at, '贴图语义或默认贴图无效');
    slots.set(key, new Set(semantics as string[]));
  }

  function patches(value: unknown, order: Set<string>, location: string) {
    for (const [key, item] of entries(value, location, order.size)) {
      const at = location + '.' + key;
      need(order.has(key), at, '槽位不在此姿态的叠放顺序中');
      if (item === null) continue;
      const patch = fields(item, [...slotProperties, 'attachments'], at) as SlotPatch;
      bool(patch.visible, at);
      const semantics = slots.get(key);
      const knownAttachment = (name: unknown) => name === null || typeof name === 'string' && semantics.has(name);
      need(patch.attachment === undefined || knownAttachment(patch.attachment), at, '贴图语义不在槽位中');
      for (const property of numericProperties) {
        need(patch[property] === undefined || numberProperty(property, patch[property]), at + '.' + property, '数值超出范围');
      }
      if (patch.attachments === undefined) continue;
      for (const [semantic, value] of entries(patch.attachments, at + '.attachments', semantics.size)) {
        need(semantics.has(semantic), at, '贴图语义不在槽位中');
        if (value === null) continue;
        const binding = fields(value, ['asset', 'x', 'y', 'width', 'height', 'pivot'], at);
        const asset = typeof binding.asset === 'string' ? assets.get(binding.asset) : undefined;
        need(asset && numberProperty('x', binding.x) && numberProperty('y', binding.y) &&
          (binding.width === undefined || number(binding.width, 0.01, maxDimension)) &&
          (binding.height === undefined || number(binding.height, 0.01, maxDimension)), at, '贴图资源或几何无效');
        if (binding.pivot !== undefined) point(binding.pivot, at + '.pivot', asset.width, asset.height);
      }
    }
  }

  const poses = new Map<string, Set<string>>();
  const anchors = new Set<string>();
  for (const [key, value] of entries(root.poses, 'poses', 32)) {
    const at = 'poses.' + key;
    const pose = fields(value, [...labelFields, 'width', 'height', 'defaultOutfit', 'order', 'slots',
      'anchors', 'touchRegions', 'touchFallback'], at);
    labels(pose, at);
    need(integer(pose.width, 1, maxDimension) && integer(pose.height, 1, maxDimension), at, '姿态画布尺寸无效');
    const order = new Set(list(pose.order, at + '.order', new Set(slots.keys())));
    need(order.size > 0, at, '需要至少一个槽位');
    poses.set(key, order);
    patches(pose.slots, order, at + '.slots');
    for (const [anchor, pointValue] of entries(pose.anchors, at + '.anchors', 64)) {
      point(pointValue, at + '.anchors.' + anchor, pose.width, pose.height);
      anchors.add(anchor);
    }
    need(Object.hasOwn(pose.anchors as object, 'feet') && Object.hasOwn(pose.anchors as object, 'speech'), at, '需要 feet 与 speech 锚点');
    const regions = new Set<string>();
    for (const value of array(pose.touchRegions === undefined ? [] : pose.touchRegions, at + '.touchRegions', 64)) {
      const region = fields(value, ['id', 'points'], at + '.touchRegions');
      need(id(region.id) && !regions.has(region.id), at, '触摸区 ID 无效或重复');
      const vertices = array(region.points, at + '.touchRegions.' + region.id, 64, 3);
      for (const vertex of vertices) point(vertex, at + '.touchRegions.' + region.id, pose.width, pose.height);
      const polygon = vertices as [number, number][];
      const doubleArea = polygon.reduce((area, [x, y], index) => {
        const [nextX, nextY] = polygon[(index + 1) % polygon.length];
        return area + x * nextY - nextX * y;
      }, 0);
      need(Math.abs(doubleArea) > 0, at, '触摸区多边形面积须大于零');
      regions.add(region.id);
    }
    need(pose.touchFallback === undefined || typeof pose.touchFallback === 'string' && regions.has(pose.touchFallback),
      at, '触摸兜底区域未定义');
  }
  need(typeof root.defaultPose === 'string' && poses.has(root.defaultPose), 'defaultPose', '默认姿态未定义');

  function overrides(value: unknown, location: string) {
    const items = entries(value, location, poses.size);
    need(items.length > 0, location, '需要至少一个姿态绑定');
    for (const [key, value] of items) {
      need(poses.has(key), location, '姿态未定义');
      patches(value, poses.get(key), location + '.' + key);
    }
  }

  const outfits = new Set<string>();
  for (const [key, value] of entries(root.outfits, 'outfits', 256)) {
    const at = 'outfits.' + key;
    const row = fields(value, [...labelFields, 'restricted', 'poses'], at);
    labels(row, at);
    bool(row.restricted, at);
    overrides(row.poses, at + '.poses');
    outfits.add(key);
  }

  const groups = new Map<string, Set<string>>();
  for (const value of array(root.variantGroups === undefined ? [] : root.variantGroups, 'variantGroups', 32)) {
    const row = fields(value, [...labelFields, 'id', 'default', 'options'], 'variantGroups');
    need(id(row.id) && !groups.has(row.id), 'variantGroups', '部件组 ID 无效或重复');
    const at = 'variantGroups.' + row.id;
    labels(row, at);
    const options = new Set<string>();
    for (const [key, value] of entries(row.options, at + '.options', 64)) {
      const option = fields(value, [...labelFields, 'restricted', 'poses', 'outfits'], at + '.' + key);
      labels(option, at + '.' + key);
      bool(option.restricted, at + '.' + key);
      if (option.outfits !== undefined) list(option.outfits, at + '.' + key, outfits);
      overrides(option.poses, at + '.' + key + '.poses');
      options.add(key);
    }
    need(row.default === null || typeof row.default === 'string' && options.has(row.default), at, '默认选项未定义');
    groups.set(row.id, options);
  }

  for (const [key, value] of entries(root.presets === undefined ? {} : root.presets, 'presets')) {
    const at = 'presets.' + key;
    const row = fields(value, [...labelFields, 'outfit', 'variants'], at);
    labels(row, at);
    need(typeof row.outfit === 'string' && outfits.has(row.outfit), at, '服装未定义');
    for (const [group, option] of entries(row.variants, at + '.variants', groups.size)) {
      need(groups.has(group) && (option === null || typeof option === 'string' && groups.get(group).has(option)),
        at, '部件组或选项未定义');
    }
  }

  const clips = new Set<string>();
  let keyframes = 0;
  for (const [key, value] of entries(root.clips === undefined ? {} : root.clips, 'clips', 256)) {
    const at = 'clips.' + key;
    const clip = fields(value, [...labelFields, 'duration', 'playback', 'fps', 'tracks'], at);
    labels(clip, at);
    need(integer(clip.duration, 1, 3600000) && ['loop', 'once', 'hold'].includes(clip.playback as string) &&
      (clip.fps === undefined || integer(clip.fps, 1, 120)), at, '时长、帧率或播放方式无效');
    const targets = new Set<string>();
    for (const value of array(clip.tracks, at + '.tracks', 256, 1)) {
      const track = fields(value, ['target', 'interpolation', 'keys'], at + '.tracks');
      const target = fields(track.target, ['slot', 'anchor', 'property'], at + '.target');
      const { slot, anchor, property } = target;
      const isAnchor = typeof anchor === 'string' && slot === undefined && anchors.has(anchor);
      const isSlot = typeof slot === 'string' && anchor === undefined && slots.has(slot);
      need(typeof property === 'string' && (isAnchor && ['x', 'y'].includes(property) ||
        isSlot && slotProperties.includes(property)), at, '轨道目标无效');
      const targetKey = (isAnchor ? 'anchor.' + anchor : 'slot.' + slot) + '.' + property;
      need(!targets.has(targetKey), at, '轨道目标重复：' + targetKey);
      targets.add(targetKey);
      const discrete = ['attachment', 'visible', 'order'].includes(property);
      need(track.interpolation === undefined || track.interpolation === 'step' ||
        !discrete && track.interpolation === 'linear', at, '插值方式与轨道属性不匹配');
      let previous = -1;
      for (const value of array(track.keys, at + '.keys', 4096, 1)) {
        const frame = fields(value, ['time', 'value'], at + '.keys');
        need(++keyframes <= 25000 && integer(frame.time, previous + 1, clip.duration), at, '关键帧时间或数量无效');
        previous = frame.time;
        if (property === 'attachment') {
          need(frame.value === null || typeof frame.value === 'string' && slots.get(slot as string).has(frame.value),
            at, '轨道引用了未知贴图语义');
        } else if (property === 'visible') {
          need(typeof frame.value === 'boolean', at, '显隐轨道需要布尔值');
        } else {
          need(numberProperty(property, frame.value), at, '关键帧数值超出范围');
        }
      }
    }
    clips.add(key);
  }

  function bindings(value: unknown, location: string) {
    need(record(value) && Object.keys(value).length <= 256, location, '动作映射无效');
    for (const [signal, clip] of Object.entries(value)) {
      need(signalPattern.test(signal) && !Object.hasOwn(Object.prototype, signal) &&
        typeof clip === 'string' && clips.has(clip), location, '信号无效或动作未定义');
    }
  }

  const model = root as unknown as Appearance;
  if (root.motionBindings !== undefined) {
    const row = fields(root.motionBindings, ['default', 'poses'], 'motionBindings');
    if (row.default !== undefined) bindings(row.default, 'motionBindings.default');
    for (const [pose, value] of entries(row.poses === undefined ? {} : row.poses, 'motionBindings.poses', poses.size)) {
      const at = 'motionBindings.poses.' + pose;
      need(poses.has(pose), at, '姿态未定义');
      const byPose = fields(value, ['default', 'outfits'], at);
      if (byPose.default !== undefined) bindings(byPose.default, at + '.default');
      const outfitBindings = byPose.outfits === undefined ? {} : byPose.outfits;
      for (const [outfit, signals] of entries(outfitBindings, at + '.outfits', outfits.size)) {
        need(outfits.has(outfit) && Object.hasOwn(model.outfits[outfit].poses, pose), at, '服装缺少此姿态');
        bindings(signals, at + '.outfits.' + outfit);
      }
    }
  }

  for (const [pose, layout] of Object.entries(model.poses)) {
    const selected = outfits.has(layout.defaultOutfit) && model.outfits[layout.defaultOutfit];
    need(selected && !selected.restricted && Object.hasOwn(selected.poses, pose),
      'poses.' + pose, '默认服装需要普通模式可用的姿态绑定');
    const frame = evaluateFrame(resolveAppearance(model, { pose }));
    need(frame.layers.length > 0, 'poses.' + pose, '普通模式默认造型需要至少一层可见素材');
  }
  return model;
}

function pngDimensions(bytes: Buffer, location: string, forEncoding = false) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  need(bytes.length >= 45 && bytes.subarray(0, 8).equals(signature) && bytes.readUInt32BE(8) === 13 &&
    bytes.toString('ascii', 12, 16) === 'IHDR', location, 'PNG 文件头无效');
  let hasData = false;
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(offset);
    const kind = bytes.toString('ascii', offset + 4, offset + 8);
    offset += size + 12;
    if (forEncoding && ['acTL', 'iCCP', 'eXIf'].includes(kind)) return;
    need(offset <= bytes.length && kind !== 'acTL', location, '需要完整的静态 PNG');
    if (kind === 'IDAT') hasData = true;
    if (kind === 'IEND' && size === 0 && hasData && offset === bytes.length) {
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    }
  }
  throw new Error('角色外观 ' + location + '：PNG 文件不完整');
}

function webpDimensions(bytes: Buffer, location: string) {
  const invalid = '需要完整的静态 WebP';
  need(bytes.length >= 26 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.readUInt32LE(4) === bytes.length - 8 &&
    bytes.toString('ascii', 8, 12) === 'WEBP', location, invalid);
  let canvas: { width: number; height: number } | undefined;
  let image: typeof canvas;
  for (let offset = 12; offset < bytes.length;) {
    need(offset + 8 <= bytes.length, location, invalid);
    const kind = bytes.toString('ascii', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    offset = start + size + (size % 2);
    need(offset <= bytes.length && kind !== 'ANIM' && kind !== 'ANMF', location, invalid);
    if (kind === 'VP8X') {
      need(start === 20 && size === 10 && !(bytes[start] & 2), location, invalid);
      canvas = { width: bytes.readUIntLE(start + 4, 3) + 1, height: bytes.readUIntLE(start + 7, 3) + 1 };
    } else if (kind === 'VP8L') {
      need(!image && size > 5 && bytes[start] === 0x2f && !(bytes[start + 4] & 0xe0), location, invalid);
      const bits = bytes.readUInt32LE(start + 1);
      image = { width: (bits & 16383) + 1, height: ((bits >>> 14) & 16383) + 1 };
    } else if (kind === 'VP8 ') {
      need(!image && size > 10 && !(bytes[start] & 1) && bytes.readUIntBE(start + 3, 3) === 0x9d012a, location, invalid);
      image = { width: bytes.readUInt16LE(start + 6) & 16383, height: bytes.readUInt16LE(start + 8) & 16383 };
    }
  }
  need(image && (!canvas || (canvas.width === image.width && canvas.height === image.height)), location, invalid);
  return image;
}

function readAppearanceSource(directory: string) {
  const root = Files.safe(path.resolve(directory), { directory: true });
  function file(relative: string) {
    Contract.relative(relative, { payload: false });
    const name = path.join(root, relative);
    need(contained(root, name), '素材', '路径须位于角色目录');
    return name;
  }
  function checkFile(relative: string) {
    need(Files.fs.statSync(Files.safe(file(relative))).isFile(), '清单', '资源须为文件');
  }
  const manifest = Contract.parse(Files.read(file('character-pack.json'), 64 * 1024));
  require('./validation.cjs').assert('characterManifestV3', manifest, '请选择内容格式为 v3 的角色目录');
  validateCharacterInfo(manifest, ['appearance', 'profile', 'persona', 'behavior']);
  need(['runtime', 'capabilities'].every(key => !Object.hasOwn(manifest, key)) &&
    ['appearanceRules', 'interactionRules', 'authoring', 'presets', 'wardrobe', 'clothing']
      .every(key => !Object.hasOwn(manifest.entrypoints, key)), '清单', 'v3 需要将角色外观集中在 appearance 入口');
  for (const [entry, relative] of Object.entries<string>(manifest.entrypoints)) {
    if (entry !== 'appearance') checkFile(relative);
  }
  for (const relative of [manifest.presentation.avatar, manifest.presentation.voice, manifest.presentation.badge,
    ...Object.values<string>(manifest.presentation.stageVoices ?? {}), ...Object.values<string>(manifest.presentation.toolbarActions ?? {})]) {
    if (relative) checkFile(relative);
  }
  const model = validateAppearance(strictJSON(Files.read(file(manifest.entrypoints.appearance), 4 * 1024 * 1024)));
  const dimensions = new Map<string, { width: number; height: number }>();
  for (const [id, asset] of Object.entries(model.assets)) {
    const location = 'assets.' + id;
    let actual = dimensions.get(asset.file);
    if (!actual) {
      const inspect = /\.webp$/i.test(asset.file) ? webpDimensions : pngDimensions;
      actual = inspect(Files.read(file(asset.file), Contract.LIMITS.character.file), location);
      need(actual, location, '需要静态图片');
      dimensions.set(asset.file, actual);
    }
    need(actual.width === asset.width && actual.height === asset.height, location,
      /\.webp$/i.test(asset.file) ? '清单尺寸与 WebP 文件不一致' : '清单尺寸与 PNG 文件不一致');
  }
  return { manifest, model };
}

module.exports = { validateAppearance, readAppearanceSource, pngDimensions };
