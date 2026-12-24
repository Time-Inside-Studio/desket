// @ts-nocheck — Render the real localized package controls without a browser.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const path = require('node:path');
const { renderToStaticMarkup } = require('react-dom/server');
const { I18nextProvider } = require('react-i18next');
const { Tooltip } = require('radix-ui');
const { createI18n, languages } = require('./flat-i18n-helper.cts');

test('package rows expose the version action and contextual menu in each language', async () => {
  const Module = require('node:module');
  const filename = path.join(__dirname, '../src/renderer/main/platform/package-management/record.tsx');
  const code = require('esbuild').buildSync({ entryPoints: [filename], bundle: true, platform: 'node', format: 'cjs',
    packages: 'external', write: false, jsx: 'automatic' }).outputFiles[0].text;
  const compiled = new Module(filename, module); compiled.filename = filename; compiled.paths = module.paths; compiled._compile(code, filename);
  const { PackageRecordCard } = compiled.exports;
  const i18n = await createI18n(['core', 'package-ui'], 'zh-CN');
  const record = {
    contentHash: 'example-a', activation: 'inactive', availability: 'ready', inUse: [], locks: [],
    trust: { status: 'trusted' },
    manifest: { packageType: 'character', packageId: 'example.character', name: 'Example', version: '1.0', publisherId: 'example.publisher' },
  };
  const previous = { ...record, contentHash: 'example-b', manifest: { ...record.manifest, version: '0.9' } };
  const render = current => renderToStaticMarkup(React.createElement(I18nextProvider, { i18n },
    React.createElement(Tooltip.Provider, null, React.createElement(PackageRecordCard, {
      record: current, available: [current, previous], selected: false, busy: false, types: {}, states: {},
      characterName: () => 'Example', onSelect() {}, onVersion() {}, onChange() {}, onReviewPermissions() {},
      onSetting() {}, onPluginAction() {}, onDetails() {}, onUninstall() {},
    }))));

  for (const language of languages) {
    await i18n.changeLanguage(language);
    const markup = render(record);
    const action = i18n.t('package-ui-default', { ns: 'package-ui', name: 'Example' });
    const more = i18n.t('package-ui-more-for', { ns: 'package-ui', name: 'Example' });
    assert.ok(markup.includes('aria-label="' + action + '"'));
    assert.ok(markup.includes('aria-label="' + more + '"'));
    assert.match(markup, /aria-haspopup="menu"/);
    assert.ok(markup.indexOf('example.character') < markup.indexOf('example.publisher'));
    assert.match(markup, /<option[^>]*>1\.0/);
    assert.match(markup, /<option[^>]*>0\.9/);

    const inUse = render({ ...record, activation: 'active', inUse: [{ instanceId: 'example-instance' }] });
    const blocked = i18n.t('package-ui-in-use-action', { ns: 'package-ui', action: i18n.t('package-ui-disable-package', { ns: 'package-ui', name: 'Example' }) });
    assert.ok(inUse.includes('aria-label="' + blocked + '"'));
    assert.match(inUse, /aria-disabled="true"/);
  }
});
