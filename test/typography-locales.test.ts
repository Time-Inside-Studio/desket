import assert from 'node:assert/strict';
import { test } from 'node:test';
import zhCN from '../src/renderer/shared/locales/settings/zh-CN.ts';
import zhTW from '../src/renderer/shared/locales/settings/zh-TW.ts';
import zhHK from '../src/renderer/shared/locales/settings/zh-HK.ts';
import en from '../src/renderer/shared/locales/settings/en.ts';

function typographyEntries(catalog: Record<string, string>) {
  return Object.entries(catalog)
    .filter(([key]) => key.startsWith('settings-typography-'))
    .sort(([a], [b]) => a.localeCompare(b));
}

test('settings-typography-* keys are symmetrical and non-empty across all 4 locales', () => {
  const cnEntries = typographyEntries(zhCN);
  const twEntries = typographyEntries(zhTW);
  const hkEntries = typographyEntries(zhHK);
  const enEntries = typographyEntries(en);

  assert.ok(cnEntries.length > 0, 'expected settings-typography-* keys');

  const cnKeys = cnEntries.map(([key]) => key);
  assert.deepEqual(
    twEntries.map(([key]) => key),
    cnKeys,
  );
  assert.deepEqual(
    hkEntries.map(([key]) => key),
    cnKeys,
  );
  assert.deepEqual(
    enEntries.map(([key]) => key),
    cnKeys,
  );

  for (const [locale, entries] of [
    ['zh-CN', cnEntries],
    ['zh-TW', twEntries],
    ['zh-HK', hkEntries],
    ['en', enEntries],
  ] as const) {
    for (const [key, value] of entries) {
      assert.ok(value.trim().length > 0, `${locale} ${key} must be non-empty`);
    }
  }
});

test('Chinese settings-typography-* values omit trailing periods', () => {
  for (const [locale, catalog] of [
    ['zh-CN', zhCN],
    ['zh-TW', zhTW],
    ['zh-HK', zhHK],
  ] as const) {
    for (const [key, value] of typographyEntries(catalog)) {
      assert.equal(value.endsWith('。'), false, `${locale} ${key} should not end with "。"`);
    }
  }
});
