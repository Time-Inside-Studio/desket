import { expect, test } from 'bun:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { CharacterPack } = require('../dist/mygo-test/dist/runtime/character-pack.cjs');
const { createComposition } = require('../dist/mygo-test/dist/runtime/composition.js');
const expression = require('../dist/mygo-test/dist/runtime/expression.js');
const { createNativePetFrames } = require('../dist/mygo-test/dist/runtime/native-pet-frames.cjs');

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
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    workshopFile() { throw Error('Unexpected workshop asset'); },
    preloadImages(files: string[]) {
      preloadStarted.resolve(files);
      return imagesDecoded.promise;
    },
    invoke(channel: string, data: unknown) {
      calls.push({ channel, data });
      return { ok: true };
    },
    receipt(channel: string, data: { token: string; ok: boolean }) {
      if (channel === 'appearance:task-result') pending.get(data.token)?.(data.ok);
    },
  });
  const send = (frame: unknown) => frames.push(frame);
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
    expect(await loading).toBe(true);
    expect(await task('commit', { mode: 'advance', line: { appearanceEvents: [event] }, offset: 0 })).toBe(true);
    expect(calls).toEqual([{ channel: 'appearance:commit', data: { sessionId: 'desktop', id: 'wardrobe', revision: 5 } }]);
    expect(frames.every(frame => !frame.cover && (frame.sprite || frame.layers.length > 0))).toBe(true);
    expect(await task('stale', { mode: 'preload', events: [{ ...event, id: 'old', epoch: 0 }] })).toBe(false);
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
    workshopFile() { throw Error('Unexpected workshop asset'); },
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

test('native frames consume dialogue motion and acknowledge silent reactions once', async () => {
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const frames: any[] = [];
  const receipts: unknown[] = [];
  const adapter = createNativePetFrames({
    pack, appearance: pack.read('appearance'), composition,
    workshopFile() { throw Error('Unexpected workshop asset'); },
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
    for (let attempt = 0; attempt < 20 && (!frames.some(frame => frame.motion.y < -2) || receipts.length === 0); attempt++) {
      await Bun.sleep(25);
    }
    expect(frames.some(frame => frame.motion.y < -2)).toBe(true);
    await Bun.sleep(70);
    expect(receipts).toEqual([{ channel: 'pet:silent-reaction-receipt', data: reactionId }]);
    adapter.update('desktop:interaction', null, send);
    adapter.update('state:update', { settings: { ...rules.defaults, mode: 'original' }, energy: 100 }, send);
    expect(frames.at(-1).motion.y).toBe(0);
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});
