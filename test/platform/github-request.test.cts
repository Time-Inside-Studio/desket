import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { createGithubGateway } = require('../../dist/runtime/platform/github-request.cjs');

test('automatic mode tries the source first, then proxies, and remembers the successful proxy route', async () => {
  const root = mkdtempSync(join(tmpdir(), 'desket-github-'));
  const url = 'https://api.github.com/repos/example/project/releases';
  const calls: string[] = [];
  try {
    const gateway = createGithubGateway(root, async (source: string) => {
      calls.push(source);
      if (source === url) return new Response('source failed', { status: 503 });
      return Response.json({ ok: true });
    });
    assert.equal((await gateway.request(url)).status, 200);
    assert.deepEqual(calls, [url, 'https://ghproxy.net/' + url]);
    const next = createGithubGateway(root, async (source: string) => {
      calls.push(source);
      return Response.json({ ok: true });
    });
    await next.request(url);
    assert.equal(calls.at(-1), 'https://ghproxy.net/' + url);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('official mode uses only the source', async () => {
  const root = mkdtempSync(join(tmpdir(), 'desket-github-'));
  const url = 'https://api.github.com/repos/example/project/releases';
  try {
    const gateway = createGithubGateway(root, async () => new Response('failed', { status: 500 }));
    gateway.configure('official', []);
    await assert.rejects(gateway.request(url));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
