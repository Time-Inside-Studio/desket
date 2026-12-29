const path = require('node:path');
const crypto = require('node:crypto');
const Files = require('./package-files.cjs');
const Contract = require('./package-contract.cjs');
const distribution = require('./github-distribution.cjs');

const maxRedirects = 5;
const maxFileBytes = 1024 * 1024 * 1024;
const githubHosts = new Set(['github.com', 'raw.githubusercontent.com', 'release-assets.githubusercontent.com',
  'objects.githubusercontent.com', 'github-releases.githubusercontent.com']);

async function request(source: string, signal: AbortSignal, transport: typeof fetch) {
  let url = new URL(source);
  const origin = url.origin;
  for (let count = 0; count <= maxRedirects; count++) {
    signal.throwIfAborted();
    const response = await transport(url.href, { signal, redirect: 'manual', credentials: 'omit', cache: 'no-store' });
    if (response.status === 200 && response.body) return response.body;
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) break;
    url = new URL(location, url);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        (url.origin !== origin && !githubHosts.has(url.hostname))) break;
  }
  throw Error('github-response');
}

type Options = import('../../shared/core/github-distribution').DownloadOptions & {
  signal?: AbortSignal;
  transport?: typeof fetch;
};

async function download<T>(url: string, consume: (body: ReadableStream<Uint8Array>, signal: AbortSignal) => Promise<T>,
  options: Options = {}): Promise<T> {
  return distribution.download(url, async (source: string, timeoutMs: number) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const body = await request(source, signal, options.transport ?? fetch);
    try {
      signal.throwIfAborted();
      const result = await consume(body, signal);
      signal.throwIfAborted();
      return result;
    } finally {
      if (!body.locked) await body.cancel().catch(() => {});
    }
  }, options, () => Math.floor(performance.now()));
}

async function fetchFile(options: Record<string, string>, transport: typeof fetch = fetch) {
  const { url, sha256, proxies = 'auto' } = options;
  const proxyFirst = options['proxy-first'] ?? 'false';
  Contract.need(/^[a-f0-9]{64}$/i.test(sha256) && ['true', 'false'].includes(proxyFirst), 'pkg-cli-arguments');
  const routing: Options = { transport, proxyFirst: proxyFirst === 'true', attemptMs: 60_000, totalMs: 300_000 };
  if (proxies !== 'auto') routing.prefixes = proxies === 'direct' ? [] : proxies.split(',');
  try {
    distribution.sources(url, routing);
  } catch {
    throw Contract.fault('pkg-cli-arguments');
  }
  const target = path.resolve(options.output);
  Files.directory(path.dirname(target));
  Files.safe(target, { missing: true });
  Contract.need(!Files.fs.existsSync(target), 'pkg-output-exists');
  const temporary = target + '.partial-' + crypto.randomUUID();
  const fd = Files.fs.openSync(temporary, 'wx', 0o600);
  try {
    const bytes = await download(url, async (body, signal) => {
      Files.fs.ftruncateSync(fd, 0);
      const hash = crypto.createHash('sha256');
      let size = 0;
      for await (const chunk of body) {
        signal.throwIfAborted();
        if (size + chunk.length > maxFileBytes) throw Error('github-size');
        let offset = 0;
        while (offset < chunk.length) {
          const written = Files.fs.writeSync(fd, chunk, offset, chunk.length - offset, size);
          if (!written) throw Error('github-write');
          offset += written;
          size += written;
        }
        hash.update(chunk);
      }
      if (hash.digest('hex') !== sha256.toLowerCase()) throw Error('github-digest');
      return size;
    }, routing);
    Files.fs.fsyncSync(fd);
    Files.fs.linkSync(temporary, target);
    return { bytes, sha256: sha256.toLowerCase() };
  } finally {
    try {
      Files.fs.closeSync(fd);
    } finally {
      Files.fs.unlinkSync(temporary);
    }
  }
}

module.exports = { download, fetchFile };
