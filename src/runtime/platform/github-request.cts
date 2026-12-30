const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');

const CACHE_TTL_MS = 7 * 86_400_000;
const DEFAULT_PROXIES = [
  'https://ghproxy.net/',
  'https://gh-proxy.com/',
  'https://gh-proxy.org/',
  'https://ghfile.geekertao.top/',
];
const modes = new Set(['auto', 'official', 'proxy']);
type Mode = 'auto' | 'official' | 'proxy';
type Config = { mode: Mode; proxies: string[]; routes: Record<string, { source: string; cachedAt: number }> };

function validProxy(value: unknown): value is string {
  return typeof value === 'string' && new RegExp('^https://(?:[a-z0-9-]+\\.)+[a-z]{2,}(?:/[a-z0-9_-]+)*\\/?$', 'i').test(value);
}
function normalizeProxies(value: unknown) {
  return Array.isArray(value) ? [...new Set(value.filter(validProxy).map((item) => item.replace(/\/$/, '') + '/'))] : [...DEFAULT_PROXIES];
}
function read(file: string): Config {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { mode: modes.has(saved.mode) ? saved.mode : 'auto', proxies: normalizeProxies(saved.proxies),
      routes: saved.routes && typeof saved.routes === 'object' ? saved.routes : {} };
  } catch { return { mode: 'auto', proxies: [...DEFAULT_PROXIES], routes: {} }; }
}
function save(file: string, config: Config) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(config), 'utf8');
  fs.renameSync(temporary, file);
}
function candidates(url: string, config: Config) {
  const direct = url;
  const proxy = config.proxies.map((prefix) => prefix + url);
  const cached = config.routes[url];
  const ordered = config.mode === 'official' ? [direct] : config.mode === 'proxy' ? proxy : [direct, ...proxy];
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS && ordered.includes(cached.source)) {
    return [cached.source, ...ordered.filter((source) => source !== cached.source)];
  }
  return ordered;
}
function remember(file: string, config: Config, url: string, source: string) {
  config.routes[url] = { source, cachedAt: Date.now() };
  for (const [key, value] of Object.entries(config.routes)) if (Date.now() - value.cachedAt >= CACHE_TTL_MS) delete config.routes[key];
  save(file, config);
}

function createGithubGateway(root: string, transport: typeof fetch = fetch) {
  const file = path.join(root, 'github-access.json');
  const config = read(file);
  const status = () => ({ mode: config.mode, proxies: [...config.proxies], cacheDays: 7 });
  const configure = (mode: unknown, proxies: unknown) => {
    if (typeof mode !== 'string' || !modes.has(mode)) throw Error('github-settings-invalid');
    const next = normalizeProxies(proxies);
    if (mode === 'proxy' && next.length === 0) throw Error('github-settings-invalid');
    config.mode = mode as Mode;
    config.proxies = next;
    save(file, config);
    return status();
  };
  async function request(url: string, init: RequestInit = {}) {
    let last: unknown;
    for (const source of candidates(url, config)) {
      try {
        const response = await transport(source, { ...init, redirect: 'follow' });
        if (response.ok) { remember(file, config, url, source); return response; }
        last = Error('github-response-' + response.status);
      } catch (error) { last = error; }
    }
    throw last instanceof Error ? last : Error('github-request-failed');
  }
  async function stream(url: string, init: RequestInit = {}) {
    const response = await request(url, init);
    if (!response.body) throw Error('github-empty-response');
    return response;
  }
  return { request, stream, status, configure };
}

module.exports = { createGithubGateway };
