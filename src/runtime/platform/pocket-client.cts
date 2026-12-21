const { X509Certificate, createHash } = require('node:crypto');
const tls = require('node:tls');
const { routable } = require('./pocket-discovery.cjs');
const { isDeepStrictEqual } = require('node:util');

const digest = data => createHash('sha256').update(data).digest('base64url');
const binding = (scope, id = '') => JSON.stringify([scope.kind, scope.characterId, scope.version, id]);

function certificate(host, port, fingerprint): Promise<string> {
  return new Promise((resolve, reject) => {
    // This first handshake carries no application data. Only the invited certificate becomes a trust anchor.
    const socket = tls.connect({ host, port, rejectUnauthorized: false }, () => {
      try {
        const raw = socket.getPeerCertificate().raw;
        if (!raw || digest(raw) !== fingerprint) throw Error('邀请与设备证书不匹配');
        resolve(new X509Certificate(raw).toString());
      } catch (error) { reject(error); } finally { socket.destroy(); }
    });
    socket.setTimeout(3000, () => socket.destroy(Error('连接超时')));
    socket.once('error', reject);
    socket.once('close', () => reject(Error('配对连接已关闭')));
  });
}

function client(remote, signal?: AbortSignal) {
  async function request(route, options) {
    signal?.throwIfAborted();
    const response = await fetch('https://' + remote.endpoint + '/desket/v1/' + route, {
      ...options, headers: { ...options.headers, authorization: 'Bearer ' + remote.token },
      signal: AbortSignal.any([AbortSignal.timeout(route.startsWith('resources') ? 600000 : route === 'changes' ? 105000 : 10000), ...(signal ? [signal] : [])]),
      redirect: 'error', keepalive: false,
      tls: { ca: remote.cert, checkServerIdentity(_host, peer) {
        if (!peer.raw || digest(peer.raw) !== remote.fingerprint) return Error('设备证书已变化');
      } },
    });
    if (!response.ok && response.status !== 400) {
      await response.body?.cancel();
      throw Error('设备请求失败 HTTP ' + response.status);
    }
    return response;
  }
  async function post(route, input = {}) {
    const body = JSON.stringify(input);
    if (Buffer.byteLength(body) > 2097152) throw Error('同步请求过大');
    const res = await request(route, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    let size = 0;
    const chunks: Uint8Array[] = [];
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > 2097152) throw Error('同步响应过大');
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!res.ok || data.error) throw Error(String(data.error || '同步失败').slice(0, 180));
    return data;
  }
  return { post, file: (id, options) => request('resources/file?id=' + encodeURIComponent(id), options) };
}

