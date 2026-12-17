const { test } = require('node:test');
const assert = require('node:assert/strict');
const { foregroundFullscreen } = require('../dist/runtime/native-window.cjs');

function nativeRectangle(value) {
  return { foreground: () => 7n, rect: (_handle, result) => { Object.assign(result, value); return 1; } };
}

test('fullscreen detection converts the active window and checks every display', () => {
  const displays = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }, { bounds: { x: -1280, y: -100, width: 1280, height: 720 } }];
  const screen = { screenToDipRect: (_window, rect) => ({ x: rect.x / 1.5, y: rect.y / 1.5, width: rect.width / 1.5, height: rect.height / 1.5 }) };
  assert.equal(foregroundFullscreen(screen, displays, nativeRectangle({ left: -1920, top: -150, right: 0, bottom: 930 })), true);
  assert.equal(foregroundFullscreen(screen, displays, nativeRectangle({ left: -1920, top: -150, right: 0, bottom: 900 })), false);
});

test('fullscreen detection permits one unit of rounding while preserving display boundaries', () => {
  const screen = { screenToDipRect: (_window, rect) => rect }, displays = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }];
  assert.equal(foregroundFullscreen(screen, displays, nativeRectangle({ left: 1, top: 1, right: 1919, bottom: 1079 })), true);
  assert.equal(foregroundFullscreen(screen, displays, nativeRectangle({ left: 2, top: 0, right: 1920, bottom: 1080 })), false);
  assert.equal(foregroundFullscreen(screen, [], nativeRectangle({ left: 0, top: 0, right: 1920, bottom: 1080 })), false);
});

test('unavailable native handles and conversion failures leave fullscreen state unknown', () => {
  const screen = { screenToDipRect: () => { throw Error('conversion unavailable'); } };
  assert.equal(foregroundFullscreen(screen, [], {}), null);
  assert.equal(foregroundFullscreen(screen, [], { foreground: () => 0, rect: () => 1 }), null);
  assert.equal(foregroundFullscreen(screen, [], { foreground: () => 7, rect: () => 0 }), null);
  assert.equal(foregroundFullscreen(screen, [], nativeRectangle({ left: 0, top: 0, right: 10, bottom: 10 })), null);
});
