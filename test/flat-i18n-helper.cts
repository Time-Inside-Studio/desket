// @ts-nocheck — Synthetic i18next instances for renderer regression fixtures.
const languages = ['zh-CN', 'zh-HK', 'zh-TW', 'en'];
async function resourcesFor(groups) {
  return Object.fromEntries(await Promise.all(languages.map(async language => {
    const catalogs = await Promise.all(groups.map(async group => (await import(`../src/renderer/shared/locales/${group}/${language}.ts`)).default));
    return [language, { translation: Object.assign({}, ...catalogs), ...Object.fromEntries(groups.map((group, index) => [group, catalogs[index]])) }];
  })));
}
async function createI18n(groups, language = 'en') {
  const i18n = require('i18next').createInstance();
  await i18n.init({ resources: await resourcesFor(groups), lng: language, fallbackLng: 'zh-CN', keySeparator: false, interpolation: { escapeValue: false } });
  return i18n;
}
module.exports = { languages, resourcesFor, createI18n };