async function connect(invitation: string, known: string[], loopback: boolean, pin?: string) {
  if (pin && !/^\d{8}$/.test(pin)) throw Error('请输入 8 位配对码');
  const parsed = /^([^#]{1,1200})#([A-Za-z0-9_-]{43})(?:\.([A-Za-z0-9_-]{43}))?$/.exec(invitation.trim());
  if (!parsed || !pin && !parsed[3] || known.includes(parsed[2])) throw Error('请使用另一台新设备的完整邀请');
  const [, addresses, fingerprint, token] = parsed;
  let problem = Error('请检查邀请地址');
  for (const endpoint of addresses.split(',').slice(0, 12)) {
    const parts = /^(?:\[([a-fA-F0-9:]+)\]|([0-9.]+)):(\d{1,5})$/.exec(endpoint);
    if (!parts) continue;
    const host = parts[1] || parts[2], port = Number(parts[3]);
    if (port < 1 || port > 65535 || !(routable(host) || loopback && host === '127.0.0.1')) continue;
    let cert;
    try { cert = await certificate(host, port, fingerprint); } catch (error) { problem = error; continue; }
    const remote = { endpoint, fingerprint, cert, token: pin ?? token, bases: {} };
    const data = await client(remote).post(pin ? 'pin' : 'pair', { platform: 'PC' });
    if (!/^[A-Za-z0-9_-]{43}$/.test(data.token)) throw Error('配对凭据无效');
    remote.token = data.token;
    return remote;
  }
  throw problem;
}

function empty(kind, value) {
  switch (kind) {
    case 'model': return !value.baseUrl && !value.model && !value.memoryModel && !value.enabled;
    case 'preferences': return Object.values(value).every(v => !v);
    case 'worldbook': return !value.entries.length && value.enabled && value.budget === 2400;
    case 'memories': case 'events': case 'summaries': return value.rows.length === 0;
    case 'care': return !value.at;
    default: return false;
  }
}

async function snapshot(local, remote, scope, bases, conflicts, choice) {
  const key = binding(scope);
  const here = await local.post('read', { scope });
  const base = bases[key];
  const there = await remote.post('read', { scope, knownRevision: base?.local === here.revision ? base.remote : undefined });
  if (there.unchanged && base?.remote) return;
  if (isDeepStrictEqual(here.value, there.value)) {
    bases[key] = { local: here.revision, remote: there.revision };
    return;
  }
  let pull = base ? base.local === here.revision : empty(scope.kind, here.value);
  const push = base ? base.remote === there.revision : empty(scope.kind, there.value);
  if (pull === push) {
    if (choice?.key !== key || choice.local !== here.revision || choice.remote !== there.revision) {
      conflicts.push({ key, scope, local: here.revision, remote: there.revision });
      return;
    }
    pull = choice.pull;
  }
  const target = pull ? local : remote;
  await target.post('apply', { scope, revision: pull ? here.revision : there.revision, value: pull ? there.value : here.value });
  // An edit may land between the write acknowledgement and our follow-up read.
  // Keep the exact source revision as the common base until the new target is verified.
  bases[key] = pull ? { remote: there.revision } : { local: here.revision };
  const updated = await target.post('read', { scope });
  if (isDeepStrictEqual(updated.value, pull ? there.value : here.value)) {
    bases[key] = { local: pull ? updated.revision : here.revision, remote: pull ? there.revision : updated.revision };
  }
}

async function messages(local, remote, scope, bases) {
  const index = async side => new Map<string, string>((await side.post('messages', { scope, op: 'index' })).sessions.map(row => [row.id, row.revision]));
  const left = await index(local), right = await index(remote);
  for (const id of new Set([...left.keys(), ...right.keys()])) {
    const key = binding(scope, id), base = bases[key];
    let a = left.get(id) ?? '', b = right.get(id) ?? '';
    if (base && ((base.local && !a) || (base.remote && !b) || (base.local === a && base.remote === b))) continue;
    const synced = new Set<string>(base?.ids ?? []);
    const copy = async (source, target, revision, current) => {
      if (!revision) return current;
      let offset = 0, carry = [];
      do {
        const page = await source.post('messages', { scope, id, op: 'read', revision, offset, known: [...synced].slice(-500) });
        const rows = [...carry, ...page.rows];
        if (!offset && rows[0]?.role === 'assistant') rows.shift();
        carry = rows.length % 2 ? [rows.pop()] : [];
        for (let start = 0; start < rows.length; start += 20) {
          const result = await target.post('messages', { scope, id, op: 'append', revision: current, info: page.info, rows: rows.slice(start, start + 20) });
          current = result.revision;
          for (const row of rows.slice(start, start + 20)) synced.add(row.id);
        }
        if (page.next === null) break;
        if (!Number.isInteger(page.next) || page.next <= offset || page.next >= 500) throw Error('对话分页无效');
        offset = page.next;
      } while (offset < 500);
      return current;
    };
    b = await copy(local, remote, a, b);
    a = await copy(remote, local, b, a);
    bases[key] = { local: a, remote: b, ids: [...synced].slice(-500) };
  }
}

async function groups(local, remote) {
  const ids = async side => new Set((await side.post('groups', { op: 'index' })).ids);
  const a = await ids(local), b = await ids(remote);
  for (const id of new Set([...a, ...b])) {
    if (a.has(id) && b.has(id)) continue;
    const record = await (a.has(id) ? local : remote).post('groups', { op: 'read', id });
    await (a.has(id) ? remote : local).post('groups', { op: 'append', record: record.record });
  }
}

async function resources(local, remote, categories, bases) {
  const catalog = JSON.stringify(['resources', ...categories.slice().sort()]);
  const probe = async (side, knownRevision) => side.post('resources', { op: 'list', categories, offset: 0, knownRevision });
  const left = await probe(local, bases[catalog]?.local);
  const right = await probe(remote, bases[catalog]?.remote);
  if (left.unchanged && right.unchanged) return;
  const list = async (side, first) => {
    const items = new Map();
    for (let offset = 0; offset <= 2048; offset++) {
      const { item } = offset === 0 && !first.unchanged ? first : await side.post('resources', { op: 'list', categories, offset });
      if (!item) return items;
      items.set(JSON.stringify([item.type, item.id, item.version]), item);
    }
    throw Error('资源目录过大');
  };
  const a = await list(local, left), b = await list(remote, right);
  const share = async (source, target, from, to) => {
    const added = [];
    for (const [key, item] of from) {
      if (to.has(key)) {
        if (to.get(key).hash !== item.hash) throw Error('同版本资源内容不同，请核对 ' + item.id);
        bases[key] = item.hash;
        continue;
      }
      if (bases[key] === item.hash) continue;
      const dl = await source.post('resources', { op: 'download', categories, hash: item.hash });
      try {
        const up = await target.post('resources', { op: 'begin', categories, type: item.type, size: dl.size, sha256: dl.archiveSha256 });
        if (up.written < dl.size) {
          const data = await source.file(dl.id, { method: 'GET', headers: up.written ? { Range: 'bytes=' + up.written + '-' } : {} });
          if (data.status !== (up.written ? 206 : 200)) throw Error('资源读取失败');
          const sent = await target.file(up.id, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'X-Upload-Offset': String(up.written), 'Content-Length': String(dl.size - up.written) }, body: data.body });
          if (!sent.ok || !(await sent.json()).complete) throw Error('资源传输中断');
        }
        await target.post('resources', { op: 'finish', categories, id: up.id });
        added.push([key, item.hash]);
      } finally { await source.post('resources', { op: 'release', categories, id: dl.id }); }
    }
    if (added.length) {
      await target.post('resources', { op: 'commit', categories });
      for (const [key, hash] of added) bases[key] = hash;
    }
  };
  await share(local, remote, a, b);
  await share(remote, local, b, a);
  if (left.revision && right.revision) bases[catalog] = { local: left.revision, remote: right.revision };
}

