import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { attachContext } from './rpc';

test('host requests carry only trusted identifiers and leave frame traffic unchanged', () => {
  const traceId = randomUUID(),
    instanceId = randomUUID();
  const request = { id: 1, method: 'ready-native', args: [], _diagnostics: { traceId: 'spoofed' } };
  expect(attachContext('window.command', request, { traceId, instanceId, secret: 'private' })).toEqual({
    id: 1,
    method: 'ready-native',
    args: [],
    _diagnostics: { traceId, instanceId },
  });
  expect(attachContext('window.command', request, undefined)).toEqual({ id: 1, method: 'ready-native', args: [] });
  const frame = { id: 1, args: ['frame'] };
  expect(attachContext('window.send', frame, { traceId })).toBe(frame);
  const movement = { id: 1, method: 'setBounds', args: [] };
  expect(attachContext('window.command', movement, { traceId })).toBe(movement);
});
