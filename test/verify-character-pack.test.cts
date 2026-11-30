const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createStaticPack } = require('../tools/create-character-pack.cts');
const { verify } = require('../tools/verify-character-pack.cts');

test('character pack verifier preserves module and command paths with spaces', (t: import('node:test').TestContext) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'character verifier '));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const image = path.join(base, 'input.png');
  const png = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
  png.writeUInt32BE(1, 16);
  png.writeUInt32BE(1, 20);
  fs.writeFileSync(image, png);
  const root = path.join(base, 'character with spaces');
  createStaticPack({ root, image, name: 'Test', characterId: 'test.verifier' });
  assert.equal(verify(root).characterId, 'test.verifier');

  const command = path.resolve(__dirname, '../tools/verify-character-pack.cts');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, [command, root], { cwd: base, env, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).characterId, 'test.verifier');
  const invalid = spawnSync(process.execPath, [command, path.join(base, 'missing')], {
    cwd: base,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(invalid.status, 1);
  assert.ok(invalid.stderr);
});
