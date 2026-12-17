import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const { bindWorldPower } = require('../../dist/runtime/platform/world-power.cjs');

function fixture() {
  const app = Object.assign(new EventEmitter(), { whenReady: () => Promise.resolve() });
  const monitor = new EventEmitter();
  const events: string[] = [];
  const ready = bindWorldPower(app, monitor, {
    pause: () => events.push('pause'),
    resume: () => events.push('resume'),
    close: () => events.push('close'),
  });
  return { app, monitor, events, ready };
}

test('the world resumes once after both sleep and screen lock end', async () => {
  const { app, monitor, events, ready } = fixture();
  await ready;
  monitor.emit('lock-screen');
  monitor.emit('suspend');
  monitor.emit('resume');
  await delay(110);
  assert.deepEqual(events, ['pause']);
  monitor.emit('unlock-screen');
  await delay(110);
  assert.deepEqual(events, ['pause', 'resume']);
  monitor.emit('suspend');
  monitor.emit('resume');
  app.emit('will-quit');
  await delay(110);
  assert.deepEqual(events, ['pause', 'resume', 'pause', 'close']);
  assert.deepEqual(monitor.eventNames(), []);
});

test('shutdown before ready prevents late world subscriptions', async () => {
  const { app, monitor, events, ready } = fixture();
  app.emit('will-quit');
  await ready;
  assert.deepEqual(monitor.eventNames(), []);
  assert.deepEqual(events, ['close']);
});
