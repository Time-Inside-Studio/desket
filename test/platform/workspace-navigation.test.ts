import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { Breadcrumbs, nextBreadcrumbs, type PageLocation } from '../../src/renderer/main/platform/breadcrumbs';
import { Shortcuts } from '../../src/renderer/main/platform/shortcuts';
import { defaultShortcuts, formatShortcut, shortcutFromEvent } from '../../src/shared/contracts/desktop-shortcuts';
import { MorePage } from '../../src/renderer/main/platform/workspace/more-page';
import { MultiSelect, choiceList } from '../../src/renderer/shared/ui/multi-select';
import { Input } from '../../src/renderer/shared/ui/input';
import { NativeSwitch } from '../../src/renderer/shared/ui/switch';

const { createI18n } = require('../flat-i18n-helper.cts');

test('workspace paths use the current page as their only heading and link every ancestor', async () => {
  const i18n = await createI18n(['core']);
  const home = { page: 'home' };
  const library = { page: 'library' };
  const target = { characterId: 'example', version: '2' };
  const archive = { page: 'archive', target };
  const role = { page: 'role', target };
  for (const language of ['zh-CN', 'zh-HK', 'zh-TW', 'en']) {
    await i18n.changeLanguage(language);
    const labels = Object.fromEntries(
      ['home', 'library', 'archive', 'role', 'graph'].map((page) => [page, i18n.t('core-nav-' + page)]),
    );
    const render = (entries: PageLocation[]) =>
      renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(Breadcrumbs, {
            entries,
            labels,
            onNavigate: () => {},
            characters: [
              { ...target, version: '1', name: 'Previous' },
              { ...target, name: 'Example' },
            ],
          }),
        ),
      );
    const root = render([home]);
    assert.ok(root.includes('>' + labels.home + '</h1>'));
    assert.doesNotMatch(root, /<nav|<button/);
    const primary = render(nextBreadcrumbs([home], library));
    assert.ok(primary.includes('aria-label="' + i18n.t('core-view-breadcrumb') + '"'));
    assert.ok(primary.includes('>' + labels.home + '</button>'));
    assert.ok(primary.includes('>' + labels.library + '</h1>'));
    const nested = render([home, library, archive, role]);
    assert.equal(nested.match(/<button /g)?.length, 3);
    assert.equal(nested.match(/<h1 /g)?.length, 1);
    assert.match(nested, /<h1 [^>]*aria-current="page"/);
    assert.ok(nested.includes('>' + labels.archive + '</button>'));
    assert.ok(nested.includes('>' + labels.role + ' / Example</h1>'));
    assert.doesNotMatch(nested, /Previous/);
    const graph = render(nextBreadcrumbs([home, library, archive], { page: 'graph', target }));
    assert.ok(graph.includes('>' + labels.archive + ' / Example</button>'));
    assert.ok(graph.includes('>' + labels.graph + '</h1>'));
  }
});

test('secondary pages have a return path and a graph opened from the archive preserves its source', () => {
  const home = { page: 'home' };
  for (const page of ['plugins', 'pocket', 'graph']) {
    assert.deepEqual(nextBreadcrumbs([home], { page }), [home, { page: 'more' }, { page }]);
  }
  const archive = { page: 'archive', target: { characterId: 'example', version: '1' } };
  const role = { page: 'role', target: { ...archive.target, section: 'models' } };
  const bots = { page: 'settings', target: { section: 'connections' } };
  assert.deepEqual(nextBreadcrumbs([home, archive, role], bots), [home, archive, role, { page: 'settings' }, bots]);
  const graph = { page: 'graph', target: archive.target };
  assert.deepEqual(nextBreadcrumbs([home, archive], graph), [home, archive, graph]);
  const library = { page: 'library' };
  assert.deepEqual(nextBreadcrumbs([home, library], graph), [home, library, graph]);
  assert.deepEqual(nextBreadcrumbs([home], { page: 'usage' }), [
    home,
    { page: 'settings', target: { section: 'links' } },
    { page: 'usage' },
  ]);
});

