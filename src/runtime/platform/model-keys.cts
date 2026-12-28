const { randomUUID } = require('node:crypto');
const { serviceURL } = require('../model-url.cjs');

// Wire versions sort lexically. Empty means never configured, 0 is a pre-upgrade key.
// Edits and explicit clears use UTC milliseconds plus a random tie breaker, never a key hash.
function nextVersion(previous = '') {
  const time = Math.max(Date.now(), Number(previous.slice(0, 13)) + 1);
  return String(time) + '-' + randomUUID();
}
function valid(version) {
  return typeof version === 'string' && (version === '0' || /^[1-9]\d{12}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(version));
}
function exchange(repo, request) {
  if (!repo.safe?.isEncryptionAvailable()) throw Error('本机凭据保护服务不可用');
  const { data, revision } = repo.core();
  const rows = data.connections.filter(c => {
    if (!['chat','responses','messages','interactions'].includes(c.type) || repo.connectionView(c).sessionOnly) return false;
    try {
      serviceURL(c.baseUrl);
      return true;
    } catch {
      return false;
    }
  })
    .map(c => ({ connection: c, id: data.api?.providers?.find(row => row.connectionId === c.id)?.id || c.id,
      baseUrl: c.baseUrl, version: c.modelKeyVersion || (c.keyRef ? '0' : '') }));
  if (request.op === 'index') return { providers: rows.map(({ id, baseUrl, version }) => ({ id, baseUrl, version })) };
  const matches = rows.filter(row => row.id === request.id && row.baseUrl === request.baseUrl);
  if (matches.length !== 1 || !valid(request.version)) throw Error('模型服务已更改');
  const { connection, version } = matches[0];
  if (request.op === 'get' && version === request.version) {
    if (!connection.keyRef) return { clear: true };
    const apiKey = repo.secret(connection);
    if (!apiKey) throw Error('本机密钥不可用');
    return { apiKey };
  }
  if (request.op !== 'put' || request.expected !== version || request.version <= version) throw Error('密钥版本已变化');
  const clear = request.clear === true;
  if (clear ? request.apiKey !== undefined || request.version === '0' : typeof request.apiKey !== 'string' ||
    !request.apiKey.trim() || request.apiKey.length > 4000 || /[\r\n\0]/.test(request.apiKey)) throw Error('密钥格式无效');
  connection.keyRef = clear ? null : repo.storeSecret(request.apiKey);
  connection.modelKeyVersion = request.version;
  if (data.api?.models.chat.connectionId === connection.id) {
    Object.assign(data.api.models.chat, { vision: 'unknown', visionVerified: false, visionTarget: '' });
  }
  repo.writeCore(data, revision);
  return { state: 'applied' };
}

async function reconcile(local, remote) {
  const index = await local.post('modelkeys', { op: 'index' });
  if (!index.providers.length) return;
  const other = await remote.post('modelkeys', { op: 'index' });
  for (const { id, baseUrl, version } of index.providers) {
    const match = other.providers.find(row => row.id === id && row.baseUrl === baseUrl);
    if (!match || match.version === version) continue;
    const send = version > match.version;
    const latest = send ? version : match.version;
    const expected = send ? match.version : version;
    if (!valid(latest) || (expected && !valid(expected))) throw Error('密钥版本无效');
    const source = send ? local : remote, target = send ? remote : local;
    const payload = await source.post('modelkeys', { op: 'get', id, baseUrl, version: latest });
    const result = await target.post('modelkeys', { op: 'put', id, baseUrl, expected, version: latest,
      ...(payload.clear === true ? { clear: true } : { apiKey: payload.apiKey }) });
    if (result.state !== 'applied') throw Error('密钥未同步');
  }
}
module.exports = { nextVersion, exchange, reconcile };
