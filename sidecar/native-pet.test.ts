import { expect, test } from 'bun:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { CharacterPack } = require('../dist/mygo-test/dist/runtime/character-pack.cjs');
const { createComposition } = require('../dist/mygo-test/dist/runtime/composition.js');
const expression = require('../dist/mygo-test/dist/runtime/expression.js');
const { createNativePetFrames } = require('../dist/mygo-test/dist/runtime/native-pet-frames.cjs');
const { Emerge } = require('../dist/mygo-test/dist/runtime/edge-emerge.cjs');

test('native emergence receives the destination and original start time', () => {
  const pet = new Emerge({ id: 'example-work.tojiro', pose: 'standing', bounds: { x: 100, y: 220, width: 360, height: 440 },
    shape: { x: 55, y: 64, width: 210, height: 320 }, area: { x: 0, y: 40, width: 1400, height: 900 },
    side: 'left', mode: 'horizontal', anchor: 450, now: 1 });
  pet.confirmHide(10000);
  pet.tick(10180);
  const bounds = pet.window();
  expect(pet.view(bounds).nativeEmerge).toEqual({ character: 'tojiro', side: 'left', startAt: 10000,
    targetX: pet.targetPoint.tx - bounds.x, targetY: pet.targetPoint.ty - bounds.y, distance: pet.distance });
  pet.tick(13000);
  expect(pet.view(pet.window()).nativeEmerge).toBeUndefined();
});

test('dialogue progress accepts a paused state and a zero-progress close packet', () => {
  const player = new expression.Player();
  player.prepare({ id: 'paused', text: '一二三', source: 'chat', emotion: 'concern', playbackVersion: 2 });
  expect(player.progress({ id: 'paused', version: 2, seq: 1, phase: 'play', elapsed: 300, offset: 2, speaking: true })).toBe(true);
  expect(player.progress({ id: 'paused', version: 2, seq: 2, phase: 'pause', elapsed: 300, offset: 2, speaking: false })).toBe(true);
  expect(player.sample(5150, false, 100).speaking).toBe(false);
  expect(player.progress({ id: 'paused', version: 2, seq: 3, phase: 'close', elapsed: 0, offset: 0, speaking: false })).toBe(true);
  expect(player.sample(5200, false, 100).dialogueActive).toBe(false);
});

