// Read the per-user manual HTTP(S) proxy outside the UI thread. Coalesce probes so
// a conversation with several requests starts at most one lookup per interval.
const { execFile } = require('node:child_process');
const { join } = require('node:path');
const { BlockList, isIP } = require('node:net');
const { localModelHost } = require('./model-url.cjs');
const REFRESH_MS = 15_000;
const LOOKUP_TIMEOUT_MS = 1500;
type ProxySettings = { http?: string; https?: string; bypass: string[] };
const empty = (): ProxySettings => ({ bypass: [] });

function server(value: string) {
  if (!value || /[\s@?#]/.test(value)) return;
  try {
    const proxy = new URL(value.includes('://') ? value : 'http://' + value);
    if (['http:', 'https:'].includes(proxy.protocol) && proxy.pathname === '/' && proxy.port !== '0') return proxy.origin;
  } catch { /* Ignore incomplete OS settings while the user is editing them. */ }
}

function macSettings(text: string): ProxySettings {
  const fields = new Map<string, string>();
  for (const [, key, value] of text.matchAll(/^\s*(\w+)\s+:\s+(.+)$/gm)) fields.set(key, value.trim());
  const read = (scheme: string) => {
    const host = fields.get(scheme + 'Proxy'), port = fields.get(scheme + 'Port');
    if (fields.get(scheme + 'Enable') !== '1' || !host || !port || !/^\d+$/.test(port)) return;
    return server((isIP(host) === 6 ? '[' + host + ']' : host) + ':' + port);
  };
  const exceptions = /ExceptionsList\s*:\s*<array>\s*\{([^}]*)\}/.exec(text)?.[1] || '';
  const bypass = [...exceptions.matchAll(/^\s*\d+\s+:\s+(.+)$/gm)].map(m => m[1].trim());
  if (fields.get('ExcludeSimpleHostnames') === '1') bypass.push('<local>');
  return { http: read('HTTP'), https: read('HTTPS'), bypass };
}

function windowsSettings(text: string): ProxySettings {
  if (!/^\s*ProxyEnable\s+REG_DWORD\s+0x0*1\s*$/im.test(text)) return empty();
  const source = /^\s*ProxyServer\s+REG_SZ[ \t]+(.+)$/im.exec(text)?.[1].trim() || '';
  const bypass = (/^\s*ProxyOverride\s+REG_SZ[ \t]+(.+)$/im.exec(text)?.[1] || '').split(';');
  const routes = new Map(source.split(';').map(pair => {
    const [scheme, address] = pair.trim().split('=');
    return [scheme.toLowerCase(), address?.trim()] as const;
  }));
  const read = (scheme: string) => server(source.includes('=') ? routes.get(scheme) || '' : source);
  return { http: read('http'), https: read('https'), bypass };
}

function bypasses(host: string, entries: string[]) {
  return entries.some(raw => {
    const rule = raw.trim().toLowerCase();
    if (!rule || rule.length > 512) return false;
    if (rule === '<local>') return !host.includes('.') && !isIP(host);
    if (rule.includes('/')) {
      const [address, bits] = rule.split('/');
      const family = isIP(address);
      if (!family || family !== isIP(host) || !/^\d+$/.test(bits) || Number(bits) > (family === 6 ? 128 : 32)) return false;
      const block = new BlockList(), type = family === 6 ? 'ipv6' : 'ipv4';
      block.addSubnet(address, Number(bits), type);
      return block.check(host, type);
    }
    if (rule.startsWith('.')) return host.endsWith(rule) || host === rule.slice(1);
    if (!rule.includes('*')) return host === rule;
    const parts = rule.split('*');
    const prefix = parts.shift()!, suffix = parts.pop()!;
    if (!host.startsWith(prefix) || !host.endsWith(suffix)) return false;
    let offset = prefix.length;
    for (const part of parts) {
      const index = host.indexOf(part, offset);
      if (index === -1) return false;
      offset = index + part.length;
    }
    return offset <= host.length - suffix.length;
  });
}

function readCommand(program: string, args: string[]): Promise<string> {
  return new Promise(resolve => execFile(program, args, { windowsHide: true, timeout: LOOKUP_TIMEOUT_MS, maxBuffer: 65536 },
    (error, output) => resolve(error ? '' : output)));
}
async function systemSettings(): Promise<ProxySettings> {
  if (process.platform === 'darwin') return macSettings(await readCommand('/usr/sbin/scutil', ['--proxy']));
  if (process.platform === 'win32' && process.env.SystemRoot) {
    const reg = join(process.env.SystemRoot, 'System32', 'reg.exe');
    const path = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    const rows = await Promise.all(['ProxyEnable', 'ProxyServer', 'ProxyOverride'].map(key => readCommand(reg, ['query', path, '/v', key])));
    return windowsSettings(rows.join('\n'));
  }
  return empty();
}

function createProxyResolver(read = systemSettings, env = process.env, now = Date.now) {
  let nextRead = 0, settings: Promise<ProxySettings> | undefined;
  return async (input: string | URL) => {
    const url = new URL(input), host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (localModelHost(host) || host.endsWith('.localhost') || host.endsWith('.local')) return false;
    const scheme = url.protocol === 'https:' ? 'https' : 'http';
    // Leave explicit proxy variables and NO_PROXY handling to Bun.
    if (env[scheme + '_proxy'] || env[scheme.toUpperCase() + '_PROXY'] || env.ALL_PROXY || env.all_proxy) return undefined;
    if (!settings || now() >= nextRead) {
      nextRead = now() + REFRESH_MS;
      settings = read().catch(empty);
    }
    const config = await settings;
    return config[scheme] && !bypasses(host, config.bypass) ? config[scheme] : false;
  };
}
const resolveProxy = createProxyResolver();
async function networkFetch(input: string | URL, init: RequestInit = {}, route?: (kind: string) => void) {
  init.signal?.throwIfAborted();
  const proxy = await resolveProxy(input);
  init.signal?.throwIfAborted();
  route?.(proxy === false ? 'direct' : proxy ? 'system' : 'environment');
  return fetch(input, { ...init, ...(proxy === undefined ? {} : { proxy }) });
}
module.exports = { networkFetch, createProxyResolver, macSettings, windowsSettings };
