import { expect, test } from 'bun:test';
import { createRequire } from 'node:module';
import { NativeSpeech } from './native-speech';

const require = createRequire(import.meta.url);
const playback = require('../dist/mygo-test/dist/runtime/playback.js');
const voice = require('../dist/mygo-test/dist/runtime/voice.js');

function fixture(gate: () => Promise<unknown> = async () => true) {
  const events: { channel: string; value: any }[] = [];
  const painted: { channel: string; value: any }[] = [];
  const speech = new NativeSpeech(playback, voice, (channel, value) => events.push({ channel, value }),
    gate, (channel, value) => painted.push({ channel, value }));
  const line = { id: 'line', text: '你好。', source: 'chat' };
  speech.update('state:update', { lastSpeech: line, settings: { voiceSound: false } });
  speech.update('pet:activity', { active: true });
  speech.setVisible(true);
  return { speech, events, painted, line };
}

test('native speech pauses while hidden and keeps progress monotonic after resuming', () => {
  const { speech, events, line } = fixture();
  try {
    speech.update('pet:speech', line);
    speech.tick(100); speech.tick(200);
    const before = events.filter(e => e.channel === 'speech:page').at(-1)!.value;
    expect(before.offset).toBeGreaterThan(0);
    speech.setVisible(false);
    const count = events.length; speech.tick(500); expect(events).toHaveLength(count);
    speech.setVisible(true); speech.tick(600); speech.tick(700);
    const packets = events.filter(e => e.channel === 'speech:page').map(e => e.value);
    expect(packets.some(packet => packet.phase === 'pause')).toBe(true);
    for (let index = 1; index < packets.length; index++) {
      expect(packets[index].seq).toBeGreaterThan(packets[index - 1].seq);
      expect(packets[index].offset).toBeGreaterThanOrEqual(packets[index - 1].offset);
      expect(packets[index].elapsed).toBeGreaterThanOrEqual(packets[index - 1].elapsed);
    }
  } finally { speech.dispose(); }
});

test('continue paints immediately while the pointer hovers over the native bubble', () => {
  const { speech, painted, line } = fixture();
  try {
    speech.update('pet:speech', line); speech.action('hover', true); speech.action('next');
    expect(painted.filter(e => e.channel === 'native-speech:text').at(-1)!.value.text).toBe(line.text);
  } finally { speech.dispose(); }
});

test('closing during appearance preparation invalidates the pending gate', async () => {
  const gate = Promise.withResolvers<boolean>();
  const { speech, events, painted, line } = fixture(() => gate.promise);
  try {
    speech.update('pet:speech', { ...line, appearanceEvents: [{ id: 'change', offset: 0 }] });
    speech.tick(100);
    speech.action('close');
    const count = painted.length;
    gate.resolve(true); await gate.promise; await Promise.resolve();
    expect(painted).toHaveLength(count);
    expect(events.filter(e => e.channel === 'speech:close').at(-1)!.value).toBe(line.id);
    expect(events.filter(e => e.channel === 'speech:page').at(-1)!.value.phase).toBe('close');
  } finally { speech.dispose(); }
});

test('native playback emits one end receipt after the readable hold', () => {
  const { speech, events, line } = fixture();
  try {
    speech.update('pet:speech', line);
    for (let now = 100; now < 10000; now += 100) speech.tick(now);
    const ends = events.filter(e => e.channel === 'speech:page' && e.value.phase === 'end');
    expect(ends).toHaveLength(1);
    expect(ends[0].value.offset).toBe(line.text.length);
    expect(events.filter(e => e.channel === 'speech:close')).toHaveLength(0);
  } finally { speech.dispose(); }
});
