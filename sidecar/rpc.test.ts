import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { attachContext, createRPC } from './rpc';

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

test('host disconnect rejects pending and future calls while dropping late notifications', async () => {
  const input = new PassThrough();
  const sent: string[] = [];
  let disconnected = 0;
  let contextCalls = 0;
  const rpc = createRPC(() => undefined, () => { disconnected++; }, undefined, () => { contextCalls++; return undefined; }, {
    input,
    write: (text) => sent.push(text),
  });
  const pending = rpc.call('window.command', { id: 1 });
  const rejection = pending.then(() => null, (error: Error) => error);
  input.write('{}\n');
  input.end();
  expect((await rejection)?.message).toBe('Desket host disconnected');
  expect(disconnected).toBe(1);
  expect(sent).toHaveLength(1);
  const before = contextCalls;
  rpc.send('window.command', { id: 1, method: 'loadURL' });
  await expect(rpc.call('window.command', { id: 1 })).rejects.toThrow('Desket host disconnected');
  expect(sent).toHaveLength(1);
  expect(contextCalls).toBe(before);
});

test('malformed RPC envelopes are rejected without dispatching or settling a pending request', async () => {
  const input = new PassThrough();
  const sent: string[] = [], received: string[] = [], failures: string[] = [];
  const rpc = createRPC((method) => { received.push(method); return 'ok'; }, () => {},
    (kind) => failures.push(kind), undefined, { input, write: (text) => sent.push(text) });
  const pending = rpc.call('window.command', { id: 1 });
  for (const message of [null, [], {}, { method: '' }, { method: 'window.event', id: -1 },
    { method: 'window.event', id: 44, result: 'spoofed' }, { id: 1, result: 10, error: 'spoofed' }]) {
    input.write(JSON.stringify(message) + '\n');
  }
  input.write(JSON.stringify({ id: 1, result: 42 }) + '\n');
  input.write(JSON.stringify({ id: 45, method: 'window.event', params: {} }) + '\n');
  expect(await pending).toBe(42);
  await new Promise(resolve => setImmediate(resolve));
  expect(received).toEqual(['window.event']);
  expect(failures).toEqual(Array(7).fill('invalid-message'));
  expect(sent.map(packet => JSON.parse(packet))).toContainEqual({ id: 44, error: 'rpc-invalid-message' });
  expect(sent.map(packet => JSON.parse(packet))).toContainEqual({ id: 45, result: 'ok' });
  input.end();
});
