import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deriveCounterpartAccent,
  deriveThemePalette,
  deriveThemePalettePair,
} from '../src/renderer/main/platform/theme-palette.ts';
import { THEME_ACCENT_PRESETS } from '../src/renderer/shared/theme-accent.ts';
import { cn } from '../src/renderer/shared/ui/utils.ts';

test('semantic theme utilities and local overrides share the same conflict groups', () => {
  assert.equal(cn('p-4 gap-2 rounded-md shadow-sm', 'p-inset gap-control rounded-panel shadow-raised'),
    'p-inset gap-control rounded-panel shadow-raised');
  assert.equal(cn('p-field gap-row rounded-bubble shadow-floating', 'p-0 gap-1 rounded-none shadow-none'),
    'p-0 gap-1 rounded-none shadow-none');
  assert.equal(cn('text-caption text-muted-foreground', 'text-body text-success'), 'text-body text-success');
  assert.equal(cn('gap-panel px-panel', 'gap-x-control px-section'), 'gap-panel gap-x-control px-section');
  assert.equal(cn('h-8 shadow-raised text-sm', 'h-action shadow-selected text-caption'), 'h-action shadow-selected text-caption');
  assert.equal(cn('size-action min-h-action', 'size-8 min-h-8'), 'size-8 min-h-8');
  assert.equal(cn('h-field-control text-body text-foreground', 'h-action text-micro'), 'text-foreground h-action text-micro');
  assert.equal(cn('text-detail text-caption text-reading text-heading text-title text-display'), 'text-display');
  assert.equal(cn('size-small-control', 'size-action'), 'size-action');
  assert.equal(cn('bg-primary-fill text-primary-fill-foreground hover:bg-primary-fill-hover', 'bg-card'),
    'text-primary-fill-foreground hover:bg-primary-fill-hover bg-card');
});

function luminance(hex: string) {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const [red, green, blue] = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function expectReadable(text: string, background: string) {
  const a = luminance(text);
  const b = luminance(background);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(ratio >= 4.5, `${text} on ${background} has ${ratio.toFixed(2)}:1 contrast`);
}

test('accent colors stay readable through both modes and button states', () => {
  for (const seed of ['#c5cff8', '#c6fced', '#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff']) {
    const palette = deriveThemePalette(seed, undefined);
    assert.ok(palette);
    assert.equal(palette.light.fillForeground, '#ffffff');
    for (const [colors, background, card] of [
      [palette.light, '#f4f4f6', '#ffffff'],
      [palette.dark, '#18181c', '#29292f'],
    ] as const) {
      expectReadable(colors.primary, background);
      expectReadable(colors.primary, card);
      expectReadable(colors.primary, colors.selection);
      expectReadable(colors.primaryForeground, colors.primary);
      expectReadable(colors.fillForeground, colors.fill);
      expectReadable(colors.fillForeground, colors.hover);
      assert.notEqual(colors.fill, colors.hover);
    }
  }
});

test('custom backgrounds and invalid accent values use readable colors or the host preset', () => {
  for (const background of ['#000000', '#757575', '#ffffff']) {
    const palette = deriveThemePalette('#c6fced', background, 'paper');
    assert.ok(palette);
    expectReadable(palette.light.primary, background);
    expectReadable(palette.light.primary, palette.light.selection);
    expectReadable(palette.dark.primary, '#302a22');
  }
  assert.equal(deriveThemePalette('var(--accent)', undefined), null);
});

test('all built-in theme accent presets produce readable light and dark palettes', () => {
  for (const preset of THEME_ACCENT_PRESETS) {
    const palette = deriveThemePalettePair(preset.light, preset.dark);
    assert.ok(palette, `preset ${preset.id} should derive a palette`);
    for (const [colors, background, card] of [
      [palette.light, '#f4f4f6', '#ffffff'],
      [palette.dark, '#18181c', '#29292f'],
    ] as const) {
      expectReadable(colors.primary, background);
      expectReadable(colors.primary, card);
      expectReadable(colors.primary, colors.selection);
      expectReadable(colors.primaryForeground, colors.primary);
      expectReadable(colors.fillForeground, colors.fill);
      expectReadable(colors.fillForeground, colors.hover);
      assert.notEqual(colors.fill, colors.hover, `preset ${preset.id} hover should differ from fill`);
    }
  }
});

test('counterpart derivation produces readable colors across chromatic and neutral seeds', () => {
  for (const seed of ['#4849CD', '#A6ACFF', '#2563EB', '#E11D48', '#18181B', '#FAFAFA', '#FFCC00', '#00FF88']) {
    const dark = deriveCounterpartAccent(seed, 'dark');
    const light = deriveCounterpartAccent(seed, 'light');
    assert.ok(dark && light);
    expectReadable(dark, '#18181c');
    expectReadable(dark, '#29292f');
    expectReadable(light, '#f4f4f6');
    expectReadable(light, '#ffffff');
  }
  assert.equal(deriveCounterpartAccent('not-a-color', 'dark'), null);
});
