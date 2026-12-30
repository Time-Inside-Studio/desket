import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import {
  activeGoal,
  freshWorkspace,
  homeStep,
  pairingStep,
} from '../../src/renderer/main/platform/workspace/guide-plan';
import { HomeGuide } from '../../src/renderer/main/platform/workspace/home-guide';
import { guidePosition } from '../../src/renderer/shared/ui/guide-position';
import { HomeHero } from '../../src/renderer/main/platform/workspace/home-hero';
import { AboutPage } from '../../src/renderer/main/platform/workspace/about-page';
import { nextBreadcrumbs } from '../../src/renderer/main/platform/breadcrumbs';
import { GuideHelp } from '../../src/renderer/main/platform/guidance';
import { MultilineCopy } from '../../src/renderer/shared/ui/tooltip';
import { guideModules, homeStates, initialGuide, moduleTasks, tasks } from '../../src/shared/contracts/operation-guide';

const { operate } = require('../../dist/runtime/platform/operation-guide.cjs');
const { createI18n } = require('../flat-i18n-helper.cts');

test('local guide keeps goals, skip and replay isolated by data root and outside role settings', () => {
  const root = mkdtempSync(join(tmpdir(), 'guide-'));
  const other = join(root, 'other');
  try {
    assert.deepEqual(operate(root, { action: 'read' }), initialGuide());
    operate(root, { action: 'choose', goal: 'chat', ignored: 'example' });
    operate(root, { action: 'dismiss', task: 'editor' }, true);
    operate(root, { action: 'dismiss', task: 'editor' }, true);
    assert.deepEqual(operate(root, { action: 'read' }), { home: 'chat', dismissed: ['editor'] });
    assert.deepEqual(operate(other, { action: 'read' }), initialGuide());
    assert.throws(() => operate(root, { action: 'skip' }, true));
    assert.throws(() => operate(root, { action: 'dismiss', task: 'models' }, true));
    assert.throws(() => operate(root, { action: 'choose', goal: 'invalid' }));
    assert.equal(activeGoal(operate(root, { action: 'skip' }), true), null);
    assert.deepEqual(operate(root, { action: 'replay' }), { home: 'desktop', dismissed: [] });
    assert.equal(activeGoal(operate(root, { action: 'finish' }), false), null);
    const file = join(root, 'platform-settings.operation-guide.json');
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))).sort(), ['dismissed', 'home', 'version']);
    writeFileSync(file + '.lock', '');
    assert.throws(() => operate(root, { action: 'replay' }));
    rmSync(file + '.lock');
    assert.equal(operate(root, { action: 'replay' }).home, 'desktop');
    for (const data of ['{', JSON.stringify({ version: 99, ...initialGuide() })]) {
      writeFileSync(file, data);
      assert.throws(() => operate(root, { action: 'replay' }));
      assert.equal(readFileSync(file, 'utf8'), data);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('DevTools changes one guide flag at a time and can restore first use', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'guide-flags-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  operate(root, { action: 'dismiss', task: 'editor' }, true);
  for (const home of homeStates) {
    operate(root, { action: 'dev', flag: 'home', value: home });
    assert.deepEqual(operate(root, { action: 'read' }), { home, dismissed: ['editor'] });
  }
  operate(root, { action: 'dev', flag: 'home', value: 'chat' });
  for (const flag of tasks) {
    operate(root, { action: 'dev', flag, value: false });
    operate(root, { action: 'dev', flag, value: false });
  }
  for (const flag of tasks) {
    operate(root, { action: 'dev', flag, value: true });
    const saved = operate(root, { action: 'read' });
    assert.equal(saved.home, 'chat');
    assert.deepEqual(saved.dismissed.sort(), tasks.filter((task) => task !== flag).sort());
    operate(root, { action: 'dev', flag, value: false });
  }
  const before = operate(root, { action: 'read' });
  assert.throws(() => operate(root, { action: 'dev', flag: 'home', value: 'invalid' }));
  assert.throws(() => operate(root, { action: 'dev', flag: 'invalid', value: true }));
  assert.throws(() => operate(root, { action: 'dev', flag: 'models', value: 'false' }));
  assert.throws(() => operate(root, { action: 'dev', flag: 'reset' }, true));
  assert.deepEqual(operate(root, { action: 'read' }), before);
  operate(root, { action: 'dev', flag: 'reset' });
  assert.deepEqual(operate(root, { action: 'read' }), initialGuide());
});