test('all settings tabs and secondary pages share the three-level settings path', async () => {
  const i18n = await createI18n(['core', 'settings']);
  await i18n.changeLanguage('zh-CN');
  const home = { page: 'home' };
  const settings = { page: 'settings' };
  const sectionLabels = {
    general: '通用',
    desktop: '全局角色设置',
    links: 'AI 聊天服务',
    connections: 'Bot 连接',
  };
  const labels = {
    home: '我的空间',
    settings: '设置',
    shortcuts: '快捷键',
    diagnostics: '日志与诊断',
    changelog: '更新日志',
    about: '关于',
  };

  for (const [section, sectionLabel] of Object.entries(sectionLabels)) {
    const trail = nextBreadcrumbs([home], { page: 'settings', target: { section } });
    assert.deepEqual(trail, [home, settings, { page: 'settings', target: { section } }]);
    const html = renderToStaticMarkup(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(Breadcrumbs, { entries: trail, labels, sectionLabels, onNavigate: () => {} }),
      ),
    );
    assert.ok(html.includes('>我的空间</button>'));
    assert.ok(html.includes('>设置</button>'));
    assert.ok(html.includes('>' + sectionLabel + '</h1>'));
    assert.equal(html.match(/<h1 /g)?.length, 1);
  }

  assert.deepEqual(nextBreadcrumbs([home], { page: 'settings' }), [
    home,
    settings,
    { page: 'settings', target: { section: 'general' } },
  ]);
  for (const page of ['shortcuts', 'diagnostics', 'changelog', 'about']) {
    const trail = nextBreadcrumbs([home, settings], { page });
    assert.deepEqual(trail, [home, settings, { page }]);
  }
  const about = nextBreadcrumbs([home, settings], { page: 'about' });
  assert.deepEqual(nextBreadcrumbs(about, { page: 'data-usage' }), [...about, { page: 'data-usage' }]);
});

test('More only offers relationships when that contribution is present', async () => {
  const i18n = await createI18n(['core', 'platform-extra']);
  const render = (enabled: boolean) =>
    renderToStaticMarkup(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(MorePage, {
          navigate: () => {},
          graph: enabled ? { id: 'test.graph', page: 'graph', kind: 'navigation' } : undefined,
        }),
      ),
    );
  const basic = render(false);
  assert.match(basic, /data-page="plugins"/);
  assert.match(basic, /data-page="pocket"/);
  assert.doesNotMatch(basic, /data-page="graph"/);
  assert.match(render(true), /data-contribution-id="test.graph"/);
});

test('multi-choice fields keep native form semantics without restyling switches', () => {
  const choice = renderToStaticMarkup(
    React.createElement(Input, { type: 'checkbox', name: 'choices', defaultChecked: true }),
  );
  assert.match(choice, /<input /);
  assert.match(choice, /data-slot="checkbox"/);
  assert.match(choice, /checked=""/);
  assert.match(choice, /name="choices"/);
  const toggle = renderToStaticMarkup(React.createElement(NativeSwitch, { disabled: true }));
  assert.match(toggle, /role="switch"/);
  assert.doesNotMatch(toggle, /data-slot="checkbox"/);
});

test('shortcut reference groups the four character actions separately from window navigation', async () => {
  const i18n = await createI18n(['core']);
  for (const language of ['zh-CN', 'zh-HK', 'zh-TW', 'en']) {
    await i18n.changeLanguage(language);
    const html = renderToStaticMarkup(React.createElement(I18nextProvider, { i18n }, React.createElement(Shortcuts)));
    assert.equal(html.match(/<section/g)?.length, 3);
    for (const key of ['Control+Alt+H', 'Control+Alt+C', 'Control+Alt+F', 'Control+Alt+R', 'Control+Shift+S']) {
      assert.ok(html.includes(key));
    }
    assert.doesNotMatch(html, /core-shortcuts-/);
    const registered = renderToStaticMarkup(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(Shortcuts, {
          status: {
            'Control+Alt+H': 'unavailable',
            'Control+Alt+C': 'pending',
            'Control+Alt+F': 'ready',
            'Control+Alt+R': 'ready',
          },
        }),
      ),
    );
    assert.equal(registered.match(/role="status"/g)?.length, 1);
    assert.doesNotMatch(registered, /core-shortcuts-/);
    if (language === 'zh-CN') {
      assert.match(html, /等待角色启动/);
      assert.match(registered, /从托盘或菜单栏选择「隐藏角色与聊天窗口」/);
      assert.match(registered, /检查中/);
      assert.match(registered, />可用</);
    }
  }
});

