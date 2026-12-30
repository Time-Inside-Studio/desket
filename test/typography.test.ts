import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  applyTypography,
  DEFAULT_TYPOGRAPHY_PREFERENCE,
  FONT_PRESETS,
  FONT_SIZE_SCALES,
  resolveTypographyVars,
  sanitizeTypographyPreference,
  type TypographyPreference,
} from '../src/renderer/shared/typography.ts';

function createMockElement() {
  const properties = new Map<string, string>();
  const style = {
    setProperty(name: string, value: string) {
      properties.set(name, value);
    },
    removeProperty(name: string) {
      properties.delete(name);
    },
  };
  return { element: { style } as unknown as HTMLElement, properties };
}

test('sanitizeTypographyPreference handles invalid values and normalizes defaults', () => {
  assert.deepEqual(sanitizeTypographyPreference(null), DEFAULT_TYPOGRAPHY_PREFERENCE);
  assert.deepEqual(sanitizeTypographyPreference('invalid'), DEFAULT_TYPOGRAPHY_PREFERENCE);
  assert.deepEqual(
    sanitizeTypographyPreference({
      fontMode: 'invalid',
      fontPreset: 'unknown',
      systemFontFamily: 123,
      fontSize: 'huge',
    }),
    DEFAULT_TYPOGRAPHY_PREFERENCE,
  );
  assert.deepEqual(
    sanitizeTypographyPreference({
      fontMode: 'system',
      fontPreset: 'serif',
      systemFontFamily: '   ',
      fontSize: 'large',
    }),
    {
      fontMode: 'preset',
      fontPreset: 'default',
      systemFontFamily: '',
      fontSize: 'large',
    },
  );
});

test('sanitizeTypographyPreference strips CSS injection characters and caps length at 128', () => {
  const dirty = sanitizeTypographyPreference({
    fontMode: 'system',
    fontPreset: 'default',
    systemFontFamily: 'Inter; } body { color: red\r\n\0\\',
    fontSize: 'default',
  });
  assert.equal(dirty.fontMode, 'system');
  assert.equal(dirty.systemFontFamily, 'Inter  body  color: red');
  assert.ok(!/[;{}\\\r\n\0]/.test(dirty.systemFontFamily));

  const longName = 'A'.repeat(200);
  const capped = sanitizeTypographyPreference({
    fontMode: 'system',
    fontPreset: 'default',
    systemFontFamily: longName,
    fontSize: 'default',
  });
  assert.equal(capped.systemFontFamily.length, 128);

  const onlyForbidden = sanitizeTypographyPreference({
    fontMode: 'system',
    fontPreset: 'default',
    systemFontFamily: ';{}\\\r\n\u0000',
    fontSize: 'comfortable',
  });
  assert.deepEqual(onlyForbidden, {
    fontMode: 'preset',
    fontPreset: 'default',
    systemFontFamily: '',
    fontSize: 'comfortable',
  });
});

test('resolveTypographyVars resolves font stacks, priority, and fallback chain', () => {
  const fallback =
    'Geist, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif';

  const defaultVars = resolveTypographyVars(DEFAULT_TYPOGRAPHY_PREFERENCE);
  assert.equal(defaultVars.userFontStack, null);
  assert.deepEqual(defaultVars.sizeVars, {});

  for (const preset of FONT_PRESETS) {
    assert.ok(preset.stack.endsWith(fallback), `preset ${preset.id} must end with fallback chain`);
    const resolved = resolveTypographyVars({
      fontMode: 'preset',
      fontPreset: preset.id,
      systemFontFamily: '',
      fontSize: 'default',
    });
    if (preset.id === 'default') {
      assert.equal(resolved.userFontStack, null);
    } else {
      assert.equal(resolved.userFontStack, preset.stack);
    }
  }

  const systemVars = resolveTypographyVars({
    fontMode: 'system',
    fontPreset: 'default',
    systemFontFamily: 'PingFang "SC"',
    fontSize: 'default',
  });
  assert.equal(systemVars.userFontStack, `${JSON.stringify('PingFang "SC"')}, ${fallback}`);
});