test('empty libraries offer optional help while existing or unavailable libraries keep their normal home', () => {
  const empty = { items: [], extensions: [], instances: [], launchHistory: [] };
  assert.equal(freshWorkspace(empty), true);
  assert.equal(freshWorkspace({ ...empty, libraryAvailable: false }), false);
  assert.equal(freshWorkspace({ ...empty, historyError: 'unavailable' }), false);
  assert.equal(freshWorkspace({ ...empty, launchHistory: [{ characterId: 'example', startedAt: 1 }] }), false);
  assert.equal(activeGoal(initialGuide(), false), null);
  assert.equal(activeGoal(initialGuide(), true), 'desktop');
  assert.equal(activeGoal({ home: 'chat', dismissed: [] }, false), 'chat');
});

test('step advances only with the current character, surface and model state', () => {
  const instance = { instanceId: 'a', visible: true };
  assert.equal(homeStep('chat', false), 'install');
  assert.equal(homeStep('chat', true), 'launch');
  assert.equal(homeStep('desktop', true, { ...instance, visible: false }), 'restore');
  assert.equal(homeStep('desktop', true, { ...instance, minimized: true }), 'restore');
  assert.equal(homeStep('chat', true, { ...instance, surface: 'scene' }), 'scene');
  assert.equal(homeStep('desktop', true, { ...instance, clickThrough: true }), 'restricted');
  assert.equal(homeStep('desktop', true, instance), 'interact');
  assert.equal(homeStep('chat', true, instance), 'setup');
  assert.equal(homeStep('chat', true, instance, true), 'talk');
  assert.equal(homeStep('explore', false), 'explore');
});

test('pairing never counts a pending approval or a draft as saved sync permissions', () => {
  const status = { paired: false, needsReview: false };
  assert.equal(pairingStep(status, false), 0);
  assert.equal(pairingStep({ ...status, invite: 'example' }, false), 1);
  assert.equal(pairingStep({ ...status, paired: true, pending: {} }, false), 1);
  assert.equal(pairingStep({ ...status, paired: true, needsReview: true }, false), 2);
  assert.equal(pairingStep({ ...status, paired: true }, true), 2);
  assert.equal(pairingStep({ ...status, paired: true }, false), null);
});

test('the spotlight stays on screen without covering its target', () => {
  const bubble = { width: 320, height: 220 };
  const viewport = { width: 640, height: 480 };
  const target = { left: 545, top: 15, width: 80, height: 36 };
  const below = guidePosition(target, bubble, viewport)!;
  assert.equal(below.side, 'bottom');
  assert.ok(below.card.left + bubble.width <= viewport.width);
  assert.ok(below.card.top > below.ring.top + below.ring.height);
  assert.equal(below.arrow + below.card.left, target.left + target.width / 2);
  const above = guidePosition({ ...target, top: 410 }, bubble, viewport)!;
  assert.equal(above.side, 'top');
  assert.ok(above.card.top + bubble.height < above.ring.top);
  const side = guidePosition({ ...target, top: 200 }, bubble, viewport)!;
  assert.equal(side.side, 'left');
  assert.ok(side.card.left + bubble.width < side.ring.left);
  const narrow = guidePosition(
    { ...target, left: 80, top: 200 },
    { ...bubble, height: 600 },
    { width: 344, height: 400 },
  )!;
  assert.ok(narrow.card.maxHeight < 200);
  assert.equal(guidePosition({ ...target, width: 0 }, bubble, viewport), null);
  assert.equal(guidePosition({ ...target, top: 510 }, bubble, viewport), null);
});

