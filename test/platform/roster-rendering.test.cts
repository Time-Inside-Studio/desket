const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('roster summary and controls share translated running and queued states', async () => {
  const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const { I18nextProvider } = require('react-i18next'), { resourcesFor } = require('../flat-i18n-helper.cts');
  const Module = require('node:module'), filename = path.join(__dirname, '../../src/renderer/main/platform/roster.tsx');
  const code = require('esbuild').buildSync({ entryPoints: [filename], bundle: true, platform: 'node', format: 'cjs',
    packages: 'external', write: false, jsx: 'automatic' }).outputFiles[0].text;
  const compiled = new Module(filename, module); compiled.filename = filename; compiled.paths = module.paths; compiled._compile(code, filename);
  const resources = await resourcesFor(['core']);
  const i18n = require('i18next').createInstance();
  await i18n.init({ resources, lng: 'en', fallbackLng: 'zh-CN', interpolation: { escapeValue: false } });
  const view = { instances: [
    { instanceId: 'one', visible: true, characterId: 'example.one', version: '1', phase: 'running', leaseHeld: true },
    { instanceId: 'two', visible: false, characterId: 'example.two', version: '2', phase: 'running', leaseHeld: true, syncError: 'sync-failed' },
  ], items: [{ characterId: 'example.one', version: '1', name: 'First' }, { characterId: 'example.two', version: '2', name: 'Second' }],
  budget: { queued: [{ owner: 'two' }] }, selectedInstanceId: 'one', capacity: 4, canManage: true, lastRoster: [], ui: { revision: 1 } };
  const { Tooltip } = require('radix-ui');
  const render = props => renderToStaticMarkup(
    React.createElement(I18nextProvider, { i18n },
      React.createElement(Tooltip.Provider, null, React.createElement(compiled.exports.Roster, props))),
  );
  for (const language of ['en', 'zh-CN', 'zh-HK', 'zh-TW']) {
    await i18n.changeLanguage(language);
    const labels = resources[language].translation;
    const summary = render({ view, navigate: async () => {}, summary: true });
    const full = render({ view, navigate: async () => {}, busy: false, pendingAction: '', act: async () => {} });
    for (const markup of [summary, full]) {
      assert.ok(markup.includes('First') && markup.includes('Second'));
      assert.ok(markup.includes(labels['core-status-running']));
      assert.ok(markup.includes(labels['core-status-queued']));
    }
    assert.match(full, /data-instance-id="one"/);
    assert.match(full, /data-instance-id="two"/);
    assert.match(full, /sync-failed/);
    const [first, second] = full.split('data-instance-id="two"');
    assert.ok(first.includes(labels['core-roster-hide']));
    assert.ok(second.includes(labels['core-roster-show']));
    assert.ok(second.includes(labels['core-roster-hidden']));
    assert.ok(!summary.includes('sync-failed'));
  }
});
