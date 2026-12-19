import { expect, test } from 'bun:test';
import { createRequire } from 'node:module';
import { NativeSpeech } from './native-speech';

const require = createRequire(import.meta.url);
const playback = require('../dist/mygo-test/dist/runtime/playback.js');
const voice = require('../dist/mygo-test/dist/runtime/voice.js');
const dialogueResult = require('../dist/mygo-test/dist/runtime/dialogue-result.cjs');

function fixture(gate: () => Promise<unknown> = async () => true) {
  const events: { channel: string; value: any }[] = [];
  const painted: { channel: string; value: any }[] = [];
  const speech = new NativeSpeech(
    playback,
    voice,
    (channel, value) => events.push({ channel, value }),
    gate,
    (channel, value) => painted.push({ channel, value }),
  );
  const line = { id: 'line', text: '你好。', source: 'chat' };
  speech.update('state:update', { lastSpeech: line, settings: { voiceSound: false } });
  speech.update('pet:activity', { active: true });
  speech.setVisible(true);
  const lastText = () => painted.filter((e) => e.channel === 'native-speech:text').at(-1)?.value;
  return { speech, events, painted, line, lastText };
}

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

test('native speech pauses while hidden and keeps progress monotonic after resuming', () => {
  const { speech, events, line } = fixture();
  try {
    speech.update('pet:speech', line);
    speech.tick(100);
    speech.tick(200);
    const before = events.filter((e) => e.channel === 'speech:page').at(-1)!.value;
    expect(before.offset).toBeGreaterThan(0);
    speech.setVisible(false);
    const count = events.length;
    speech.tick(500);
    expect(events).toHaveLength(count);
    speech.setVisible(true);
    speech.tick(600);
    speech.tick(700);
    const packets = events.filter((e) => e.channel === 'speech:page').map((e) => e.value);
    expect(packets.some((packet) => packet.phase === 'pause')).toBe(true);
    for (let index = 1; index < packets.length; index++) {
      expect(packets[index].seq).toBeGreaterThan(packets[index - 1].seq);
      expect(packets[index].offset).toBeGreaterThanOrEqual(packets[index - 1].offset);
      expect(packets[index].elapsed).toBeGreaterThanOrEqual(packets[index - 1].elapsed);
    }
  } finally {
    speech.dispose();
  }
});

test('continue paints immediately while the pointer hovers over the native bubble', () => {
  const { speech, lastText, line } = fixture();
  try {
    speech.update('pet:speech', line);
    speech.action('hover', true);
    speech.action('next');
    expect(lastText().text).toBe(line.text);
  } finally {
    speech.dispose();
  }
});

test('closing during appearance preparation invalidates the pending gate', async () => {
  const gate = Promise.withResolvers<boolean>();
  const { speech, events, painted, line } = fixture(() => gate.promise);
  try {
    speech.update('pet:speech', { ...line, appearanceEvents: [{ id: 'change', offset: 0 }] });
    speech.tick(100);
    speech.action('close');
    const count = painted.length;
    gate.resolve(true);
    await gate.promise;
    await flush();
    expect(painted).toHaveLength(count);
    expect(events.filter((e) => e.channel === 'speech:close').at(-1)!.value).toBe(line.id);
    expect(events.filter((e) => e.channel === 'speech:page').at(-1)!.value.phase).toBe('close');
  } finally {
    speech.dispose();
  }
});

test('native playback emits one end receipt after the readable hold', () => {
  const { speech, events, line } = fixture();
  try {
    speech.update('pet:speech', line);
    for (let now = 100; now < 10000; now += 100) speech.tick(now);
    const ends = events.filter((e) => e.channel === 'speech:page' && e.value.phase === 'end');
    expect(ends).toHaveLength(1);
    expect(ends[0].value.offset).toBe(line.text.length);
    expect(events.filter((e) => e.channel === 'speech:close')).toHaveLength(0);
  } finally {
    speech.dispose();
  }
});