test('Mac shortcuts distinguish Command from Control and use physical keys for Option combinations', async () => {
  const i18n = await createI18n(['core']);
  const bindings = defaultShortcuts(true);
  const event = { code: 'KeyS', ctrlKey: false, altKey: false, shiftKey: true, metaKey: true };
  assert.equal(shortcutFromEvent(event), bindings.navigation);
  assert.equal(formatShortcut(bindings.navigation, true), '⇧⌘S');
  assert.equal(formatShortcut(bindings.visibility, true), '⌃⌥H');
  assert.equal(shortcutFromEvent({ ...event, metaKey: false, ctrlKey: true }), defaultShortcuts(false).navigation);
  bindings.navigation = 'Alt+Meta+7';
  assert.equal(shortcutFromEvent({ ...event, code: 'Digit7', shiftKey: false, altKey: true }), bindings.navigation);
  const html = renderToStaticMarkup(
    React.createElement(I18nextProvider, { i18n }, React.createElement(Shortcuts, { mac: true, bindings })),
  );
  assert.ok(html.includes('Option+Command+7'));
  assert.doesNotMatch(html, />(Ctrl|Alt)</);
  assert.equal(html.match(/aria-haspopup="dialog"/g)?.length, 5);
});

test('restore preview counts only files from selected groups', async () => {
  const { restoreSelection } = await import('../../src/renderer/main/backup-panel');
  const files = [
    { group: 'state', overwrite: true, path: 'a' },
    { group: 'journal', overwrite: true, path: 'b' },
    { group: 'state', overwrite: false, path: 'c' },
  ] as const;
  assert.deepEqual(restoreSelection([...files], ['state']), {
    included: [files[0], files[2]],
    overwrite: 1,
    added: 1,
    skipped: 1,
  });
  assert.equal(restoreSelection([...files], []).included.length, 0);
});

test('choice search keeps the complete selection and lets a full list be reduced', () => {
  const options = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
    { value: 'c', label: 'Gamma', disabled: true },
  ];
  const filtered = choiceList(options, ['a'], ' BET ', 1);
  assert.deepEqual(filtered.selected, [options[0]]);
  assert.deepEqual(filtered.rows, [{ ...options[1], checked: false, blocked: true }]);
  assert.equal(choiceList(options, ['a'], 'missing', 1).rows.length, 0);
  assert.equal(choiceList(options, ['a'], '', 1).rows[0].blocked, false);
  assert.equal(choiceList(options, [], '', 1).rows[2].blocked, true);
});

test('choice triggers announce selections and localize empty lists in every language', async () => {
  const i18n = await createI18n(['core']);
  for (const language of ['zh-CN', 'zh-HK', 'zh-TW', 'en']) {
    await i18n.changeLanguage(language);
    const render = (options: { label: string; value: string }[]) =>
      renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(MultiSelect, {
            options,
            label: 'Participants',
            value: ['a'],
            limit: 4,
            onChange: () => {},
          }),
        ),
      );
    const html = render([{ value: 'a', label: 'Alpha' }]);
    assert.match(html, /aria-label="Participants \/ Alpha"/);
    assert.ok(html.includes('1 / 4'));
    assert.match(render([]), /disabled/);
    assert.doesNotMatch(render([]), /core-choice-/);
  }
});
