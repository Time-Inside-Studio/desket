import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPlatformCommand, PLATFORM_CHANNELS } from '../src/shared/contracts/platform-command';

test('platform command envelopes have bounded names and object inputs', () => {
  assert.equal(new Set(Object.values(PLATFORM_CHANNELS)).size, 7);
  for (const [command, input] of [
    ['view', undefined],
    ['character-editor:new', {}],
    ['settings', {}],
  ] as const) {
    assert.equal(isPlatformCommand(command, input), true);
  }
  for (const [command, input] of [
    [null, {}],
    ['', {}],
    ['VIEW', {}],
    ['view\n', {}],
    ['a'.repeat(129), {}],
    ['view', null],
    ['view', []],
    ['view', 1],
    ['view', 'value'],
  ] as const) {
    assert.equal(isPlatformCommand(command, input), false);
  }
});
