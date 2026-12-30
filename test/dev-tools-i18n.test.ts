import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstance } from 'i18next';
import { devToolsCatalogs } from '../src/renderer/main/platform/dev-tools-text';

test('developer memory diagnostics provides all labels in four languages', async () => {
  const languages = ['zh-CN', 'zh-HK', 'zh-TW', 'en'] as const;
  const keys = Object.keys(devToolsCatalogs.en).sort();
  for (const language of languages) {
    assert.deepEqual(Object.keys(devToolsCatalogs[language]).sort(), keys);
    assert.equal(
      Object.values(devToolsCatalogs[language]).every((value) => value.length > 0),
      true,
    );
  }
  const i18n = createInstance();
  await i18n.init({
    resources: Object.fromEntries(languages.map((language) => [language, { 'dev-tools': devToolsCatalogs[language] }])),
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    defaultNS: 'dev-tools',
  });
  const titles = { 'zh-CN': '内存监控', 'zh-HK': '記憶體監控', 'zh-TW': '記憶體監控', en: 'Memory monitor' };
  for (const language of languages) {
    await i18n.changeLanguage(language);
    assert.equal(
      i18n.getFixedT(language, 'dev-tools')(($) => $.title),
      titles[language],
    );
  }
});
