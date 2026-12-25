const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  HEAD_START,
  BODY_START,
  END_MARKER,
  PacketStreamParser,
  decodePacket,
} = require('../dist/runtime/dialogue-packet.cjs');

test('PacketStreamParser emits head before body and streams clean text across arbitrary 1-char splits', () => {
  const sample = `${HEAD_START}\n{"mood":"amused","intent":"accept","happiness":2,"desktopAction":"none","appearance":null}\n${BODY_START}\n[m:amused]刚收工回来，你还真准时。[m:shy][a:0]行吧，晚饭我来做。${END_MARKER}`;
  let headSeen = null;
  let headSeenBeforeBody = false;
  let streamed = '';
  const parser = new PacketStreamParser({
    onHead(head) {
      headSeen = head;
      headSeenBeforeBody = streamed.length === 0;
    },
  });
  for (const ch of sample) {
    streamed += parser.push(ch);
  }
  const done = parser.finish();
  streamed += done.tail;
  assert.equal(done.mode, 'packet');
  assert.equal(headSeenBeforeBody, true);
  assert.equal(headSeen?.mood, 'amused');
  assert.equal(headSeen?.happiness, 2);
  assert.equal(streamed, '刚收工回来，你还真准时。行吧，晚饭我来做。');
  assert.equal(done.text, streamed);
  assert.deepEqual(done.moodMarkers, [
    { offset: 0, emotion: 'amused' },
    { offset: 12, emotion: 'shy' },
  ]);
  assert.deepEqual(done.actionMarkers, [{ offset: 12, index: 0 }]);
});

test('PacketStreamParser falls back to plain streaming when model omits packet framing', () => {
  let headCalled = false;
  const parser = new PacketStreamParser({ onHead: () => { headCalled = true; } });
  const chunks = ['直接说话，', '没有数据包头，', '也完全不会报错。'];
  const streamed = chunks.map((c) => parser.push(c)).join('');
  const done = parser.finish();
  assert.equal(headCalled, false);
  assert.equal(done.mode, 'plain');
  assert.equal(streamed + done.tail, '直接说话，没有数据包头，也完全不会报错。');
});

test('decodePacket produces presentation spans and appearance offsets', () => {
  const raw = `${HEAD_START}\n{"mood":"neutral"}\n${BODY_START}\n[m:amused]第一句。[m:concern][a:0]第二句。${END_MARKER}`;
  const decoded = decodePacket(raw, {
    mood: {
      table: () => [{ id: 'neutral' }, { id: 'amused' }, { id: 'concern' }],
      span: (start, end, emotion) => ({ start, end, emotion }),
    },
  });
  assert.equal(decoded.text, '第一句。第二句。');
  assert.deepEqual(decoded.presentation, [
    { start: 0, end: 4, emotion: 'amused' },
    { start: 4, end: 8, emotion: 'concern' },
  ]);
  assert.equal(decoded.appearanceOffset, 4);
  assert.deepEqual(decoded.appearanceOffsets, [4]);
});

test('dialogue-result strictly rejects unclosed or fenced DESKET packets', () => {
  const { decode } = require('../dist/runtime/dialogue-result.cjs');
  const mood = {
    table: () => [{ id: 'neutral' }, { id: 'amused' }],
    span: (start, end, emotion) => ({ start, end, emotion }),
  };
  assert.throws(
    () => decode(`${HEAD_START}\n{"mood":"neutral"}\n${BODY_START}\n没写完`, { mood }),
    /中断/,
  );
  assert.throws(
    () => decode(`\`\`\`\n${HEAD_START}\n{"mood":"neutral"}\n${BODY_START}\n包了围栏${END_MARKER}\n\`\`\``, { mood }),
    /代码块/,
  );
  assert.throws(
    () => decode(`${HEAD_START}\n{"mood":"neutral"}\n${BODY_START}\n多写了句号${END_MARKER}。`, { mood }),
    /多余内容/,
  );
});
