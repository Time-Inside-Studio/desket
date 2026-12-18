import type { Appearance, FrameAPI, SlotPatch } from '../../src/shared/domain/appearance-frame.cts';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveAppearance, evaluateFrame }: FrameAPI = require('../../dist/runtime/appearance-frame.cjs');
const { validateAppearance }: { validateAppearance: (value: unknown) => Appearance } =
  require('../../dist/runtime/character-appearance.cjs');
const { run } = require('../../dist/runtime/platform/package-cli.cjs');

function bind(asset: string, x = 0, y = 0) {
  return { asset, x, y };
}

function portrait(): Appearance {
  return {
    version: 1, defaultPose: 'standing',
    assets: { base: { file: 'body.png', width: 1, height: 1 } },
    slots: { body: { name: '身体', defaultAttachment: 'base', attachments: ['base'] } },
    poses: {
      standing: {
        name: '站姿', width: 100, height: 200, defaultOutfit: 'base', order: ['body'],
        slots: { body: { attachments: { base: bind('base') } } },
        anchors: { feet: [50, 200], speech: [60, 25] },
        touchRegions: [{ id: 'body', points: [[0, 0], [100, 0], [0, 200]] }],
        touchFallback: 'body',
      },
    },
    outfits: { base: { name: '默认外观', poses: { standing: {} } } },
  };
}

function animation() {
  const model = portrait();
  model.assets.next = { ...model.assets.base, file: 'next.png' };
  model.slots.body.attachments.push('next');
  model.poses.standing.slots.body.attachments.next = bind('next');
  model.clips = {
    turn: {
      name: '回头', duration: 120, playback: 'once', fps: 30, tracks: [
        { target: { slot: 'body', property: 'attachment' }, keys: [{ time: 40, value: 'next' }] },
        { target: { slot: 'body', property: 'opacity' }, interpolation: 'linear',
          keys: [{ time: 40, value: 1 }, { time: 100, value: 0.4 }] },
        { target: { anchor: 'speech', property: 'x' }, keys: [{ time: 40, value: 80 }] },
      ],
    },
  };
  return model;
}

test('static portrait resolves a single layer and breathes around the feet anchor', () => {
  const model = validateAppearance(portrait());
  const resolved = resolveAppearance(model, { pose: 'missing', outfit: 'missing' });
  const start = evaluateFrame(resolved);
  assert.deepEqual(start.layers, [{ slot: 'body', asset: 'base', opacity: 1, matrix: [1, 0, 0, 1, 0, 0] }]);
  assert.equal(start.touchFallback, 'body');
  const next = evaluateFrame(resolved, { elapsed: 1300 });
  assert.deepEqual(next.anchors.feet, start.anchors.feet);
  assert.ok(next.anchors.speech[1] < start.anchors.speech[1]);
  assert.equal(next.touchRegions[0].points[0][1], next.layers[0].matrix[5]);
  assert.deepEqual(evaluateFrame(resolved, { elapsed: 1300 }), next);
});

test('layer order, outfit bindings, independent variants and performance clips compose in a shared frame', () => {
  const model = portrait();
  const pose = model.poses.standing;
  function slot(id: string, semantics: Record<string, string>) {
    const attachments = Object.fromEntries(Object.entries(semantics).map(([key, asset]) => {
      model.assets[asset] ??= { ...model.assets.base, file: asset + '.png' };
      return [key, bind(asset)];
    }));
    const ids = Object.keys(semantics);
    model.slots[id] = { name: id, defaultAttachment: ids[0], attachments: ids };
    pose.slots[id] = { attachments };
    pose.order.push(id);
  }
  slot('hand', { base: 'hand' });
  slot('eyes', { open: 'open', blink: 'blink' });
  slot('mouth', { base: 'closed', 'talk-1': 'half' });
  slot('hat', { base: 'hat' });
  pose.slots.hat.visible = false;
  model.assets.glove = { ...model.assets.base, file: 'glove.png' };
  model.assets.private = { ...model.assets.base, file: 'private.png', restricted: true };
  model.slots.hand.attachments.push('special');
  model.outfits.work = {
    name: '工作服',
    poses: { standing: { hand: { attachments: { base: bind('glove', 3, 4), special: bind('private') } } } },
  };
  const hat: SlotPatch = { visible: true, order: 1 };
  model.variantGroups = [{
    id: 'headwear', name: '头饰', default: null,
    options: { helmet: { name: '安全帽', outfits: ['work'], poses: { standing: { hat } } } },
  }, {
    id: 'detail', name: '细节', default: null,
    options: { special: { name: '特殊图层', restricted: true, poses: { standing: { hand: { attachment: 'special' } } } } },
  }];
  model.presets = { workday: { name: '上班', outfit: 'work', variants: { headwear: 'helmet', detail: 'special' } } };
  model.clips = {
    wave: { name: '挥手', duration: 100, playback: 'once',
      tracks: [{ target: { slot: 'hand', property: 'rotation' }, keys: [{ time: 0, value: 90 }] }] },
    detail: { name: '细节', duration: 100, playback: 'hold',
      tracks: [{ target: { slot: 'hand', property: 'attachment' }, keys: [{ time: 0, value: 'special' }] }] },
    idle: { name: '待机', duration: 100, playback: 'loop',
      tracks: [{ target: { slot: 'hand', property: 'opacity' }, keys: [{ time: 0, value: 0.5 }] }] },
    work: { name: '工作待机', duration: 100, playback: 'loop',
      tracks: [{ target: { slot: 'hand', property: 'opacity' }, keys: [{ time: 0, value: 0.75 }] }] },
  };
  model.motionBindings = { default: { idle: 'idle' }, poses: { standing: { outfits: { work: { idle: 'work' } } } } };
  validateAppearance(model);
  const standard = resolveAppearance(model, { preset: 'workday' });
  assert.equal(standard.variants.headwear, 'helmet');
  assert.equal(standard.variants.detail, null);
  const frame = evaluateFrame(standard, {
    blink: { signal: 'blink', elapsed: 0 }, mouth: { signal: 'talk', elapsed: 115 },
    action: { clip: 'wave', elapsed: 50 },
  });
  assert.deepEqual(frame.layers.map(layer => layer.asset), ['base', 'glove', 'hat', 'blink', 'half']);
  const hand = frame.layers[1];
  assert.equal(hand.opacity, 0.75);
  assert.ok(Math.abs(hand.matrix[0]) < 1e-10);
  assert.deepEqual(hand.matrix.slice(1, 3), [1, -1]);
  assert.deepEqual(hand.matrix.slice(4), [4, 4]);
  assert.equal(evaluateFrame(standard, { action: { clip: 'detail', elapsed: 0 } }).layers[1].asset, 'glove');
  const full = resolveAppearance(model, { preset: 'workday', allowRestricted: true });
  assert.equal(evaluateFrame(full).layers[1].asset, 'private');
  const override = resolveAppearance(model, { preset: 'workday', variants: { headwear: null } });
  assert.equal(evaluateFrame(override).layers.some(layer => layer.slot === 'hat'), false);
});

