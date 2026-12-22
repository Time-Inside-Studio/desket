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
import { GuideSteps } from '../../src/renderer/shared/ui/guide';
import { initialGuide } from '../../src/shared/contracts/operation-guide';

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

test('every language renders one accessible next step and keeps a direct import path', async () => {
  const i18n = await createI18n(['core']);
  for (const language of ['zh-CN', 'zh-HK', 'zh-TW', 'en']) {
    await i18n.changeLanguage(language);
    const render = (child) => renderToStaticMarkup(React.createElement(I18nextProvider, { i18n }, child));
    const html = render(
      React.createElement(HomeGuide, {
        goal: 'chat',
        hasCharacter: false,
        busy: false,
        canStart: true,
        navigate: () => {},
        choosePackage: () => {},
      }),
    );
    assert.equal(html.match(/aria-current="step"/g)?.length, 1);
    assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
    assert.equal(html.match(/id="browse"/g)?.length, 1);
    assert.doesNotMatch(html, /core-guide-|undefined/);
    const complete = render(React.createElement(GuideSteps, { steps: ['a', 'b'], current: 2 }));
    assert.doesNotMatch(complete, /aria-current|core-guide-/);
  }
});
