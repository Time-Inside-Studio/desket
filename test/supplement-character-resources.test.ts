import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CHARACTER_RESOURCES, eyeBindings, nextPatchVersion, pngDimensions } from '../tools/supplement-character-resources';

function makeAppearanceProject(root: string, labels: { standing: string; sitting: string }, hasSleep: boolean): void {
  const payload = join(root, 'payload');
  mkdirSync(payload, { recursive: true });
  const assets: Record<string, { file: string; label: string; category: string; pose: string }> = {};
  const poses: Record<string, { runtimeEyes: Record<string, string> }> = {};
  for (const pose of ['standing', 'sitting'] as const) {
    const sleepId = `${pose}-closed-three`;
    const blinkId = `${pose}-closed-one`;
    const sleepFile = `layered/${sleepId}.png`;
    const blinkFile = `layered/${blinkId}.png`;
    mkdirSync(join(payload, 'layered'), { recursive: true });
    writeFileSync(join(payload, sleepFile), Buffer.from('sleep'));
    writeFileSync(join(payload, blinkFile), Buffer.from('blink'));
    assets[sleepId] = { file: sleepFile, label: labels[pose], category: 'eyes', pose };
    assets[blinkId] = { file: blinkFile, label: labels[pose].replace('闭眼_3', '闭眼_1'), category: 'eyes', pose };
    poses[pose] = { runtimeEyes: hasSleep ? { sleep: sleepId, blink: blinkId } : { blink: blinkId } };
  }
  writeFileSync(join(payload, 'appearance.json'), JSON.stringify({ composition: { assets, poses } }), 'utf8');
}

test('maps all eight original button images to character IDs', () => {
  assert.deepEqual(CHARACTER_RESOURCES, [
    { id: 'buchi', source: 'Breaktime_button_buchi.png' },
    { id: 'bunji', source: 'Breaktime_button_bunji.png' },
    { id: 'kitanomon', source: 'Breaktime_button_kitanomon.png' },
    { id: 'kumade', source: 'Breaktime_button_kumade.png' },
    { id: 'sasakichi', source: 'Breaktime_button_sasakichi.png' },
    { id: 'shishido', source: 'Breaktime_button_shishidou.png' },
    { id: 'tojiro', source: 'Breaktime_button_tojirou.png' },
    { id: 'yukinojo', source: 'Breaktime_button_yukinojou.png' },
  ]);
});

test('reads PNG dimensions and rejects invalid images', () => {
  const image = Buffer.alloc(24);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(image);
  image.writeUInt32BE(88, 16);
  image.writeUInt32BE(88, 20);
  assert.deepEqual(pngDimensions(image), { width: 88, height: 88 });
  assert.throws(() => pngDimensions(Buffer.from('invalid')), /Resource is not a PNG image/);
});

test('increments package versions by patch', () => {
  assert.equal(nextPatchVersion('1.3.4'), '1.3.5');
});

test('binds standing and sitting sleep images by closed-eye labels', () => {
  const root = mkdtempSync(join(tmpdir(), 'character-eye-bindings-'));
  try {
    makeAppearanceProject(root, { standing: '闭眼_3', sitting: '闭眼_3' }, false);
    const bindings = eyeBindings(root, 'buchi', true);
    assert.deepEqual(bindings.map(({ pose, sleepLabel, blinkLabel }) => ({ pose, sleepLabel, blinkLabel })), [
      { pose: 'standing', sleepLabel: '闭眼_3', blinkLabel: '闭眼_1' },
      { pose: 'sitting', sleepLabel: '闭眼_3', blinkLabel: '闭眼_1' },
    ]);
    const updated = JSON.parse(readFileSync(join(root, 'payload', 'appearance.json'), 'utf8'));
    assert.equal(updated.composition.poses.standing.runtimeEyes.sleep, 'standing-closed-three');
    assert.equal(updated.composition.poses.sitting.runtimeEyes.sleep, 'sitting-closed-three');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('rejects a binding whose image metadata has the wrong pose', () => {
  const root = mkdtempSync(join(tmpdir(), 'character-eye-pose-'));
  try {
    makeAppearanceProject(root, { standing: '闭眼_3', sitting: '闭眼_3' }, false);
    const file = join(root, 'payload', 'appearance.json');
    const appearance = JSON.parse(readFileSync(file, 'utf8'));
    appearance.composition.assets['standing-closed-three'].pose = 'sitting';
    writeFileSync(file, JSON.stringify(appearance), 'utf8');
    assert.throws(() => eyeBindings(root, 'buchi', true), /Closed-eye assets are missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('validates reference-role sleep and blink image labels', () => {
  const root = mkdtempSync(join(tmpdir(), 'character-eye-reference-'));
  try {
    makeAppearanceProject(root, { standing: '熊手_眼睛_站立_闭眼_3', sitting: '熊手_眼睛_盘腿坐_闭眼_3' }, true);
    const bindings = eyeBindings(root, 'kumade', false);
    assert.deepEqual(bindings.map(({ pose, sleepLabel, blinkLabel }) => ({ pose, sleepLabel, blinkLabel })), [
      { pose: 'standing', sleepLabel: '熊手_眼睛_站立_闭眼_3', blinkLabel: '熊手_眼睛_站立_闭眼_1' },
      { pose: 'sitting', sleepLabel: '熊手_眼睛_盘腿坐_闭眼_3', blinkLabel: '熊手_眼睛_盘腿坐_闭眼_1' },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

