import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHostEvent, type HostEventPayloads } from '../src/shared/contracts/host-events';

test('native host events accept their wire payloads and reject malformed values', () => {
  const box = { X: 0, Y: 10, Width: 200, Height: 300 };
  const receipt = 'test-receipt';
  const valid = {
    'pet.playback-resync': { id: 1 },
    'pet.action-receipt': { id: 1, token: receipt },
    'pet.preparation-receipt': { id: 1, token: receipt, ok: false, message: '' },
    'pet.presentation-receipt': { id: 1, token: receipt, ok: true, message: '' },
    'pet.pointer': { id: 1, phase: 'release', pointer: { ScreenX: 2, ScreenY: 3, Bounds: box } },
    'pet.resize': { id: 1, height: 300, bounds: box },
    'pet.render-error': { id: 1, count: 1 },
    'pet.render-recovered': { id: 1, count: 0 },
    'pet.render-panic': { id: 1 },
    'window.event': { id: 1, event: 'move', boundsSeq: 0, bounds: { x: 10, y: 20 } },
    'display.update': { cursor: { x: 2, y: 3 }, displays: null, idle: 0, primaryDisplayId: 1 },
    'power.event': { event: 'suspend' },
    'shortcut.event': { accelerator: 'Ctrl+Alt+H' },
    'shortcut.registered': { accelerator: 'Ctrl+Alt+H', registration: 1 },
    'shortcut.rejected': { accelerator: 'Ctrl+Alt+H' },
    'tray.event': { id: 1, event: 'activate', action: 0 },
    'app.shutdown': null,
    'app.activate': { packagePath: 'C:\\角色 包\\示例.PETPKG' },
    'app.window-all-closed': undefined,
  } satisfies HostEventPayloads;
  for (const [method, value] of Object.entries(valid)) assert.equal(isHostEvent(method, value), true, method);
  for (const [method, value] of [
    ['app.activate', { packagePath: 'relative.petpkg' }],
    ['shortcut.registered', { accelerator: 'Ctrl+Alt+H' }],
    ['shortcut.rejected', { accelerator: 'Ctrl+Alt+H', registration: -1 }],
    ['app.activate', { packagePath: 'C:\\role.zip' }],
    ['pet.action-receipt', { id: 1, token: '' }],
    ['pet.pointer', { id: 1, phase: 'release', pointer: { ScreenX: '2', ScreenY: 3 } }],
    ['pet.pointer', { id: 1, phase: 'unknown', pointer: { ScreenX: 2, ScreenY: 3 } }],
    ['pet.pointer', { id: 1, phase: 'release', pointer: { ScreenX: 2, ScreenY: 3, Distance: 'far' } }],
    ['pet.pointer', { id: 1, phase: 'peek', pointer: { ScreenX: 2, ScreenY: 3, Restore: { ...box, Width: -1 } } }],
    ['pet.pointer', { id: 1, phase: 'press', pointer: { ScreenX: 2, ScreenY: 3, Local: 'yes' } }],
    ['pet.resize', { id: -1, height: 300, bounds: box }],
    ['pet.resize', { id: 1, height: -1, bounds: box }],
    ['display.update', { cursor: { x: 1, y: Infinity } }],
    ['display.update', { displays: [{ id: 1, bounds: {} }] }],
    ['display.update', { displays: [{ id: 1, bounds: { x: 0, y: 0, width: -1, height: 2 } }] }],
    ['display.update', { displays: [{ id: 1, bounds: { x: 0, y: 0, width: 1, height: 2 }, scaleFactor: 0 }] }],
    ['power.event', { idle: -1 }],
    ['power.event', { event: 'error' }],
    ['tray.event', { id: 1, event: 'other', action: 1 }],
    ['window.event', { id: 1, event: 'move', args: {} }],
    ['window.event', { id: 1, event: 'error' }],
    ['window.event', { id: 1, event: 'move', bounds: { x: 0, unexpected: 1 } }],
    ['window.event', { id: 1, event: 'move', bounds: { width: -1 } }],
    ['window.event', { id: 1, event: 'move', args: Array(65).fill(null) }],
  ] as const)
    assert.equal(isHostEvent(method, value), false, method);
  assert.equal(isHostEvent('unrecognized.event', {}), undefined);
});
