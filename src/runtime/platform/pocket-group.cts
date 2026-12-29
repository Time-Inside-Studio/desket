const { createHash, randomBytes, sign, verify, X509Certificate } = require('node:crypto');
const { routable, publicHost } = require('./pocket-discovery.cjs');
const valid = pin => typeof pin === 'string' && /^[A-Za-z0-9_-]{43}$/.test(pin);
const hash = bytes => createHash('sha256').update(bytes).digest();
const proof = (id, from, to, nonce) => Buffer.from(['desket-group-v1', id, from, to, nonce].join('|'));
function endpoint(value, loopback, paired = false) {
  if (typeof value !== 'string' || value.length > 96) return false;
  const match = /^(?:\[([0-9a-f:]+)\]|([a-zA-Z0-9.-]+)):(\d{1,5})$/i.exec(value);
  if (!match || +match[3] < 1 || +match[3] > 65535) return false;
  if (loopback && match[2] === '127.0.0.1') return true;
  if (publicHost(match[2] || "")) return [443,39761,39763].includes(+match[3]);
  return routable(match[1] || match[2]) && (paired || [39761, 39763].includes(+match[3]));
}

// Candidates are learned only through pinned, authenticated member channels.
// Service discovery can update an address but never add a member.
function candidates(saved: string, nearby: string[], cached: string[], loopback = false) {
  const known = [...new Set([saved, ...nearby, ...cached])].filter(value => endpoint(value, loopback, value === saved));
  // Both mobile listeners can move to the alternate port. Keep IPv6 brackets intact.
  const alternatives = known.flatMap(value => /:(39761|39763)$/.test(value)
    ? [value.slice(0, -5) + (value.endsWith('39761') ? '39763' : '39761')] : []);
  return [...new Set([...known.slice(0, 1), ...nearby.filter(value => known.includes(value)), ...alternatives.slice(0, 1), ...known, ...alternatives])].slice(0, 24);
}

