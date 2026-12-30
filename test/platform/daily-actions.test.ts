import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { ActionDrawer, careChanges, type DailyView } from '../../src/renderer/main/panel/components/daily-actions';

const { createI18n } = require('../flat-i18n-helper.cts');
const { dailyActionStatus } = require('../../dist/runtime/role-state-delivery.cjs');
const { createCareRuntime } = require('../../dist/runtime/plugins/care-runtime.cjs');
const { createCareHandle } = require('../../dist/runtime/platform/care-service.cjs');
const { createDaily } = require('../../dist/runtime/daily-factory.cjs');

function fixture() {
  const provider = createCareRuntime();
  let active = true;
  const care = createCareHandle(() => (active ? provider : null));
  const daily = createDaily({
    behavior: {
      actions: {},
      home: [],
      daily: {
        cooldowns: { drink: 5000, massage: 0, groom: 100, play: 2000 },
        actions: { drink: [['Example']], wine: [['Example']], play: [['Example']], groom: [] },
      },
    },
    canon: { annotateLocal: (line: unknown) => line },
  });
  const state = { interactions: { drink: 1000, play: 1000 }, energy: 10, hunger: 100, settings: {} };
  return {
    status: (now: number) => dailyActionStatus(daily, care, state, now),
    state,
    pause() {
      active = false;
    },
    close() {
      care.dispose();
      provider.close();
    },
  };
}

test('notebook actions need both a declared cooldown and dialogue, with built-in actions preserved', () => {
  const f = fixture();
  try {
    const original = structuredClone(f.state);
    const actions = f.status(1500);
    assert.deepEqual(Object.keys(actions), ['pet', 'feed', 'play', 'drink', 'bath']);
    assert.deepEqual(actions.drink, { readyAt: 6000 });
    assert.deepEqual(actions.play, { readyAt: 3000, reason: 'tired' });
    assert.equal(actions.feed.reason, 'full');
    assert.deepEqual(f.status(6000).drink, {});
    f.pause();
    assert.deepEqual(f.status(1500).play, {});
    assert.deepEqual(f.state, original);
  } finally {
    f.close();
  }
});

test('temporary restrictions stay next to their actions and unavailable actions cannot be submitted', async () => {
  const i18n = await createI18n(['core', 'companion', 'panel'], 'zh-CN');
  const base: DailyView = {
    values: { hunger: 65, energy: 10, cleanliness: 90 },
    actions: { pet: {}, play: { reason: 'tired' }, drink: { readyAt: Date.now() + 60000 }, bath: {} },
    disabled: false,
    locked: false,
    paused: false,
    sleeping: false,
    managed: true,
    bath: false,
    hasVoice: true,
    muted: true,
    run: async () => ({}),
  };
  const render = (patch: Partial<DailyView>) =>
    renderToStaticMarkup(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(ActionDrawer, { state: { ...base, ...patch } }),
      ),
    );
  const button = (html: string, action: string) =>
    html.match(new RegExp('<button[^>]*data-action="' + action + '"[^>]*>'))?.[0] || '';
  const html = render({});
  assert.match(html, /精力不足/);
  assert.match(html, /秒后可用/);
  assert.match(html, /这个角色包未提供的互动/);
  for (const id of ['drink', 'play', 'voice']) assert.match(button(html, id), / disabled=/);
  for (const id of ['wine', 'groom', 'bath', 'rest']) assert.equal(button(html, id), '');
  const paused = render({ paused: true, actions: { pet: {}, play: {} } });
  assert.match(paused, /养成已暂停/);
  assert.doesNotMatch(button(paused, 'play'), / disabled=/);
  assert.match(button(render({ sleeping: true }), 'pet'), / disabled=/);
  assert.match(button(render({ locked: true }), 'pet'), / disabled=/);
  assert.match(button(render({ disabled: true }), 'hug'), /已停用/);
  for (const language of ['en', 'zh-HK', 'zh-TW']) {
    await i18n.changeLanguage(language);
    assert.doesNotMatch(render({}), /panel-daily-|companion-daily-/);
  }
});

test('feedback compares displayed values and omits unchanged or paused care', () => {
  const before = { hunger: 72.3, energy: 99, cleanliness: 85 };
  const state = { ...before, hunger: 72.1, energy: 100 };
  assert.deepEqual(careChanges(before, { state }), [{ key: 'energy', from: 99, to: 100 }]);
  assert.deepEqual(careChanges(before, { state, carePaused: true }), []);
  assert.deepEqual(careChanges(before, { state, applied: false }), []);
  assert.deepEqual(careChanges(before, { text: 'Example' }), []);
});