for (const completed of [false, true]) {
  test(`clearing a ${completed ? 'completed' : 'partially revealed'} chat prevents replay and resets hover`, () => {
    const { speech, events, lastText } = fixture();
    try {
      const old = { id: 'old-chat', text: 'Previous chat reply. '.repeat(10), source: 'chat' };
      speech.update('state:update', { lastSpeech: old, composerOpen: true });
      speech.update('pet:speech', old);
      speech.tick(10);
      speech.tick(100);
      if (completed) speech.action('next');
      speech.action('hover', true);
      speech.update('state:update', { lastSpeech: null, composerOpen: false });
      expect(lastText().id).toBe('');
      expect(lastText().text).toBe('');
      expect(events.filter((e) => e.channel === 'speech:hover').at(-1)?.value).toBe(false);

      const count = events.length;
      speech.update('pet:activity', { active: false });
      speech.update('pet:activity', { active: true });
      speech.tick(200);
      speech.tick(300);
      expect(events).toHaveLength(count);

      const edge = { id: 'edge-new', text: 'At the edge.', source: 'edge-local' };
      speech.update('state:update', { lastSpeech: edge, composerOpen: false });
      speech.update('pet:speech', edge);
      speech.action('next');
      for (let now = 400; now <= 12000; now += 100) speech.tick(now);
      expect(events.filter((e) => e.channel === 'speech:close').map((e) => e.value)).toEqual([edge.id]);
    } finally {
      speech.dispose();
    }
  });
}

test('easter egg plays every sentence automatically and ignores skip, close and hover until final end', () => {
  const { speech, events, lastText } = fixture();
  try {
    const egg = { id: 'egg-locked', text: '先站起来。再坐下。', source: 'pose-repeat-easter-egg' };
    speech.update('state:update', { lastSpeech: egg, composerOpen: false });
    speech.update('pet:speech', egg);
    speech.tick(10);
    speech.tick(110);
    const before = lastText().text;
    expect(lastText().locked).toBe(true);
    speech.action('next');
    speech.action('close');
    speech.action('hover', true);
    expect(lastText().text).toBe(before);
    expect(events.filter((e) => e.channel === 'speech:close')).toHaveLength(0);
    expect(events.filter((e) => e.channel === 'speech:hover' && e.value === true)).toHaveLength(0);

    for (let now = 210; now <= 12000; now += 100) speech.tick(now);
    expect(lastText().locked).toBe(false);
    expect(lastText().page).toBe(1);
    const ends = events.filter((e) => e.channel === 'speech:page' && e.value.phase === 'end');
    expect(ends).toHaveLength(1);
    expect(ends[0].value.offset).toBe(egg.text.length);

    speech.action('close');
    expect(events.filter((e) => e.channel === 'speech:close').map((e) => e.value)).toContain(egg.id);
  } finally {
    speech.dispose();
  }
});

test('automatic sentence transitions paint the next glyph without an empty card', () => {
  const { speech, events, lastText } = fixture();
  try {
    speech.update('pet:speech', { id: 'smooth', text: '谢了。小心脚下。', source: 'chat' });
    for (let now = 10; now <= 1300 && lastText().page === 0; now += 16) speech.tick(now);
    expect(lastText().page).toBe(1);
    expect(lastText().text).toBe('小');
    const packets = events.filter((e) => e.channel === 'speech:page' && e.value.id === 'smooth').map((e) => e.value);
    expect(packets.length).toBeLessThan(25);
    for (let i = 1; i < packets.length; i++) {
      expect(packets[i].offset).toBeGreaterThanOrEqual(packets[i - 1].offset);
      expect(packets[i].elapsed).toBeGreaterThanOrEqual(packets[i - 1].elapsed);
    }
    speech.action('hover', true);
    const paused = events.filter((e) => e.channel === 'speech:page').at(-1)!.value;
    expect(paused.phase).toBe('pause');
    speech.tick(1400);
    expect(events.filter((e) => e.channel === 'speech:page').at(-1)!.value).toBe(paused);
    speech.action('hover', false);
    expect(events.filter((e) => e.channel === 'speech:page').at(-1)!.value.phase).toBe('resume');
  } finally {
    speech.dispose();
  }
});

test('appearance gate holds text and face packets until commit and handles failures cleanly', async () => {
  const waits: Array<{ resolve: (ok: boolean) => void }> = [];
  const { speech, events, lastText } = fixture(
    () => new Promise<boolean>((resolve) => waits.push({ resolve })),
  );
  try {
    speech.update('pet:speech', {
      id: 'gate',
      text: '先开。再合。',
      source: 'chat',
      appearanceEvents: [
        { id: 'open', offset: 0 },
        { id: 'close', offset: 3 },
      ],
    });
    speech.tick(10);
    speech.tick(110);
    await flush();
    expect(waits).toHaveLength(1);
    expect(lastText().text).toBe('');
    expect(events.filter((e) => e.channel === 'speech:page' && e.value.phase === 'play')).toHaveLength(0);
    expect(events.filter((e) => e.channel === 'speech:page').at(-1)!.value.phase).toBe('pause');

    waits[0].resolve(true);
    await flush();
    expect(lastText().text).toBe('先开。');

    speech.action('next');
    await flush();
    expect(waits).toHaveLength(2);
    expect(lastText().text).toBe('先开。');

    waits[1].resolve(false);
    await flush();
    expect(lastText().failed).toBe(true);
    expect(events.filter((e) => e.channel === 'speech:page').at(-1)!.value.phase).toBe('close');

    // Clicking the failed bubble closes it cleanly.
    speech.action('next');
    expect(events.filter((e) => e.channel === 'speech:close').at(-1)!.value).toBe('gate');
  } finally {
    speech.dispose();
  }
});

