import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSessionCreateInput, isSessionId, isSessionUpdateInput } from '../src/shared/contracts/chat-session';

test('session contracts accept bounded fields and reject malformed identifiers and patches', () => {
  assert.equal(isSessionId('default'), true);
  assert.equal(isSessionId('../default'), false);
  assert.equal(isSessionId('x'.repeat(65)), false);
  assert.equal(isSessionCreateInput({ title: 'New', timelineOrder: null, memoryPolicy: 'isolated' }), true);
  for (const value of [
    null,
    [],
    { title: 1 },
    { title: 'x'.repeat(4001) },
    { timelineOrder: Infinity },
    { memoryPolicy: 'other' },
    { pinned: true },
    { extra: true },
  ])
    assert.equal(isSessionCreateInput(value), false);
  assert.equal(isSessionUpdateInput({ id: 'default', patch: { pinned: true, summary: 'Note' } }), true);
  assert.equal(isSessionUpdateInput({ id: 'default', archived: false }), true);
  for (const value of [
    { id: '../default' },
    { id: 'default', patch: null },
    { id: 'default', patch: { pinned: 'yes' } },
    { id: 'default', patch: { id: 'other' } },
  ]) {
    assert.equal(isSessionUpdateInput(value), false);
  }
});
