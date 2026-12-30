const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const roots = new Map([["ed25519.e271aec783b261eda5caa9e42a4c190ba97f8a5a607fb4205d6456c28496447f","-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEASGFdvZKvnG1dn/blLux6WRnqJpinOM1f98RWpHaULP8=\n-----END PUBLIC KEY-----\n"],["ed25519.34c182dc399d31830042d9c40f64d7aa2aa5434b6482e63faa7ffe07a8267d90","-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAWu19MNIN5aAQj+T8S0wmjd4MEyJSwa07VAvy0nEIlLU=\n-----END PUBLIC KEY-----\n"],["ed25519.a8604911342ff073e41ebc341d47a0adb9578505cc524d11a98f05de22d5795d","-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAjqQ+go11iTsvmRJAK4hvR1jvrisBqd9Wj0LcuK6Buco=\n-----END PUBLIC KEY-----\n"]]);
const pin = "da38909c832fb006c2430f73a2baeed3d964d2e24caff3fd3eeaf3d7d6b496fb";
const registryUrl = process.env.DESKET_TRUST_REGISTRY_URL || 'https://github.com/Time-Inside-Studio/desket-trust/releases/latest/download/registry.json';
let catalog = null;
const read = () => catalog;
function loadCache(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (value && typeof value.keyId === 'string' && typeof value.payload === 'string' && typeof value.signature === 'string') catalog = value;
  } catch { }
}
function verifyCatalog(value) {
  const root = roots.get(value.keyId);
  if (!root) throw Error('发布者目录签名来源未知');
  const payload = Buffer.from(value.payload, 'base64');
  const signature = Buffer.from(value.signature, 'base64');
  if (payload.length > 1024 * 1024 || signature.length !== 64 || !crypto.verify(null, payload, root, signature)) throw Error('发布者目录签名无效');
  const data = JSON.parse(payload.toString('utf8'));
  if (data.format !== 'desket-publisher-directory' || data.version !== 1 || !Number.isSafeInteger(data.revision) || !Array.isArray(data.keys) || !Array.isArray(data.revoked) || data.expiresAt <= Date.now()) throw Error('发布者目录已过期或格式无效');
  return value;
}
async function refresh(rootDir) {
  const cacheFile = path.join(rootDir, 'publisher-registry.json');
  loadCache(cacheFile);
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(registryUrl, { headers: catalog?.etag ? { 'If-None-Match': catalog.etag } : {}, signal: controller.signal });
    clearTimeout(timeout);
    if (response.status === 304) return { changed: false, source: 'cache' };
    if (!response.ok) throw Error('发布者目录请求失败 ' + response.status);
    const value = verifyCatalog(JSON.parse(await response.text()));
    const next = { ...value, etag: response.headers.get('etag') || undefined, fetchedAt: Date.now() };
    if (JSON.stringify(next) !== JSON.stringify(catalog)) {
      fs.mkdirSync(rootDir, { recursive: true });
      const temp = cacheFile + '.tmp-' + process.pid;
      fs.writeFileSync(temp, JSON.stringify(next) + '\n', 'utf8');
      fs.renameSync(temp, cacheFile);
      catalog = next;
      return { changed: true, source: 'network' };
    }
    return { changed: false, source: 'network' };
  } catch (error) {
    if (catalog) return { changed: false, source: 'cache', error };
    return { changed: false, source: 'empty', error };
  }
}
const minimumRevision = 0;
module.exports = { roots, pin, read, refresh, minimumRevision };