async function reconcile(local, remote, peer, items, hello, choice) {
  const enabled = peer.scopes.filter(kind => hello.scopes.includes(kind));
  if (hello.activeCharacter) items = items.filter(item => item.characterId === hello.activeCharacter.id && item.version === hello.activeCharacter.version);
  const bases = peer.remote.bases, conflicts = [], issues = [];
  async function attempt(work) {
    try { await work(); } catch (error) { issues.push(error.message); }
  }
  const files = enabled.filter(kind => kind === 'characters' || kind === 'collections');
  if (files.length) await attempt(() => resources(local, remote, files, bases));
  if (enabled.includes('model')) await attempt(() => snapshot(local, remote, { kind: 'model' }, bases, conflicts, choice));
  for (const { characterId, version } of items) {
    for (const kind of enabled) {
      const scope = { kind, characterId, version };
      if (kind === 'messages') await attempt(() => messages(local, remote, scope, bases));
      if (['care', 'preferences', 'worldbook', 'wardrobe', 'memories', 'events', 'summaries'].includes(kind)) {
        await attempt(() => snapshot(local, remote, scope, bases, conflicts, choice));
      }
    }
  }
  if (enabled.includes('groups')) await attempt(() => groups(local, remote));
  return { conflicts, issue: issues[0] };
}
module.exports = { client, connect, reconcile, binding };