test('semantic hold stops mouth and keeps next segment hidden until release', () => {
  const { speech, events, lastText } = fixture();
  try {
    const parts = [
      { text: '别夸我，', emotion: 'shy' },
      { text: '我听着。', emotion: 'neutral' },
    ];
    const mood = {
      table: () => [{ id: 'shy' }, { id: 'neutral' }],
      span: (start: number, end: number, emotion: string) => ({ start, end, emotion }),
    };
    const line = {
      id: 'semantic-hold',
      source: 'chat',
      ...dialogueResult.decode(JSON.stringify({ segments: parts }), { mood }),
    };
    speech.update('pet:speech', line);
    for (let t = 10; t <= 310; t += 10) speech.tick(t);
    expect(lastText().text).toBe(parts[0].text);
    const holdPacket = events.filter((e) => e.channel === 'speech:page' && e.value.id === line.id).at(-1)!.value;
    expect(holdPacket.offset).toBe(parts[0].text.length);
    expect(holdPacket.speaking).toBe(false);

    speech.update('pet:activity', { active: false });
    for (let t = 320; t <= 1310; t += 10) speech.tick(t);
    expect(lastText().text).toBe(parts[0].text);

    speech.update('pet:activity', { active: true });
    for (let t = 1320; t <= 1850; t += 10) speech.tick(t);
    expect(lastText().text).toBe(parts[0].text + parts[1].text[0]);

    speech.action('next');
    expect(events.filter((e) => e.channel === 'speech:page').at(-1)!.value.phase).toBe('complete');
    speech.action('next');
    expect(events.filter((e) => e.channel === 'speech:page').at(-1)!.value.phase).toBe('close');
  } finally {
    speech.dispose();
  }
});

test('desktop clicks complete only the current sentence then advance, replace and finally close', () => {
  const { speech, events, lastText } = fixture();
  try {
    speech.update('pet:speech', { id: 'click', text: '第一句。第二句。第三句。', source: 'chat' });
    speech.action('next');
    expect(lastText().text).toBe('第一句。');
    expect(lastText().page).toBe(0);
    speech.action('next');
    expect(lastText().page).toBe(1);
    expect(lastText().text).toBe('第');
    speech.action('next');
    expect(lastText().text).toBe('第二句。');

    speech.update('pet:speech', { id: 'replace', text: '新的。最后。', source: 'chat' });
    expect(lastText().page).toBe(0);
    expect(lastText().text).toBe('');
    speech.action('next');
    speech.action('next');
    speech.action('next');
    expect(lastText().text).toBe('最后。');
    speech.action('next');
    expect(events.filter((e) => e.channel === 'speech:close').map((e) => e.value)).toEqual(['replace']);
  } finally {
    speech.dispose();
  }
});

test('appearanceFailure recovery clears stale error bubble and desktop interaction emits shake', () => {
  const { speech, painted, lastText } = fixture();
  try {
    const failed = {
      id: 'fail-line',
      text: '换装失败。',
      source: 'chat',
      appearanceFailure: { sessionId: 's1', revision: 2 },
    };
    speech.update('state:update', { lastSpeech: failed, desktopAppearance: { id: 's1', revision: 2 } });
    speech.update('pet:speech', failed);
    speech.update('desktop:interaction', { id: 'fail-line', type: 'hug', start: 1000, duration: 2000 });
    expect(painted.some((e) => e.channel === 'native-speech:shake' && e.value?.id === 'fail-line')).toBe(true);

    speech.update('state:update', {
      lastSpeech: failed,
      desktopAppearance: { id: 's1', revision: 3 },
      appearanceDiagnostic: null,
    });
    expect(lastText().id).toBe('');
    expect(lastText().text).toBe('');
  } finally {
    speech.dispose();
  }
});
