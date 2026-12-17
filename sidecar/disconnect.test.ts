import { expect, test } from 'bun:test';
import { beginHostDisconnect } from './disconnect';

test('host disconnect marks the application before requesting shutdown', async () => {
  const calls: string[] = [];
  const cancel = beginHostDisconnect({
    emit: (event) => calls.push(event),
    quit: () => calls.push('quit'),
  }, () => calls.push('timeout'), 10);
  expect(calls).toEqual(['desket:host-disconnected', 'quit']);
  cancel();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(calls).toEqual(['desket:host-disconnected', 'quit']);
});

test('host disconnect has a bounded failure deadline', async () => {
  let timedOut = false;
  beginHostDisconnect({ emit: () => {}, quit: () => {} }, () => { timedOut = true; }, 5);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(timedOut).toBe(true);
});