test('integer-keyed flipbook samples switches, interpolation and playback boundaries', () => {
  const model = animation();
  const sample = (elapsed: number) => evaluateFrame(resolveAppearance(validateAppearance(model)),
    { action: { clip: 'turn', elapsed } });
  assert.equal(sample(39).layers[0].asset, 'base');
  assert.equal(sample(40).layers[0].asset, 'next');
  assert.equal(sample(70).layers[0].opacity, 0.7);
  assert.equal(sample(70).anchors.speech[0], 80);
  assert.equal(sample(120).layers[0].asset, 'base');
  model.clips.turn.playback = 'loop';
  assert.equal(sample(120).layers[0].asset, 'base');
  assert.equal(sample(160).layers[0].asset, 'next');
  model.clips.turn.playback = 'hold';
  assert.equal(sample(121).layers[0].opacity, 0.4);
});

test('validation reports invalid references, timelines and ordinary defaults', () => {
  assert.throws(() => validateAppearance({ version: 1, composition: {} }), /未知字段/);
  const missing = portrait();
  missing.poses.standing.slots.body.attachments.base.asset = 'absent';
  assert.throws(() => validateAppearance(missing), /贴图资源/);
  const restricted = portrait();
  restricted.assets.base.restricted = true;
  assert.throws(() => validateAppearance(restricted), /普通模式默认造型/);
  const invalid = animation();
  invalid.clips.turn.tracks[0].interpolation = 'linear';
  assert.throws(() => validateAppearance(invalid), /插值方式/);
  invalid.clips.turn.tracks[0].interpolation = 'step';
  invalid.clips.turn.tracks[0].keys.push({ time: 40, value: 'base' });
  assert.throws(() => validateAppearance(invalid), /关键帧时间/);
});

test('application CLI validates and samples the same v3 character from disk', async context => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desket-appearance-'));
  context.after(() => require('../../dist/runtime/platform/package-files.cjs').removeOwned(path.dirname(root), root));
  const fixture = path.resolve(__dirname, '../../docs/package-examples/character/payload');
  for (const name of ['body.png', 'profile.json', 'persona.json', 'behavior.json']) {
    fs.copyFileSync(path.join(fixture, name), path.join(root, name));
  }
  fs.copyFileSync(path.join(root, 'body.png'), path.join(root, 'next.png'));
  const manifest = JSON.parse(fs.readFileSync(path.join(fixture, 'character-pack.json'), 'utf8'));
  manifest.formatVersion = 3;
  delete manifest.runtime;
  delete manifest.capabilities;
  delete manifest.entrypoints.appearanceRules;
  delete manifest.entrypoints.interactionRules;
  fs.writeFileSync(path.join(root, 'character-pack.json'), JSON.stringify(manifest), 'utf8');
  const file = path.join(root, 'appearance.json');
  const model = animation();
  fs.writeFileSync(file, JSON.stringify(model), 'utf8');
  const directory = '--directory=' + root;
  const checked = await run(['check-appearance', directory]);
  assert.deepEqual(checked.clips, ['turn']);
  assert.deepEqual(await run(['sample-appearance', directory, '--action=turn', '--time=70']),
    evaluateFrame(resolveAppearance(model), { elapsed: 70, action: { clip: 'turn', elapsed: 70 } }));
  model.assets.next.width = 2;
  fs.writeFileSync(file, JSON.stringify(model), 'utf8');
  await assert.rejects(run(['check-appearance', directory]), /尺寸与 PNG/);
  model.assets.next.file = 'next.webp';
  model.assets.next.width = 1;
  fs.writeFileSync(file, JSON.stringify(model), 'utf8');
  const webpPath = path.join(root, 'next.webp');
  for (const lossless of [true, false]) {
    const webp = await new (require('bun').Image)(fs.readFileSync(path.join(root, 'next.png'))).webp({ lossless }).buffer();
    fs.writeFileSync(webpPath, webp);
    await run(['check-appearance', directory]);
    fs.writeFileSync(webpPath, webp.subarray(0, -1));
    await assert.rejects(run(['check-appearance', directory]), /静态 WebP/);
  }
  manifest.formatVersion = 2;
  fs.writeFileSync(path.join(root, 'character-pack.json'), JSON.stringify(manifest), 'utf8');
  await assert.rejects(run(['check-appearance', directory]), /请选择内容格式为 v3/);
});
