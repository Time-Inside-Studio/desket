const path = require('node:path');
const os = require('node:os');
const { Image: Encoder } = require('bun');
const { CharacterPack } = require('../character-pack.cjs');
const { pngDimensions } = require('../character-appearance.cjs');
const Author = require('./package-author.cjs');
const Files = require('./package-files.cjs');
const Contract = require('./package-contract.cjs');

type Entry = { path: string; bytes: number; sha256: string };
type Quality = 85 | 90 | 95 | 100;
type Group = { files: string[]; quality: Quality };
type Preset = 'balanced' | 'lossless';

function artwork(pack, index: Entry[], preset: Preset) {
  const appearance = pack.read('appearance');
  const catalog = pack.read('layerCatalog');
  const { assets, poses } = appearance.composition;
  const categories = new Map(catalog.assets.map(row => [row.id, row.category]));
  const bodies = new Set<string>();
  for (const pose of Object.values<any>(poses)) {
    for (const body of Object.values<any>(pose.bodies)) {
      bodies.add(body.default);
      if (body.shoes) bodies.add(body.shoes);
    }
  }
  const candidates = new Map<string, Quality>();
  const bindings = new Map<object, Set<string>>();
  function bind(owner, key: string, quality?: Quality) {
    const file = owner?.[key];
    if (typeof file !== 'string' || !/\.png$/i.test(file) || file.startsWith('workshop/')) return;
    if (!bindings.has(owner)) bindings.set(owner, new Set());
    bindings.get(owner).add(key);
    if (!quality) return;
    const previous = candidates.get(file);
    if (!previous || previous < quality) candidates.set(file, preset === 'lossless' ? 100 : quality);
  }
  for (const [id, asset] of Object.entries<any>(assets)) {
    const category = categories.get(id) ?? asset.category;
    const body = category ? category === 'body' : bodies.has(id);
    bind(asset, 'file', body ? 95 : 100);
  }
  for (const [id, pose] of Object.entries<any>(appearance.poses ?? {})) {
    for (const slot of Object.keys(pose.layers ?? {})) {
      bind(pose.layers, slot, Object.hasOwn(poses[id]?.bodies ?? {}, slot) ? 95 : 100);
    }
  }
  for (const frames of Object.values<any>(appearance.motion?.actions ?? {})) {
    if (Array.isArray(frames)) for (const key of Object.keys(frames)) bind(frames, key, candidates.get(frames[key]) ?? 100);
  }
  for (const scene of Object.values<any>(appearance.scenes ?? {})) bind(scene, 'file', 90);
  for (const row of catalog.assets) bind(row, 'thumbnail', 85);
  for (const key of ['safe', 'head', 'foamFront', 'foamBackSource']) bind(appearance.bath, key, 100);
  const { presentation } = pack.manifest;
  bind(presentation, 'avatar');
  bind(presentation, 'badge', 100);
  for (const key of Object.keys(presentation.toolbarActions ?? {})) bind(presentation.toolbarActions, key, 100);

  const documents = new Map<string, any>([
    ['character-pack.json', pack.manifest],
    [pack.manifest.entrypoints.appearance, appearance],
  ]);
  if (pack.manifest.entrypoints.layerCatalog) documents.set(pack.manifest.entrypoints.layerCatalog, catalog);
  for (const row of index) {
    const file = row.path.slice(8);
    if (documents.has(file) || !/\.json$/i.test(file)) continue;
    const text = Files.read(path.join(pack.root, file), Contract.LIMITS.character.file).toString('utf8');
    if (!/\.png|\\u/i.test(text)) continue;
    JSON.parse(text, (_key, value) => {
      if (typeof value === 'string' && /\.png$/i.test(value)) {
        candidates.delete(value);
        candidates.delete(value.replace(/^payload\//, ''));
      }
      return value;
    });
  }
  const groups = new Map<string, Group>();
  for (const row of index) {
    const file = row.path.slice(8);
    const quality = candidates.get(file);
    if (!quality) continue;
    const group = groups.get(row.sha256) ?? { files: [], quality };
    group.files.push(file);
    if (quality > group.quality) group.quality = quality;
    groups.set(row.sha256, group);
  }
  return { groups: [...groups.values()], documents, bindings };
}

async function encode(data: Buffer, quality: Quality, file: string) {
  const dimensions = pngDimensions(data, file, true);
  if (!dimensions) return;
  const { width, height } = dimensions;
  if (data[24] > 8 || width > 4096 || height > 4096) return;
  const encoder = new Encoder(data, { maxPixels: 4096 ** 2, autoOrient: false });
  const result = await encoder.webp(quality === 100 ? { lossless: true } : { quality }).buffer();
  Contract.need(encoder.width === width && encoder.height === height, 'pkg-artwork-size');
  return result.length < data.length ? result : undefined;
}

async function optimize(source: string, index: Entry[], preset: Preset) {
  const pack = new CharacterPack(source);
  const { groups, documents, bindings } = artwork(pack, index, preset);
  const names = new Set(index.map(row => row.path.slice(8).toLowerCase()));
  const replacements = new Map<string, string>();
  const report = { preset, encoded: 0, deduplicated: 0, savedBytes: 0 };
  for (let start = 0; start < groups.length; start += 4) {
    const batch = await Promise.all(groups.slice(start, start + 4).map(async ({ files, quality }) => {
      const data = Files.read(pack.file(files[0]), Contract.LIMITS.character.file);
      return { files, size: data.length, result: await encode(data, quality, files[0]) };
    }));
    for (const { files, size, result } of batch) {
      let target = files[0];
      const webp = target.slice(0, -4) + '.webp';
      if (result && !names.has(webp.toLowerCase()) && webp.length <= Contract.LIMITS.path - 8 && !Files.fs.existsSync(path.join(source, webp))) {
        Files.writeNew(path.join(source, webp), result);
        target = webp;
        names.add(webp.toLowerCase());
        report.encoded++;
        report.savedBytes += size - result.length;
      }
      report.deduplicated += files.length - 1;
      report.savedBytes += size * (files.length - 1);
      for (const file of files) {
        if (file === target) continue;
        replacements.set(file, target);
        Files.fs.unlinkSync(pack.file(file));
      }
    }
  }
  for (const [file, document] of documents) {
    let changed = false;
    const text = JSON.stringify(document, function (key, value) {
      if (!bindings.get(this)?.has(key) || !replacements.has(value)) return value;
      changed = true;
      return replacements.get(value);
    });
    if (changed) Files.atomic(pack.file(file), Buffer.from(text + '\n'));
  }
  return report;
}

async function publish(options, index: Entry[], preset: Preset) {
  const parent = Files.fs.realpathSync(os.tmpdir());
  const source = Files.fs.mkdtempSync(path.join(parent, 'desket-artwork-'));
  try {
    await Files.copyIndexed(options.source, source, index, { signal: options.signal });
    if (!options.validateContent) new CharacterPack(source).validate();
    const artwork = await optimize(source, index, preset);
    if (!options.validateContent) new CharacterPack(source).validate();
    const result = await Author.pack({ ...options, source });
    return { ...result, artwork };
  } finally {
    Files.removeOwned(parent, source);
  }
}

module.exports = { publish };
