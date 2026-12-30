import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { createAppUpdates, selectRelease } = require('../../dist/runtime/platform/app-update.cjs');
const suffix = 'windows-x64-setup.exe';
const bytes = 'abc123';
function release(version: string) {
  return {
    tag_name: 'v' + version, prerelease: version.includes('-'), draft: false,
    assets: [{ name: 'Desket-' + version + '-' + suffix, size: bytes.length, state: 'uploaded',
      digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex') }],
  };
}

test('selects the highest compatible release, ignoring build hashes, drafts and other targets', () => {
  const list = [release('0.1.10-dev'), release('0.1.9'), { ...release('0.2.0'), draft: true }];
  assert.equal(selectRelease(list, '0.1.8', suffix).version, '0.1.9');
  assert.equal(selectRelease(list, '0.1.8-dev-1122334', suffix).version, '0.1.10-dev');
  assert.equal(selectRelease(list, '0.1.10-dev-1122334', suffix), undefined);
  assert.equal(selectRelease(list, '0.1.8', 'macos-arm64.dmg'), undefined);
});

for (const valid of [true, false]) {
  test('download coalesces repeated clicks and verifies digest, valid=' + valid, async () => {
    const root = mkdtempSync(join(tmpdir(), 'desket-update-'));
    let requests = 0;
    let revealed = '';
    const service = createAppUpdates({
      current: '0.1.0', suffix, root, downloads: root, packaged: false,
      notify() {}, reveal(file: string) { revealed = file; },
      async request(url: string) {
        if (url.startsWith('https://api.github.com/')) return Response.json([release('0.2.0')]);
        requests++;
        return new Response(valid ? bytes : 'broken');
      },
    });
    async function wait() {
      for (let i = 0; i < 200; i++) {
        const { phase } = service.command('status');
        if (!['checking', 'downloading'].includes(phase)) return phase;
        await delay(5);
      }
      throw Error('update timeout');
    }
    try {
      service.command('check');
      assert.equal(await wait(), 'available');
      service.command('download');
      service.command('download');
      assert.equal(await wait(), valid ? 'ready' : 'failed');
      assert.equal(requests, 1);
      service.command('reveal');
      assert.equal(readdirSync(root).some(name => name.endsWith('.part')), false);
      if (valid) assert.equal(readFileSync(revealed, 'utf8'), bytes);
      else assert.deepEqual(readdirSync(root).sort(), ['app-update.json', 'github-access.json']);
    } finally {
      service.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
}