test('every language keeps one real import control and no inline guide during startup', async () => {
  const i18n = await createI18n(['core']);
  for (const language of ['zh-CN', 'zh-HK', 'zh-TW', 'en']) {
    await i18n.changeLanguage(language);
    const html = renderToStaticMarkup(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(HomeGuide, { goal: 'chat', hasCharacter: false, canStart: true, navigate: () => {} }),
        React.createElement(HomeHero, {
          firstRole: true,
          canImport: true,
          busy: false,
          canStart: true,
          canLaunch: true,
          hasHistory: false,
          pendingAction: '',
          requestImport: () => {},
          navigate: async () => {},
          launch: async () => {},
          act: async () => {},
        }),
      ),
    );
    assert.equal(html.match(/id="browse"/g)?.length, 1);
    assert.doesNotMatch(html, /aria-current="step"|core-guide-|undefined/);
  }
});

test('modular tour replay clears only the requested module flags and recovers from skipped state', () => {
  const root = mkdtempSync(join(tmpdir(), 'guide-modules-'));
  try {
    for (const task of tasks) {
      operate(root, { action: 'dismiss', task });
    }
    operate(root, { action: 'skip' });
    for (const mod of guideModules) {
      const updated = operate(root, { action: 'replay-module', module: mod });
      assert.notEqual(updated.home, 'skipped');
      for (const cleared of moduleTasks[mod]) {
        assert.equal(updated.dismissed.includes(cleared), false);
      }
      for (const cleared of moduleTasks[mod]) {
        operate(root, { action: 'dismiss', task: cleared });
      }
    }
    assert.throws(() => operate(root, { action: 'replay-module', module: 'invalid' as never }));
    assert.throws(() => operate(root, { action: 'replay-module', module: 'ai' }, true));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('multiline copy splits parallel lines and bolds colon prefixes without altering single-line text', () => {
  const single = renderToStaticMarkup(React.createElement(MultilineCopy, { text: '单行说明文字' }));
  assert.match(single, /单行说明文字/);
  assert.doesNotMatch(single, /<strong>/);
  const multi = renderToStaticMarkup(
    React.createElement(MultilineCopy, {
      text: '顺延：只看之前的对话与记忆\n独立：不读写长期记忆',
    }),
  );
  assert.match(multi, /<strong[^>]*>顺延：<\/strong>只看之前的对话与记忆/);
  assert.match(multi, /<strong[^>]*>独立：<\/strong>不读写长期记忆/);
});

test('about page exposes feature tutorials as a secondary sub-page with nested breadcrumbs', async () => {
  const trail = nextBreadcrumbs([{ page: 'home' }, { page: 'settings' }, { page: 'about' }], { page: 'tutorials' });
  assert.deepEqual(trail, [{ page: 'home' }, { page: 'settings' }, { page: 'about' }, { page: 'tutorials' }]);
  const i18n = await createI18n(['core']);
  for (const language of ['zh-CN', 'zh-HK', 'zh-TW', 'en']) {
    await i18n.changeLanguage(language);
    const aboutHtml = renderToStaticMarkup(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(AboutPage, {
          version: '0.1.4-dev',
          buildId: 'build-1',
          bunVersion: '1.4.4',
          onOpenTutorials: () => {},
          onDataUsage: () => {},
        }),
      ),
    );
    assert.match(aboutHtml, /id="open-tutorials"/);
    assert.match(aboutHtml, /data-return-focus="about-data-usage"/);
    const tutorialsHtml = renderToStaticMarkup(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(GuideHelp, {
          onBack: () => {},
          onReplay: () => {},
          onReplayModule: () => {},
        }),
      ),
    );
    assert.match(tutorialsHtml, /id="page-tutorials"/);
    assert.match(tutorialsHtml, /id="guide-replay"/);
    assert.doesNotMatch(aboutHtml + tutorialsHtml, /core-nav-|core-guide-|undefined/);
  }
});