function createGroup(loopback: boolean) {
  const challenges = new Map<string, { nonce: string; until: number }>();
  function readEpochs(raw: unknown): Record<string, number> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, number> = {};
    for (const [pin, value] of Object.entries(raw as Record<string, unknown>)) {
      if (Object.keys(out).length >= 128) break;
      if (valid(pin) && typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000) {
        out[pin] = value;
      }
    }
    return out;
  }
  function packet(identity, self, endpoints) {
    const mesh = identity.mesh;
    const activePeers = mesh?.peers ?? [];
    if (!activePeers.length) {
      return { id: '', self, endpoints: endpoints.slice(0, 4), peers: [], removed: [] };
    }
    const epochs = readEpochs(mesh?.epochs);
    return {
      id: mesh?.id ?? '',
      self,
      endpoints: endpoints.slice(0, 4),
      peers: activePeers.map(({pin, endpoints}) => ({pin, endpoints: endpoints.slice(0, 4)})),
      removed: mesh?.removed ?? [],
      ...(Object.keys(epochs).length ? { epochs } : {}),
    };
  }
  function forget(identity, pin: string) {
    if (!identity?.mesh || !valid(pin)) return;
    const epochs = readEpochs(identity.mesh.epochs);
    for (const item of identity.mesh.removed ?? []) {
      if (valid(item) && epochs[item] === undefined) epochs[item] = 1;
    }
    const current = epochs[pin] ?? 0;
    epochs[pin] = current % 2 === 1 ? current : current + 1;
    identity.mesh.epochs = epochs;
    identity.mesh.removed = Object.entries(epochs).filter(([, ver]) => ver % 2 === 1).map(([item]) => item);
    identity.mesh.peers = identity.mesh.peers.filter(row => row.pin !== pin);
  }
  function accept(identity, self, input, expected?: string, established = false, joining = false) {
    if (!input || !valid(input.self) || input.self === self || expected && expected !== input.self) return false;
    const original = JSON.stringify(identity.mesh);
    const hasExisting = !!identity.mesh?.id;
    const otherPeers = (identity.mesh?.peers ?? []).filter(row => row.pin !== input.self);
    const mesh = identity.mesh ?? { id: valid(input.id) ? input.id : self, peers: [], removed: [] };
    if (input.id && mesh.id !== input.id) {
      // Allow an ungrouped device (or a device with no other active peers during explicit QR pairing)
      // to adopt the partner's group ID. Never silently merge two distinct multi-device groups.
      if (hasExisting && joining && otherPeers.length === 0 && valid(input.id)) {
        mesh.id = input.id;
      } else if (hasExisting && (!established || !valid(input.id))) {
        throw Error('设备已在其他设备组中');
      } else if (!hasExisting && valid(input.id)) {
        mesh.id = input.id;
      }
    }
    const epochs = readEpochs(mesh.epochs);
    for (const item of mesh.removed ?? []) {
      if (valid(item) && epochs[item] === undefined) epochs[item] = 1;
    }
    const inputEpochs = readEpochs(input.epochs);
    if (joining) {
      // Explicit QR pairing pardons a previously removed peer by advancing its membership epoch to an even number.
      const sourceEpoch = Math.max(epochs[input.self] ?? 0, inputEpochs[input.self] ?? 0);
      if (sourceEpoch > 0) {
        epochs[input.self] = sourceEpoch % 2 === 1 ? sourceEpoch + 1 : sourceEpoch;
      }
      const selfEpoch = Math.max(epochs[self] ?? 0, inputEpochs[self] ?? 0);
      if (selfEpoch > 0) {
        epochs[self] = selfEpoch % 2 === 1 ? selfEpoch + 1 : selfEpoch;
      }
    } else {
      for (const [pin, ver] of Object.entries(inputEpochs)) {
        if ((epochs[pin] ?? 0) < ver && (Object.keys(epochs).length < 128 || epochs[pin] !== undefined)) {
          epochs[pin] = ver;
        }
      }
      const legacyRemoved = Array.isArray(input.removed) ? input.removed.filter(valid).slice(0, 128) : [];
      for (const pin of legacyRemoved) {
        if (epochs[pin] === undefined && Object.keys(epochs).length < 128) epochs[pin] = 1;
      }
    }
    const revoked = Object.entries(epochs).filter(([, ver]) => ver % 2 === 1).map(([pin]) => pin);
    if (revoked.length > 128) throw Error('组内移除记录过多');
    if (!joining && (revoked.includes(self) || revoked.includes(input.self))) {
      throw Object.assign(Error('设备已移出组'), { revoked: true });
    }
    if (established && input.id && valid(input.id) && input.id < mesh.id) mesh.id = input.id;
    mesh.removed = revoked;
    if (Object.keys(epochs).length) mesh.epochs = epochs;
    else delete mesh.epochs;
    mesh.peers = mesh.peers.filter(row => !mesh.removed.includes(row.pin));
    const rows = [{pin: input.self, endpoints: input.endpoints}, ...(!joining && Array.isArray(input.peers) ? input.peers.slice(0, 32) : [])];
    for (const row of rows) {
      if (!valid(row?.pin) || row.pin === self || mesh.removed.includes(row.pin) || !Array.isArray(row.endpoints)) continue;
      const endpoints = [...new Set(row.endpoints.filter(item => endpoint(item, loopback)))].slice(0, 4);
      const old = mesh.peers.find(item => item.pin === row.pin);
      if (old) {
        if (endpoints.length) {
          if (row.pin === input.self || !old.endpoints.length) {
            old.endpoints = [...new Set([...endpoints, ...old.endpoints])].slice(0, 8);
          } else {
            const unseen = endpoints.filter(item => !old.endpoints.includes(item));
            if (unseen.length) old.endpoints = [...old.endpoints.slice(0, 4), ...unseen, ...old.endpoints.slice(4)].slice(0, 8);
          }
        }
      } else if (mesh.peers.length < 32) mesh.peers.push({pin: row.pin, endpoints});
    }
    identity.mesh = mesh;
    return original !== JSON.stringify(mesh);
  }
  function answer(mesh, self, from, route, input) {
    if (!mesh || !mesh.peers.some(row => row.pin === from) || mesh.removed.includes(from)) throw Error('设备不在组内');
    if (route === 'challenge') {
      const nonce = randomBytes(32).toString('base64url');
      challenges.set(from, { nonce, until: Date.now() + 30000 });
      return { nonce, wake: true };
    }
    const challenge = challenges.get(from);
    challenges.delete(from);
    if (!challenge || challenge.until < Date.now() || typeof input.cert !== 'string' || input.cert.length > 8192 ||
        typeof input.signature !== 'string' || input.signature.length > 128) throw Error('设备验证已过期');
    const cert = new X509Certificate(Buffer.from(input.cert, 'base64'));
    if (hash(cert.raw).toString('base64url') !== from || !verify('sha256', proof(mesh.id, from, self, challenge.nonce),
        cert.publicKey, Buffer.from(input.signature, 'base64'))) throw Error('设备身份验证失败');
    return null;
  }
  function response(identity, self, target, nonce) {
    if (!valid(nonce)) throw Error('设备验证无效');
    return { cert: new X509Certificate(identity.cert).raw.toString('base64'),
      signature: sign('sha256', proof(identity.mesh.id, self, target, nonce), identity.key).toString('base64') };
  }
  return { packet, accept, forget, answer, response, clear: () => challenges.clear() };
}

function alias(pin, salt = randomBytes(8).toString('hex')) {
  return 'dk-' + salt + '-' + hash(salt + pin).toString('hex').slice(0, 16);
}
function presence(pin, port, found) {
  const { Bonjour } = require('bonjour-service');
  const mdns = new Bonjour({}, () => {});
  mdns.server.mdns.on('error', () => {});
  const name = alias(pin);
  const service = mdns.publish({ name, host: name + '.local', type: 'desket-sync', port });
  service.on('error', () => {});
  const report = result => {
    if (/^dk-[0-9a-f]{16}-[0-9a-f]{16}$/.test(result.name) && result.name !== name && [39761,39763].includes(result.port)) {
      const ips = [...new Set([...(result.addresses ?? []), result.referer?.address].filter(Boolean))];
      const endpoints = ips.map(ip => (ip.includes(':') ? `[${ip}]` : ip) + ':' + result.port).filter(value => endpoint(value, false));
      if (endpoints.length) found(result.name, endpoints.slice(0, 4));
    }
  };
  const browser = mdns.find({ type: 'desket-sync' }, report);
  browser.on('srv-update', report);
  const stop = () => { browser.stop(); mdns.unpublishAll(() => mdns.destroy()); };
  stop.refresh = () => browser.update();
  return stop;
}
module.exports = { createGroup, alias, presence, candidates };
