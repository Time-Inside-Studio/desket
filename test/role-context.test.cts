const { test } = require('node:test');
const assert = require('node:assert/strict');
const { effective } = require('../dist/runtime/role-context.cjs');

test('role context uses session state and ignores expired activity', () => {
  const state = { sceneLocation: 'home', activity: { until: 100 }, mood: 'calm' };
  const session = { location: 'park', effective: () => ({ mood: 'happy' }) };
  assert.deepEqual(effective(state, session, 99), {
    stats: { mood: 'happy', sceneLocation: 'park', activity: state.activity },
    scene: 'park',
    activity: state.activity,
  });
  assert.deepEqual(effective(state, null, 100), {
    stats: { ...state, sceneLocation: 'home', activity: null },
    scene: 'home',
    activity: null,
  });
});
