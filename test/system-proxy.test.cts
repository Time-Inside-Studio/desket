const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createProxyResolver, macSettings, windowsSettings } = require('../dist/runtime/system-proxy.cjs');

test('macOS reads per-scheme servers, exceptions and local exclusions without proxying local services', async () => {
  const settings = macSettings(['<dictionary> {','  HTTPEnable : 1','  HTTPProxy : proxy.example.test','  HTTPPort : 3128',
    '  HTTPSEnable : 1','  HTTPSProxy : 127.0.0.1','  HTTPSPort : 8090','  ExcludeSimpleHostnames : 1',
    '  ExceptionsList : <array> {','    0 : *.example.test','    1 : 192.0.2.0/24','  }','}'].join('\n'));
  const resolve = createProxyResolver(async () => settings, {});
  for (const host of ['a.example.test','deep.a.example.test','localhost','[::1]','192.168.1.2','10.1.2.3','192.0.2.5','printer','[fd00::1]'])
    assert.equal(await resolve('https://' + host + '/v1'), false, host);
  assert.equal(await resolve('https://api.example.org/v1'), 'http://127.0.0.1:8090');
  assert.equal(await resolve('http://api.example.org'), 'http://proxy.example.test:3128');
  assert.equal(await resolve('https://example.test.invalid'), 'http://127.0.0.1:8090');
});

test('Windows supports manual shared and split HTTP proxy, override list and disabled settings', async () => {
  const rows = '    ProxyEnable    REG_DWORD    0x1\r\n    ProxyOverride    REG_SZ    <local>;*.example.test\r\n    ProxyServer    REG_SZ    ';
  const split = windowsSettings(rows + 'http=proxy.example.org:83;https=proxy.example.org:84');
  const resolve = createProxyResolver(async () => split, {});
  assert.equal(await resolve('http://example.org'), 'http://proxy.example.org:83');
  assert.equal(await resolve('https://example.org'), 'http://proxy.example.org:84');
  assert.equal(await resolve('https://intranet'), false);
  assert.equal(await resolve('https://abc.example.test'), false);
  assert.equal(windowsSettings(rows + '127.0.0.1:9999').https, 'http://127.0.0.1:9999');
  assert.equal(windowsSettings(rows.replace('0x1','0x0') + 'proxy.example.org:3128').http, undefined);
  assert.equal(windowsSettings(rows + 'https://user:password@example.org').https, undefined);
});

test('coalesces concurrent lookups, refreshes, and prioritizes explicit proxy environment', async () => {
  let count = 0, now = 0;
  const env: Record<string, string> = {};
  const resolve = createProxyResolver(async () => ({ https: 'http://proxy.example.test:' + (++count), bypass: [] }), env, () => now);
  const url = 'https://example.org';
  await Promise.all([resolve(url),resolve(url)]);
  assert.equal(count,1);
  now += 16000;
  assert.equal(await resolve(url),'http://proxy.example.test:2');
  env.HTTPS_PROXY = 'http://override.example.test';
  assert.equal(await resolve(url), undefined);
  assert.equal(await resolve('http://127.0.0.1:9000'), false);
  assert.equal(await createProxyResolver(async () => {throw Error('unavailable');}, {})(url), false);
});