test('resolveTypographyVars matches exact 5-step damped scale and throws on unknown ids', () => {
  const expected: Record<string, Record<string, string>> = {
    compact: {
      '--ui-detail': '10px',
      '--ui-micro': '10px',
      '--ui-caption': '11px',
      '--ui-body': '12px',
      '--ui-reading': '13px',
      '--ui-heading': '14px',
      '--ui-title': '17px',
      '--ui-display': '22px',
    },
    default: {},
    comfortable: {
      '--ui-detail': '11px',
      '--ui-micro': '12px',
      '--ui-caption': '13px',
      '--ui-body': '14px',
      '--ui-reading': '15.5px',
      '--ui-heading': '16.5px',
      '--ui-title': '19px',
      '--ui-display': '25.5px',
    },
    large: {
      '--ui-detail': '12px',
      '--ui-micro': '13px',
      '--ui-caption': '14.5px',
      '--ui-body': '16px',
      '--ui-reading': '17px',
      '--ui-heading': '18px',
      '--ui-title': '20.5px',
      '--ui-display': '27px',
      '--ui-compact-height': '32px',
      '--ui-small-height': '34px',
      '--ui-field-height': '38px',
    },
    xlarge: {
      '--ui-detail': '13px',
      '--ui-micro': '14px',
      '--ui-caption': '16px',
      '--ui-body': '17.5px',
      '--ui-reading': '19px',
      '--ui-heading': '20px',
      '--ui-title': '22px',
      '--ui-display': '29px',
      '--ui-compact-height': '34px',
      '--ui-small-height': '36px',
      '--ui-field-height': '40px',
    },
  };

  assert.equal(FONT_SIZE_SCALES.length, 5);
  for (const scale of FONT_SIZE_SCALES) {
    const resolved = resolveTypographyVars({
      fontMode: 'preset',
      fontPreset: 'default',
      systemFontFamily: '',
      fontSize: scale.id,
    });
    assert.deepEqual(resolved.sizeVars, expected[scale.id]);
  }

  assert.throws(() =>
    resolveTypographyVars({
      fontMode: 'preset',
      fontPreset: 'default',
      systemFontFamily: '',
      fontSize: 'giant' as TypographyPreference['fontSize'],
    }),
  );
  assert.throws(() =>
    resolveTypographyVars({
      fontMode: 'preset',
      fontPreset: 'unknown' as TypographyPreference['fontPreset'],
      systemFontFamily: '',
      fontSize: 'default',
    }),
  );
});

test('applyTypography sets and clears inline vars without touching font-size or zoom', () => {
  const { element, properties } = createMockElement();

  applyTypography(
    {
      fontMode: 'preset',
      fontPreset: 'serif',
      systemFontFamily: '',
      fontSize: 'xlarge',
    },
    element,
  );
  assert.ok(properties.get('--user-ui-font')?.includes('"Source Han Serif SC"'));
  assert.equal(properties.get('--ui-reading'), '19px');
  assert.equal(properties.get('--ui-field-height'), '40px');
  assert.equal(properties.has('font-size'), false);
  assert.equal(properties.has('zoom'), false);

  applyTypography(DEFAULT_TYPOGRAPHY_PREFERENCE, element);
  assert.equal(properties.size, 0);
});

test('CSS and ThemeScope give --user-ui-font precedence over --role-theme-font', () => {
  const themeCss = readFileSync(new URL('../src/renderer/main/theme.css', import.meta.url), 'utf8');
  const longChatCss = readFileSync(new URL('../src/renderer/main/long-chat.css', import.meta.url), 'utf8');
  const sceneCss = readFileSync(new URL('../src/renderer/workshop/scene-theme.css', import.meta.url), 'utf8');
  const themeTsx = readFileSync(new URL('../src/renderer/main/platform/theme.tsx', import.meta.url), 'utf8');

  assert.ok(
    themeCss.includes(
      "--ui-font: var(--user-ui-font, var(--role-theme-font, Geist), 'Microsoft YaHei UI', 'Segoe UI', sans-serif);",
    ),
  );
  assert.ok(themeCss.includes('--reading-font: var(--ui-font);'));
  assert.ok(themeCss.includes('font-size: 14px;'));
  assert.ok(!longChatCss.includes('--reading-font: var(--role-theme-font'));
  assert.ok(!longChatCss.includes('--ui-font: var(--reading-font)'));
  assert.ok(sceneCss.includes('font-family: var(--ui-font);'));
  assert.ok(themeTsx.includes('var(--user-ui-font, "pet-theme-${theme.id}", Geist, sans-serif)'));
});
