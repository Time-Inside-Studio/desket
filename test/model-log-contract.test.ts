import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isModelLogRequest, type ModelLogRequest } from '../src/shared/contracts/model-log';

test('model log requests validate each command before accessing logs', () => {
  const requests: ModelLogRequest[] = [
    ['view'],
    ['clear'],
    ['level', 'basic'],
    ['price', { model: 'example', input: 1, output: 2, currency: 'USD' }],
    ['copy', ['entry-1']],
  ];
  for (const [command, input] of requests) assert.equal(isModelLogRequest(command, input), true, command);
  for (const [command, input] of [
    ['view', {}],
    ['level', 'other'],
    ['copy', [1]],
    ['copy', Array(121).fill('entry')],
    ['copy', ['a\0b']],
    ['price', null],
    ['price', { model: '', input: 1, output: 2, currency: 'USD' }],
    ['price', { model: 'example', input: Infinity, output: 2, currency: 'USD' }],
    ['unknown', undefined],
  ] as const) {
    assert.equal(isModelLogRequest(command, input), false, String(command));
  }
  assert.equal(isModelLogRequest('view', null), true);
});
