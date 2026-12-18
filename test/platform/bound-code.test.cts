const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boundCodeBytes, boundCodeMarks, boundCodeRings } = require('../../src/renderer/main/platform/bound-code.ts');

test('Desket Bound Code v2 packs LAN and Tailscale IPv4 endpoints in ten rings with repair bytes', () => {
  const fingerprint = Buffer.from(Array.from({ length: 32 }, (_, index) => index)).toString('base64url');
  const token = Buffer.from(Array.from({ length: 32 }, (_, index) => 255 - index)).toString('base64url');
  const invite = `192.168.1.5:39761,100.80.1.4:39761,[fd7a:115c:a1e0::1]:39761#${fingerprint}.${token}`;
  const bytes = boundCodeBytes(invite);
  assert.equal(bytes.length, 105);
  assert.equal(bytes[0], 0xd2);
  assert.deepEqual(Array.from(bytes.subarray(1, 5)), [192, 168, 1, 5]);
  assert.deepEqual(Array.from(bytes.subarray(5, 9)), [100, 80, 1, 4]);
  assert.equal((bytes[9] << 8) | bytes[10], 39761);
  const single = boundCodeBytes(`100.80.1.4:39761#${fingerprint}.${token}`);
  assert.deepEqual(Array.from(single.subarray(1, 9)), [100, 80, 1, 4, 0, 0, 0, 0]);
  const marks = boundCodeMarks(invite);
  let offset = 0;
  for (const { radius, slots } of boundCodeRings) {
    const ring = marks.filter(mark => mark.radius === radius);
    for (let slot = 0; slot < slots; slot++, offset++) {
      const angle = slot * 2 * Math.PI / slots;
      assert.equal(ring.some(mark => mark.start <= angle && angle <= mark.end), !!(bytes[offset >> 3] & (128 >> (offset % 8))));
    }
  }
  assert.equal(offset, 840);
  assert.throws(() => boundCodeBytes('invalid'));
  assert.throws(() => boundCodeBytes(`[fd7a:115c:a1e0::1]:39761#${fingerprint}.${token}`));
});
