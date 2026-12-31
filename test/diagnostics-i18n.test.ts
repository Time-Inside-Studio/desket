import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstance } from 'i18next';
import { diagnosticEvents, diagnosticsCatalogs } from '../src/renderer/main/platform/diagnostics-text';

test('diagnostic catalogs share keys and translate event codes in four languages', async () => {
  const languages = ['zh-CN', 'zh-HK', 'zh-TW', 'en'] as const;
  const keys = Object.keys(diagnosticsCatalogs.en).sort();
  for (const language of languages) {
    assert.deepEqual(Object.keys(diagnosticsCatalogs[language]).sort(), keys);
    assert.equal(
      Object.values(diagnosticsCatalogs[language]).every((value) => value.length > 0),
      true,
    );
    assert.equal(
      Object.values(diagnosticsCatalogs[language]).every((value) => !value.includes('·')),
      true,
    );
    if (language !== 'en') {
      assert.equal(
        Object.values(diagnosticsCatalogs[language]).every((value) => !value.endsWith('。')),
        true,
      );
    }
    for (const key of Object.values(diagnosticEvents)) assert.ok(diagnosticsCatalogs[language][key]);
  }
  const i18n = createInstance();
  await i18n.init({
    resources: Object.fromEntries(
      languages.map((language) => [language, { diagnostics: diagnosticsCatalogs[language] }]),
    ),
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    defaultNS: 'diagnostics',
  });
  const titles = { 'zh-CN': '事件时间线', 'zh-HK': '事件時間線', 'zh-TW': '事件時間線', en: 'Event timeline' };
  for (const language of languages) {
    await i18n.changeLanguage(language);
    assert.equal(
      i18n.getFixedT(language, 'diagnostics')(($) => $.timeline),
      titles[language],
    );
  }
  const english = i18n.getFixedT('en', 'diagnostics');
  assert.equal(
    english(($) => $.eventCount, { count: 1 }),
    '1 event',
  );
  assert.equal(
    english(($) => $.eventCount, { count: 2 }),
    '2 events',
  );
  assert.equal(
    english(($) => $.cleared, { count: 1 }),
    'Cleared 1 historical log directory.',
  );
  assert.equal(
    i18n.getFixedT('zh-TW', 'diagnostics')(($) => $.eventCount, { count: 2 }),
    '包含 2 個事件',
  );
});
