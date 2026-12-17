import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectPlayerAnchor, samplePlayerFace } from '../src/shared/core/appearance-frame';
import { createPresentationStream, isPresentationMessage, type PresentationMessage, type PresentationPlan } from '../src/shared/core/presentation';

test('presentation stream emits the same v1 envelopes consumed by MyGo', () => {
  const file = new URL('../internal/pet/testdata/presentation-v1.json', import.meta.url);
  const expected: unknown[] = JSON.parse(readFileSync(file, 'utf8'));
  const delivered: PresentationMessage[] = [];
  const send = createPresentationStream('conformance-v1', message => delivered.push(message));
  for (const entry of expected) {
    if (!isPresentationMessage(entry)) throw new Error('Invalid v1 fixture');
    send({ kind: entry.kind, payload: entry.payload });
  }
  expect(delivered).toEqual(expected);
});

test('compact motion and mirror updates match the native plan fixture', () => {
  const expected = JSON.parse(readFileSync(new URL('../internal/pet/testdata/plan-v1.json', import.meta.url), 'utf8'));
  const delivered: PresentationMessage[] = [];
  const send = createPresentationStream('plan-v1', message => delivered.push(message), { plans: true });
  const frame = expected[0].payload;
  const plan: PresentationPlan = expected[1].payload;
  send({ kind: 'describe', payload: frame });
  send({ kind: 'state', payload: { ...frame, mirror: true, tracks: plan.tracks } });
  expect(delivered).toEqual(expected);
});

test('reference player matches MyGo face timing and mirrored anchors', () => {
  const sample = JSON.parse(readFileSync(new URL('../internal/pet/testdata/player-v1.json', import.meta.url), 'utf8'));
  for (const { mouth, blink, gaze, ...time } of sample.faces) expect(samplePlayerFace(time)).toEqual({ mouth, blink, gaze });
  for (const point of sample.anchors) {
    expect(projectPlayerAnchor([point.x, point.y], sample.box, point.mirror)).toEqual([point.screenX, point.screenY]);
  }
});

test('the desktop role publishes semantic plans and retains exact progress for resync', () => {
  const { CharacterPack } = require('../dist/mygo-test/dist/runtime/character-pack.cjs');
  const { createComposition } = require('../dist/mygo-test/dist/runtime/composition.js');
  const expression = require('../dist/mygo-test/dist/runtime/expression.js');
  const { createNativePetFrames } = require('../dist/mygo-test/dist/runtime/native-pet-frames.cjs');
  const pack = new CharacterPack(resolve(import.meta.dir, '../docs/package-examples/character/payload'));
  const rules = pack.read('appearanceRules');
  const composition = createComposition({ expression, rules });
  const adapter = createNativePetFrames({ pack, appearance: pack.read('appearance'), composition, async invoke() {}, receipt() {} });
  const messages: PresentationMessage[] = [];
  const stream = createPresentationStream('sample', message => messages.push(message), { plans: true });
  const send = (payload: unknown, kind: string) => stream({ kind, payload });
  const settings = { ...rules.defaults, mode: 'original' };
  const update = (channel: string, value: unknown) => adapter.update(channel, value, send);
  const page = (seq: number, phase: string, offset: number, speaking: boolean) => update('speech:page', {
    id: 'line', version: 1, seq, phase, elapsed: offset * 30, offset, speaking,
  });
  try {
    update('state:update', { settings, energy: 100 });
    update('pet:speech', { id: 'line', text: '一'.repeat(600), source: 'chat', playbackVersion: 1, presentation: [
      { start: 0, end: 300, emotion: 'neutral', sweat: 'none' }, { start: 300, end: 600, emotion: 'amused', sweat: 'none' },
    ] });
    for (let offset = 1; offset <= 600; offset++) {
      if (offset === 250) expect(adapter.candidate(settings, settings.pose).nativeAnimation).toBeUndefined();
      page(offset, 'play', offset, true);
    }
    expect(messages.map(message => message.kind)).toEqual(['describe', 'describe', 'plan', 'plan']);
    const plans = messages.filter(message => message.kind === 'plan').map(message => message.payload);
    expect(plans.map(plan => plan.animation.expression?.offset)).toEqual([1, 301]);
    expect(plans.map(plan => plan.baseSeq)).toEqual([2, 2]);
    expect(plans.every(plan => plan.baseSegments && plan.animation.expression?.segments.length === 0)).toBe(true);
    expect(JSON.stringify(plans)).not.toContain('layers');
    const size = (data: unknown) => Buffer.byteLength(JSON.stringify(data));
    const bytes = messages.map(size);
    expect(bytes[2] + bytes[3]).toBeLessThan(bytes[1]);
    if (process.env.DESKET_MEASURE_PLANS) console.log('sample v1: UTF-8 bytes', bytes);
    adapter.resync();
    const snapshot = messages.at(-1);
    if (snapshot?.kind !== 'resync') throw Error('expected resync');
    expect(snapshot.payload.frame?.nativeAnimation).toMatchObject({ expression: { offset: 600, seq: 600 } });
    page(601, 'pause', 600, false);
    page(602, 'resume', 600, true);
    page(599, 'play', 599, true);
    expect(messages.slice(-2).map(message => message.kind === 'plan' && [message.payload.baseSeq, message.payload.animation.expression?.speaking])).toEqual([[5, false], [5, true]]);
    page(603, 'close', 0, false);
    expect(messages.at(-1)?.kind).toBe('describe');
    update('pet:motion', { direction: -1 });
    expect(messages.at(-1)).toMatchObject({ kind: 'plan', payload: { mirror: true } });
    update('state:update', { settings, energy: 100, sleeping: true });
    expect(messages.at(-1)).toMatchObject({ kind: 'state', payload: { nativeAnimation: { sleeping: true } } });
  } finally {
    adapter.dispose();
    composition.dispose();
  }
});