test('idle and speaking snapshots let the native player advance without a polling timer', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const frames: any[] = [];
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke() { return { ok: true }; },
    receipt() {},
  });
  const send = (frame: unknown) => frames.push(frame);
  try {
    adapter.update('state:update', { settings: { ...rules.defaults, mode: 'original' }, energy: 100 }, send);
    expect(frames.at(-1).nativeAnimation.performanceMode).toBe('balanced');
    const idleCount = frames.length;
    await Bun.sleep(120);
    expect(frames.length).toBe(idleCount);
    adapter.update('pet:speech', { id: 'line', text: 'hello', source: 'chat', playbackVersion: 1 }, send);
    adapter.update('speech:page', { id: 'line', version: 1, seq: 1, phase: 'play', elapsed: 300, offset: 1, speaking: true }, send);
    const speaking = frames.at(-1);
    expect(speaking.nativeAnimation.expression.speaking).toBe(true);
    expect(speaking.nativeAnimation.expression.id).toBe('line');
    expect(speaking.nativeAnimation.expression.version).toBe(1);
    const candidates = frames.findLast(frame => frame.expressions)?.expressions;
    expect(candidates.neutral.mouthLayers).toHaveLength(2);
    expect(candidates.neutral.blinkMouthLayers).toHaveLength(2);
    const speechCount = frames.length;
    await Bun.sleep(120);
    expect(frames.length).toBe(speechCount);
    adapter.update('speech:page', { id: 'line', version: 1, seq: 2, phase: 'pause', elapsed: 300, offset: 1, speaking: false }, send);
    expect(frames.at(-1).nativeAnimation.expression.speaking).toBe(false);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('native progress reuses candidates and resynchronizes the complete latest state', () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const packets: any[] = [];
  const adapter = createNativePetFrames({ pack, appearance: pack.read('appearance'), composition, async invoke() {}, receipt() {} });
  const send = (frame: unknown, kind = 'describe') => packets.push({ frame, kind });
  try {
    adapter.update('state:update', { settings: { ...rules.defaults, mode: 'original' }, energy: 100 }, send);
    adapter.update('pet:speech', { id: 'line', text: 'hello', source: 'chat', playbackVersion: 1 }, send);
    adapter.update('speech:page', { id: 'line', version: 1, seq: 1, phase: 'play', elapsed: 300, offset: 1, speaking: true }, send);
    expect(packets.at(-1).kind).toBe('state');
    expect(packets.at(-1).frame.expressions).toBeUndefined();
    adapter.update('pet:activity', { active: false }, send);
    adapter.resync();
    const snapshot = packets.at(-1);
    expect(snapshot.kind).toBe('resync');
    expect(snapshot.frame.active).toBe(false);
    expect(snapshot.frame.frame.nativeAnimation.expression.seq).toBe(1);
    expect(snapshot.frame.frame.expressions.neutral).toBeDefined();
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('hidden native pets receive visibility-scope changes immediately', () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const packets: any[] = [];
  const adapter = createNativePetFrames({ pack, appearance: pack.read('appearance'), composition, async invoke() {}, receipt() {} });
  const send = (frame: unknown, kind = 'describe') => packets.push({ frame, kind });
  try {
    const settings = { ...rules.defaults, mode: 'original', adultMode: true };
    adapter.update('state:update', { settings, energy: 100 }, send);
    adapter.update('pet:activity', { active: false }, send);
    adapter.update('state:update', { settings: { ...settings, adultMode: false }, energy: 100 }, send);
    expect(packets.at(-1).frame.allowRestricted).toBe(false);
    expect(packets.at(-1).kind).toBe('state');
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('wardrobe candidates are isolated from playback and respect current privacy', () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const packets: any[] = [];
  const adapter = createNativePetFrames({ pack, appearance: pack.read('appearance'), composition, async invoke() {}, receipt() {} });
  try {
    const settings = { ...rules.defaults, mode: 'original', adultMode: false };
    adapter.update('state:update', { settings, energy: 100 }, (frame: unknown) => packets.push(frame));
    const count = packets.length;
    const candidate = adapter.candidate({ ...settings, adultMode: true, expression: 'smile' }, settings.pose);
    expect(candidate.layers.length).toBeGreaterThan(0);
    expect(candidate.allowRestricted).toBe(false);
    expect(candidate.nativeAnimation).toBeUndefined();
    expect(packets.length).toBe(count);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('wardrobe closeups frame the face on original and edited outfits', () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const appearance = structuredClone(pack.read('appearance'));
  const { assets, poses } = appearance.composition;
  Object.assign(poses.standing, { width: 400, height: 800, runtimeEyes: { neutral: 'eyes' } });
  assets.eyes = { ...assets.body, x: 100, y: 70, width: 80, height: 20, order: 20 };
  poses.sitting = { ...poses.standing, contentTop: .3, runtimeEyes: { neutral: 'seatedEyes' } };
  assets.seatedEyes = { ...assets.eyes, y: 310 };
  const adapter = createNativePetFrames({ pack, appearance, composition, async invoke() {}, receipt() {} });
  try {
    const settings = { ...rules.defaults, mode: 'original', expression: 'auto' };
    const layer = { frames: ['eyes'], visible: true, follow: true, slot: 'eyes', x: 0, y: 0, scale: 1, opacity: 1, rotation: 0 };
    const project = { width: 400, height: 800, states: [{ layers: [layer] }] };
    for (const entries of [{}, { 'standing:base': project, 'sitting:base': project }]) {
      adapter.update('state:update', { settings, energy: 100, appearanceEdits: { entries } }, () => {});
      const crop = adapter.candidate(settings, 'standing').previewCrop;
      expect(crop.Min.X).toBeLessThan(100);
      expect(crop.Max.X).toBeGreaterThan(180);
      expect(crop.Min.Y).toBeLessThan(70);
      expect(crop.Max.Y).toBeLessThan(220);
      const seated = adapter.candidate(settings, 'sitting').previewCrop;
      expect(seated.Min.Y).toBe(crop.Min.Y + 240);
      expect(seated.Max.Y).toBe(crop.Max.Y + 240);
    }
    assets.seatedEyes.height = 800;
    expect(adapter.candidate(settings, 'sitting').previewCrop.Min.Y).toBe(240);
    poses.sitting.anchors = { head: { x: .65, y: .46 } };
    expect(adapter.candidate(settings, 'sitting').previewCrop.Min.Y).toBe(320);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('portrait previews place each cropped mouth frame at its pose coordinates', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const appearance = structuredClone(pack.read('appearance'));
  const { assets, poses } = appearance.composition;
  poses.sitting = { ...poses.standing, width: 400, height: 800,
    runtimeEyes: { neutral: 'eyes' }, runtimeMouths: { neutral: ['closed', 'open'] } };
  assets.eyes = { ...assets.body, file: 'eyes', x: 100, y: 310, width: 80, height: 20 };
  assets.closed = { ...assets.body, file: 'closed', x: 118, y: 350, width: 44, height: 12 };
  assets.open = { ...assets.closed, file: 'open', height: 20 };
  const mouth = { frames: ['closed'], visible: true, follow: true, slot: 'mouth', x: 0, y: 0, scale: 1, opacity: 1, rotation: 0 };
  const project = { width: 400, height: 800, states: [{ fps: 8, layers: [mouth] }] };
  const rig = new composition.Rig(appearance, (file: string) => assets[file] ?? assets.body);
  const centers: number[][] = [];
  const ctx = {
    save() {}, restore() {}, scale() {}, rotate() {}, drawImage() {}, globalAlpha: 1,
    translate(x: number, y: number) { centers.push([x, y]); },
  };
  try {
    await rig.update({ settings: { ...rules.defaults, pose: 'sitting', expression: 'custom' },
      appearanceEdits: { entries: { 'sitting:base': project } } });
    rig.draw(ctx, 0, 0, 400, 800, { mouth: 'mouth-neutral' });
    expect(centers.at(-1)).toEqual([140, 356]);
    rig.draw(ctx, 0, 0, 400, 800, { mouth: 'mouth-talk-1', dialogueActive: true });
    expect(centers.at(-1)).toEqual([140, 360]);
    mouth.x = 15;
    rig.draw(ctx, 0, 0, 400, 800, { mouth: 'mouth-neutral' });
    expect(centers.at(-1)).toEqual([215, 400]);
  } finally {
    composition.dispose();
  }
});

test('native wardrobe preloads and commits through the existing appearance playback contract', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const current = { settings, energy: 100, desktopAppearance: { id: 'desktop', epoch: 1, revision: 5, settings } };
  const event = {
    id: 'wardrobe', sessionId: 'desktop', epoch: 1, revision: 5, offset: 0, changed: true, settings, manual: true,
    transition: { holdMs: 60, stages: [{ cover: true }] },
  };
  const pending = new Map<string, (ok: boolean) => void>();
  const calls: unknown[] = [];
  const frames: any[] = [];
  const preloadStarted = Promise.withResolvers<string[]>();
  const imagesDecoded = Promise.withResolvers<void>();
  const nativePreparing = Promise.withResolvers<any>();
  const nativeActivating = Promise.withResolvers<any>();
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    preloadImages(files: string[]) {
      preloadStarted.resolve(files);
      return imagesDecoded.promise;
    },
    invoke(channel: string, data: unknown) {
      calls.push({ channel, data });
      if (channel === 'appearance:commit') adapter.update('state:update', { ...current, desktopAppearance: { ...current.desktopAppearance, revision: 6 } }, send);
      return { ok: true };
    },
    receipt(channel: string, data: { token: string; ok: boolean }) {
      if (channel === 'appearance:task-result') pending.get(data.token)?.(data.ok);
    },
  });
  const send = (frame: any, kind = 'describe') => {
    if (kind === 'prepare') nativePreparing.resolve(frame);
    else if (kind === 'activate') { frames.push(frame.frame); nativeActivating.resolve(frame); }
    else if (kind !== 'discard') frames.push(frame);
  };
  const task = (token: string, value: unknown) => new Promise<boolean>(resolve => {
    pending.set(token, resolve);
    adapter.update('appearance:task', { token, ...value as object }, send);
  });
  try {
    adapter.update('state:update', current, send);
    expect(frames[0].layers[0].path).toEndWith('body.png');
    adapter.update('pet:motion', { direction: -1 }, send);
    adapter.update('state:update', { ...current, sleeping: true }, send);
    expect(frames.at(-1).mirror).toBe(true);
    expect(frames.at(-1).layers[0].path).toEndWith('body.png');
    adapter.update('state:update', current, send);
    const loading = task('load', { mode: 'preload', events: [event] });
    const files = await preloadStarted.promise;
    expect(files.some(file => file.endsWith('body.png'))).toBe(true);
    expect(calls).toEqual([]);
    imagesDecoded.resolve();
    const prepared = await nativePreparing.promise;
    expect(prepared.transaction).toMatchObject({ sessionId: 'desktop', eventId: 'wardrobe', epoch: 1, revision: 5 });
    expect(calls).toEqual([]);
    adapter.preparationFinished(prepared.transaction.token, true);
    expect(await loading).toBe(true);
    const committing = task('commit', { mode: 'advance', line: { appearanceEvents: [event] }, offset: 0 });
    const activating = await nativeActivating.promise;
    let committed = false;
    void committing.then(() => { committed = true; });
    adapter.presentationFinished('stale', true);
    await Promise.resolve();
    expect(committed).toBe(false);
    adapter.presentationFinished(activating.transaction.token, true);
    expect(await committing).toBe(true);
    expect(calls).toEqual([{ channel: 'appearance:commit', data: { sessionId: 'desktop', id: 'wardrobe', revision: 5 } }]);
    expect(frames.every(frame => !frame.cover && frame.layers.length > 0)).toBe(true);
    expect(await task('stale', { mode: 'preload', events: [{ ...event, id: 'old', epoch: 0 }] })).toBe(false);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('automatic wardrobe waits for native stage completions before committing', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const current = { settings, energy: 100, desktopAppearance: { id: 'desktop', epoch: 1, revision: 5, settings } };
  const event = { id: 'wardrobe-staged', sessionId: 'desktop', epoch: 1, revision: 5, offset: 0, changed: true, settings,
    transition: { holdMs: 200, stages: [{ settings }, { cover: true }] } };
  const pending = new Map<string, (ok: boolean) => void>();
  const stages = [Promise.withResolvers<any>(), Promise.withResolvers<any>()];
  const actions: any[] = [];
  const calls: any[] = [];
  const packets: any[] = [];
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke(channel: string, data: unknown) {
      calls.push({ channel, data });
      if (channel === 'appearance:commit') adapter.update('state:update', { ...current, desktopAppearance: { ...current.desktopAppearance, revision: 6 } }, send);
      return { ok: true };
    },
    receipt(channel: string, data: { token: string; ok: boolean }) {
      if (channel === 'appearance:task-result') pending.get(data.token)?.(data.ok);
    },
  });
  const send = (frame: any, kind = 'describe') => {
    packets.push({ frame, kind });
    if (kind === 'prepare') queueMicrotask(() => adapter.preparationFinished(frame.transaction.token, true));
    if (kind === 'activate') queueMicrotask(() => adapter.presentationFinished(frame.transaction.token, true));
    if (kind === 'action' && frame.operation === 'start') {
      actions.push(frame);
      stages[actions.length - 1]?.resolve(frame);
    }
  };
  const task = (token: string, value: unknown) => new Promise<boolean>(resolve => {
    pending.set(token, resolve);
    adapter.update('appearance:task', { token, ...value as object }, send);
  });
  try {
    adapter.update('state:update', current, send);
    expect(await task('load-stages', { mode: 'preload', events: [event] })).toBe(true);
    const advancing = task('advance-stages', { mode: 'advance', line: { appearanceEvents: [event] }, offset: 0 });
    const first = await stages[0].promise;
    expect(calls).toEqual([]);
    adapter.resync();
    expect(packets.findLast(packet => packet.kind === 'resync').frame.action.token).toBe(first.token);
    adapter.stageFinished('stale');
    expect(calls).toEqual([]);
    adapter.stageFinished(first.token);
    const second = await stages[1].promise;
    expect(second.token).not.toBe(first.token);
    expect(calls).toEqual([]);
    adapter.stageFinished(second.token);
    expect(await advancing).toBe(true);
    expect(calls).toEqual([{ channel: 'appearance:commit', data: { sessionId: 'desktop', id: 'wardrobe-staged', revision: 5 } }]);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('a failed native preparation keeps the current wardrobe', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const calls: any[] = [];
  const results = Promise.withResolvers<boolean>();
  const preparing = Promise.withResolvers<any>();
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke(channel: string) { calls.push(channel); return { ok: true }; },
    receipt(channel: string, data: { ok: boolean }) { if (channel === 'appearance:task-result') results.resolve(data.ok); },
  });
  const send = (frame: any, kind = 'describe') => { if (kind === 'prepare') preparing.resolve(frame); };
  const event = { id: 'wardrobe-failure', sessionId: 'desktop', epoch: 1, revision: 5, offset: 0, changed: true, settings };
  try {
    adapter.update('state:update', { settings, energy: 100, desktopAppearance: { id: 'desktop', epoch: 1, revision: 5, settings } }, send);
    adapter.update('appearance:task', { token: 'load', mode: 'preload', events: [event] }, send);
    const prepared = await preparing.promise;
    adapter.preparationFinished(prepared.transaction.token, false, 'missing target image');
    expect(await results.promise).toBe(false);
    adapter.preparationFinished(prepared.transaction.token, true);
    expect(calls).toEqual([]);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('replacing dialogue discards its pending preparation and ignores a late ready receipt', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const preparing = Promise.withResolvers<any>();
  const packets: any[] = [];
  const calls: string[] = [];
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke(channel: string) { calls.push(channel); return { ok: true }; }, receipt() {},
  });
  const send = (frame: any, kind = 'describe') => { packets.push({ frame, kind }); if (kind === 'prepare') preparing.resolve(frame); };
  const event = { id: 'old-wardrobe', sessionId: 'desktop', epoch: 1, revision: 5, offset: 0, changed: true, settings, replyId: 'A' };
  try {
    adapter.update('state:update', { settings, energy: 100, desktopAppearance: { id: 'desktop', epoch: 1, revision: 5, settings } }, send);
    adapter.update('pet:speech', { id: 'A', text: 'old', source: 'chat', appearanceEvents: [event] }, send);
    const old = await preparing.promise;
    adapter.update('pet:speech', { id: 'B', text: 'new', source: 'chat' }, send);
    expect(packets.some(packet => packet.kind === 'discard' && packet.frame.transaction.token === old.transaction.token)).toBe(true);
    const count = packets.length;
    adapter.preparationFinished(old.transaction.token, true);
    await Promise.resolve();
    expect(packets.length).toBe(count);
    expect(packets.at(-1).frame.nativeAnimation.expression.id).toBe('B');
    expect(calls).toEqual([]);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('cancelling a native wardrobe stage releases its token and prevents commit', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const calls: string[] = [];
  const actions: any[] = [];
  const stageStarted = Promise.withResolvers<any>();
  const pending = new Map<string, (ok: boolean) => void>();
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke(channel: string) { calls.push(channel); return { ok: true }; },
    receipt(channel: string, data: { token: string; ok: boolean }) { if (channel === 'appearance:task-result') pending.get(data.token)?.(data.ok); },
  });
  const send = (frame: any, kind = 'describe') => {
    if (kind === 'prepare') queueMicrotask(() => adapter.preparationFinished(frame.transaction.token, true));
    if (kind === 'action') { actions.push(frame); if (frame.operation === 'start') stageStarted.resolve(frame); }
  };
  const task = (token: string, value: unknown) => new Promise<boolean>(resolve => {
    pending.set(token, resolve);
    adapter.update('appearance:task', { token, ...value as object }, send);
  });
  const event = { id: 'cancel-stage', sessionId: 'desktop', epoch: 1, revision: 5, offset: 0, changed: true, settings,
    transition: { holdMs: 200, stages: [{ cover: true }] } };
  try {
    adapter.update('state:update', { settings, energy: 100, desktopAppearance: { id: 'desktop', epoch: 1, revision: 5, settings } }, send);
    expect(await task('load', { mode: 'preload', events: [event] })).toBe(true);
    const advancing = task('advance', { mode: 'advance', line: { appearanceEvents: [event] }, offset: 0 });
    const stage = await stageStarted.promise;
    adapter.update('appearance:cancel', null, send);
    expect(await advancing).toBe(false);
    expect(actions.at(-1)).toEqual({ token: stage.token, operation: 'cancel' });
    adapter.stageFinished(stage.token);
    expect(calls).toEqual(['appearance:discard']);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('a late activation receipt cannot revive a cancelled wardrobe run', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const current = { settings, energy: 100, desktopAppearance: { id: 'desktop', epoch: 1, revision: 5, settings } };
  const pending = new Map<string, (ok: boolean) => void>();
  const activation = Promise.withResolvers<any>();
  const packets: any[] = [];
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke(channel: string) {
      if (channel === 'appearance:commit') adapter.update('state:update', { ...current, desktopAppearance: { ...current.desktopAppearance, revision: 6 } }, send);
      return { ok: true };
    },
    receipt(channel: string, data: { token: string; ok: boolean }) { if (channel === 'appearance:task-result') pending.get(data.token)?.(data.ok); },
  });
  const send = (frame: any, kind = 'describe') => {
    packets.push({ frame, kind });
    if (kind === 'prepare') queueMicrotask(() => adapter.preparationFinished(frame.transaction.token, true));
    if (kind === 'activate') activation.resolve(frame);
  };
  const task = (token: string, value: unknown) => new Promise<boolean>(resolve => {
    pending.set(token, resolve);
    adapter.update('appearance:task', { token, ...value as object }, send);
  });
  const event = { id: 'cancel-activation', sessionId: 'desktop', epoch: 1, revision: 5, offset: 0, changed: true, settings };
  try {
    adapter.update('state:update', current, send);
    expect(await task('load', { mode: 'preload', events: [event] })).toBe(true);
    const advancing = task('advance', { mode: 'advance', line: { appearanceEvents: [event] }, offset: 0 });
    const activating = await activation.promise;
    adapter.update('appearance:cancel', null, send);
    expect(await advancing).toBe(false);
    const count = packets.length;
    adapter.presentationFinished(activating.transaction.token, true);
    expect(packets.length).toBe(count);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('native presentation failure is distinguished from an uncertain receipt', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const current = { settings, energy: 100, desktopAppearance: { id: 'desktop', epoch: 1, revision: 5, settings } };
  const pending = new Map<string, (value: any) => void>();
  const activation = Promise.withResolvers<any>();
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke(channel: string) {
      if (channel === 'appearance:commit') adapter.update('state:update', { ...current, desktopAppearance: { ...current.desktopAppearance, revision: 6 } }, send);
      return { ok: true };
    },
    receipt(channel: string, data: { token: string }) { if (channel === 'appearance:task-result') pending.get(data.token)?.(data); },
  });
  const send = (frame: any, kind = 'describe') => {
    if (kind === 'prepare') queueMicrotask(() => adapter.preparationFinished(frame.transaction.token, true));
    if (kind === 'activate') activation.resolve(frame);
  };
  const task = (token: string, value: unknown) => new Promise<any>(resolve => {
    pending.set(token, resolve);
    adapter.update('appearance:task', { token, ...value as object }, send);
  });
  const event = { id: 'failed-activation', sessionId: 'desktop', epoch: 1, revision: 5, offset: 0, changed: true, settings };
  try {
    adapter.update('state:update', current, send);
    expect((await task('load', { mode: 'preload', events: [event] })).ok).toBe(true);
    const advancing = task('advance', { mode: 'advance', line: { appearanceEvents: [event] }, offset: 0 });
    const target = await activation.promise;
    adapter.presentationFinished(target.transaction.token, false, 'injected render failure');
    expect(await advancing).toMatchObject({ ok: false, failure: 'render-failed' });
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('rest keeps the pose that the native edge transform was measured against until release', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const appearance = structuredClone(pack.read('appearance'));
  appearance.composition.poses.sitting = appearance.composition.poses.standing;
  rules.poseNames.sitting = 'Sitting';
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const adapter = createNativePetFrames({ pack, appearance, composition, receipt() {}, async invoke() {} });
  const frames: any[] = [];
  const send = (frame: unknown) => frames.push(frame);
  try {
    adapter.update('state:update', { settings, energy: 100, renderPose: 'standing' }, send);
    await adapter.pointer('peek', { Side: 'left' });
    adapter.update('state:update', { settings, energy: 100, sleeping: true }, send);
    expect(frames.at(-1).nativeAnimation.sleeping).toBe(true);
    expect(frames.at(-1).pose).toBe('standing');
    await adapter.pointer('unpeek', {});
    adapter.update('pet:motion', { pose: 'standing' }, send);
    expect(frames.at(-1).pose).toBe('sitting');
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('the native frame adapter delegates only drag lifecycle and advanced drag handoff', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const settings = { ...rules.defaults, mode: 'original' };
  const calls: unknown[] = [];
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke(channel: string, data: unknown) {
      calls.push({ channel, data });
    },
    receipt(channel: string, data: unknown) { calls.push({ channel, data }); },
  });
  const point = { X: 130, Y: 260, Pose: 'standing', Local: true, Distance: 26, Canceled: false };
  try {
    adapter.update('state:update', { settings, energy: 100 }, () => {});
    await adapter.pointer('press', point);
    await adapter.pointer('drag', point);
    await adapter.pointer('move', point);
    await adapter.pointer('handoff', point);
    await adapter.pointer('release', point);
    expect(calls).toEqual([
      { channel: 'drag:start', data: { pose: 'standing', client: { x: 130, y: 260 }, native: true } },
      { channel: 'drag:native-active', data: undefined },
      { channel: 'drag:native-move', data: undefined },
      { channel: 'drag:native-handoff', data: undefined },
      { channel: 'drag:end', data: { cancel: false, distance: 26 } },
    ]);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('native drag cancellation and duplicate or unknown phases never commit twice', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const calls: Array<{ channel: string; data: unknown }> = [];
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke(channel: string, data: unknown) { calls.push({ channel, data }); },
    receipt(channel: string, data: unknown) { calls.push({ channel, data }); },
  });
  const point = { X: -120, Y: 85, Pose: 'standing', Local: true, Distance: 36, Canceled: true };
  try {
    adapter.update('state:update', { settings: { ...rules.defaults, mode: 'original' }, energy: 100 }, () => {});
    await adapter.pointer('release', point);
    await adapter.pointer('press', point);
    await adapter.pointer('unknown', point);
    await adapter.pointer('release', point);
    await adapter.pointer('release', point);
    expect(calls).toEqual([
      { channel: 'drag:start', data: { pose: 'standing', client: { x: -120, y: 85 }, native: true } },
      { channel: 'drag:end', data: { cancel: true, distance: 36 } },
    ]);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('native frames describe silent reactions for the native visibility timer', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const frames: any[] = [];
  const receipts: unknown[] = [];
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    async invoke() { return { ok: true }; },
    receipt(channel: string, data: unknown) { receipts.push({ channel, data }); },
  });
  const send = (frame: unknown) => frames.push(frame);
  try {
    const reactionId = 'reaction';
    adapter.update('state:update', {
      settings: { ...rules.defaults, mode: 'original' }, energy: 100,
      worldSilent: { emotion: 'amused', token: reactionId, holdMs: 32 },
    }, send);
    const start = Date.now() - 160;
    adapter.update('desktop:interaction', { type: 'jump', start }, send);
    expect(frames.at(-1).nativeAnimation.silentToken).toBe(reactionId);
    expect(frames.at(-1).nativeAnimation.silentHoldMs).toBe(32);
    expect(frames.at(-1).nativeAnimation.silentVisible).toBe(true);
    expect(frames.some(frame => frame.nativeAnimation?.interaction?.type === 'jump')).toBe(true);
    const count = frames.length;
    await Bun.sleep(70);
    expect(frames.length).toBe(count);
    expect(receipts).toEqual([]);
    adapter.update('desktop:interaction', null, send);
    adapter.update('state:update', { settings: { ...rules.defaults, mode: 'original' }, energy: 100 }, send);
    expect(frames.at(-1).nativeAnimation.interaction).toBeNull();
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});

test('native frames send effect deadlines without polling while effects fade', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const appearance = structuredClone(pack.read('appearance'));
  appearance.composition.assets.faceEffect = { ...appearance.composition.assets.body, order: 11 };
  appearance.composition.assets.bodyEffect = { ...appearance.composition.assets.body, order: 12 };
  appearance.composition.poses.standing.runtimeEffects = { face: 'faceEffect', base: 'bodyEffect' };
  const composition = createComposition({ expression, rules });
  const frames: any[] = [];
  const adapter = createNativePetFrames({ pack, appearance, composition, async invoke() {}, receipt() {} });
  const now = Date.now();
  try {
    adapter.update('state:update', {
      settings: { ...rules.defaults, mode: 'original' }, energy: 100,
      visualEffects: { faceUntil: now + 4000, activityUntil: now + 3000 },
    }, (frame: unknown) => frames.push(frame));
    const effectLayers = frames.at(-1).layers.filter((layer: any) => layer.effect);
    expect(effectLayers.map((layer: any) => layer.effect)).toEqual([
      { faceUntil: now + 4000, suppressFaceUntil: now + 3000 },
      { activityUntil: now + 3000 },
    ]);
    const count = frames.length;
    await Bun.sleep(100);
    expect(frames.length).toBe(count);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});
