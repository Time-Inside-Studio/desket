const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { download, fetchFile } = require('../../dist/runtime/platform/github-download.cjs');
const { run } = require('../../tools/manage-packages.cts');
const url = 'https://github.com/example/project/releases/latest/download/registry.json';

test('download skips an error page and unsafe redirect, then commits only verified bytes', async t => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desket-fetch-'));
  t.after(() => require('../../dist/runtime/platform/package-files.cjs').removeOwned(path.dirname(root), root));
  const output = path.join(root, 'result.json');
  const data = 'verified';
  const sha256 = createHash('sha256').update(data).digest('hex');
  const calls = [];
  const transport = async (source, options) => {
    calls.push(source);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    if (source === url) return new Response('long unexpected response');
    if (source.startsWith('https://one.example/')) return Response.redirect('http://bad.example/');
    if (source.startsWith('https://two.example/')) return Response.redirect('https://release-assets.githubusercontent.com/asset');
    return new Response(data);
  };
  const file = { url, output, sha256, proxies: 'https://one.example/,https://two.example/' };
  await assert.rejects(fetchFile({ ...file, proxies: 'direct' }, transport), /github-download-failed/);
  assert.deepEqual(fs.readdirSync(root), []);
  calls.length = 0;
  await fetchFile(file, transport);
  assert.deepEqual(calls, [url, 'https://one.example/' + url, 'https://two.example/' + url,
    'https://release-assets.githubusercontent.com/asset']);
  assert.equal(fs.readFileSync(output, 'utf8'), data);
  await assert.rejects(fetchFile(file, transport), /pkg-output-exists/);
  await assert.rejects(run(['fetch', '--url=' + url, '--output=' + output, '--sha256=' + sha256]), /pkg-output-exists/);
  await assert.rejects(run(['fetch', '--url=' + url, '--output=' + output, '--sha256=invalid']), /pkg-cli-arguments/);
});

test('download switches to the next host on timeout and allows custom content verification', async () => {
  const transport = async (source, { signal }) => {
    if (source !== url) return new Response('ok');
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  };
  const data = await download(url, body => new Response(body).text(), { transport, attemptMs: 50, totalMs: 1000 });
  assert.equal(data, 'ok');
});

test('cancellation after receiving headers skips verification and further sources', async () => {
  const controller = new AbortController();
  let requests = 0;
  let consumed = false;
  const transport = async () => {
    requests++;
    controller.abort();
    return new Response('cancelled');
  };
  await assert.rejects(download(url, async () => { consumed = true; }, {
    transport, signal: controller.signal,
  }), /github-cancelled/);
  assert.equal(requests, 1);
  assert.equal(consumed, false);
});
