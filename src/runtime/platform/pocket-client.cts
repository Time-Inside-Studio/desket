const { X509Certificate, createHash, randomBytes } = require('node:crypto');
const https = require('node:https');
const tls = require('node:tls');
const { Readable } = require('node:stream');
const { routable, publicHost } = require('./pocket-discovery.cjs');
const { isDeepStrictEqual } = require('node:util');

const digest = data => createHash('sha256').update(data).digest('base64url');
const binding = (scope, id = '') => JSON.stringify([scope.kind, scope.characterId, scope.version, id]);

function parseEndpointHostPort(endpoint: string): { host: string; port: number } {
  const match = /^(?:\[([a-fA-F0-9:]+)\]|([a-zA-Z0-9.-]+)):(\d{1,5})$/.exec(endpoint);
  if (!match) throw Error('无效的设备地址');
  return { host: match[1] || match[2], port: Number(match[3]) };
}

function wsFrame(opcode: number, payload: Buffer, mask = true): Buffer {
  const len = payload.length;
  const headLen = len < 126 ? 2 : len < 65536 ? 4 : 10;
  const out = Buffer.allocUnsafe(headLen + (mask ? 4 : 0) + len);
  out[0] = 0x80 | (opcode & 0x0f);
  const maskBit = mask ? 0x80 : 0;
  if (len < 126) {
    out[1] = maskBit | len;
  } else if (len < 65536) {
    out[1] = maskBit | 126;
    out.writeUInt16BE(len, 2);
  } else {
    out[1] = maskBit | 127;
    out.writeBigUInt64BE(BigInt(len), 2);
  }
  let offset = headLen;
  if (mask) {
    const key = randomBytes(4);
    key.copy(out, offset);
    offset += 4;
    for (let i = 0; i < len; i++) out[offset + i] = payload[i] ^ key[i & 3];
  } else {
    payload.copy(out, offset);
  }
  return out;
}

function openSocket(
  remote: { endpoint: string; cert: string; fingerprint: string; token: string },
  handlers: { onOpen?: () => void; onEvent?: (data: Record<string, unknown>) => void; onClose?: (error?: Error) => void },
  signal?: AbortSignal,
) {
  const { host, port } = parseEndpointHostPort(remote.endpoint);
  const key = randomBytes(16).toString('base64');
  const expectedAccept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  let closed = false;
  let upgraded = false;
  let buffer: Buffer = Buffer.alloc(0);
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let lastPong = Date.now();
  const socket = tls.connect({ host, port, servername:require('node:net').isIP(host) ? undefined : host, rejectUnauthorized: false });
  const finish = (error?: Error) => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    signal?.removeEventListener('abort', onAbort);
    socket.destroy();
    handlers.onClose?.(error);
  };
  const onAbort = () => finish();
  if (signal?.aborted) { finish(); return { send: () => {}, close: () => {} }; }
  signal?.addEventListener('abort', onAbort, { once: true });
  socket.setTimeout(10000);
  socket.on('timeout', () => { if (!upgraded) finish(Error('实时连接超时')); });
  socket.on('error', err => finish(err));
  socket.on('close', () => finish());
  socket.on('secureConnect', () => {
    const raw = socket.getPeerCertificate().raw;
    if (!raw || digest(raw) !== remote.fingerprint) {
      finish(Error('设备证书已变化'));
      return;
    }
    const req = [
      'GET /desket/v1/ws HTTP/1.1',
      `Host: ${remote.endpoint}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`,
      'Sec-WebSocket-Version: 13',
      `Authorization: Bearer ${remote.token}`,
      '', '',
    ].join('\r\n');
    socket.write(req);
  });
  function writeFrame(opcode: number, payload: Buffer) {
    if (closed || !upgraded) return;
    try { socket.write(wsFrame(opcode, payload, true)); } catch { finish(Error('实时连接已断开')); }
  }
  socket.on('data', (chunk: Buffer) => {
    if (closed) return;
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    if (!upgraded) {
      const idx = buffer.indexOf('\r\n\r\n');
      if (idx < 0) {
        if (buffer.length > 8192) finish(Error('握手响应过大'));
        return;
      }
      const head = buffer.subarray(0, idx).toString('utf8');
      buffer = buffer.subarray(idx + 4);
      const lines = head.split('\r\n');
      if (!/^HTTP\/1\.1 101\b/i.test(lines[0] ?? '')) {
        finish(Error('对方设备暂不支持长连接'));
        return;
      }
      const headers = new Map<string, string>();
      for (const line of lines.slice(1)) {
        const sep = line.indexOf(':');
        if (sep > 0) headers.set(line.slice(0, sep).trim().toLowerCase(), line.slice(sep + 1).trim());
      }
      if (headers.get('sec-websocket-accept') !== expectedAccept) {
        finish(Error('长连接握手校验失败'));
        return;
      }
      upgraded = true;
      socket.setTimeout(0);
      lastPong = Date.now();
      heartbeat = setInterval(() => {
        if (Date.now() - lastPong > 65000) { finish(Error('实时连接心跳超时')); return; }
        writeFrame(0x9, Buffer.alloc(0));
      }, 25000);
      heartbeat.unref?.();
      handlers.onOpen?.();
    }
    while (!closed && buffer.length >= 2) {
      const b0 = buffer[0], b1 = buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        const big = buffer.readBigUInt64BE(2);
        if (big > 2097152n) { finish(Error('长连接消息过大')); return; }
        len = Number(big);
        offset = 10;
      }
      if (len > 2097152) { finish(Error('长连接消息过大')); return; }
      const total = offset + (masked ? 4 : 0) + len;
      if (buffer.length < total) return;
      const maskKey = masked ? buffer.subarray(offset, offset + 4) : undefined;
      offset += masked ? 4 : 0;
      const payload = Buffer.from(buffer.subarray(offset, offset + len));
      if (maskKey) for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
      buffer = buffer.subarray(total);
      lastPong = Date.now();
      if (opcode === 0x8) { writeFrame(0x8, Buffer.alloc(0)); finish(); return; }
      if (opcode === 0x9) { writeFrame(0xa, payload); continue; }
      if (opcode === 0xa) continue;
      if (opcode === 0x1) {
        try {
          const data = JSON.parse(payload.toString('utf8'));
          if (data && typeof data === 'object' && !Array.isArray(data)) {
            if (data.type === 'ping') writeFrame(0x1, Buffer.from(JSON.stringify({ type: 'pong' })));
            else if (data.type !== 'pong') handlers.onEvent?.(data as Record<string, unknown>);
          }
        } catch { /* ignore malformed frame */ }
      }
    }
  });
  return {
    send(data: Record<string, unknown>) {
      writeFrame(0x1, Buffer.from(JSON.stringify(data), 'utf8'));
    },
    close() {
      writeFrame(0x8, Buffer.alloc(0));
      finish();
    },
  };
}

function certificate(host, port, fingerprint, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    // This first handshake carries no application data. Only the invited certificate becomes a trust anchor.
    const socket = tls.connect({ host, port, servername:require('node:net').isIP(host) ? undefined : host, rejectUnauthorized: false }, () => {
      try {
        const raw = socket.getPeerCertificate().raw;
        if (!raw || digest(raw) !== fingerprint) throw Error('邀请与设备证书不匹配');
        resolve(new X509Certificate(raw).toString());
      } catch (error) { reject(error); } finally { socket.destroy(); }
    });
    const cancel = () => socket.destroy();
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once:true });
    socket.once('close', () => signal?.removeEventListener('abort', cancel));
    socket.setTimeout(3000, () => socket.destroy(Error('连接超时')));
    socket.once('error', reject);
    socket.once('close', () => reject(Error('配对连接已关闭')));
  });
}

function connectionIssue(error: NodeJS.ErrnoException) {
  if (/证书|CERT|SELF_SIGNED/.test(error.message + error.code)) return '设备身份已变化，请核对设备后重新配对';
  if (['ENOTFOUND','EAI_AGAIN','ENETUNREACH','EHOSTUNREACH'].includes(error.code ?? '')) return '设备地址暂时不可达，请更新地址或重新发现设备';
  if (['ECONNREFUSED','EACCES','EPERM'].includes(error.code ?? '')) return '连接被拒绝，请检查对方的同步开关、端口与防火墙';
  if (/超时|ETIMEDOUT|ECONNRESET|已关闭/.test(error.message + error.code)) return '设备暂未响应，请确认设备在线或使用中继';
  return error.message;
}

async function preferredRoute(endpoints: string[], fingerprint: string, signal: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, {once:true});
  try {
    return await Promise.any(endpoints.map(async endpoint => {
      const { host, port } = parseEndpointHostPort(endpoint);
      if (host.startsWith('dk-')) await require('node:timers/promises').setTimeout(350, undefined, {signal:controller.signal});
      await certificate(host, port, fingerprint, controller.signal);
      return endpoint;
    }));
  } catch { return undefined; }
  finally { cancel(); signal.removeEventListener('abort', cancel); }
}

// Direct pinned TLS over node:https — bypasses HTTP_PROXY/HTTPS_PROXY and enforces
// exact 256-bit SHA-256 leaf pinning before any HTTP header or bearer token is sent.
function client(remote, signal?: AbortSignal) {
  const { host, port } = parseEndpointHostPort(remote.endpoint);
  function request(route: string, options: { method?: string; headers?: Record<string, string>; body?: string | Buffer | ReadableStream<Uint8Array> | null }): Promise<Response> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(signal.reason ?? Error('已取消')); return; }
      const timeoutMs = route.startsWith('resources') ? 600000 : route === 'changes' ? 105000 : route === 'leave' ? 1500 : route === 'hello' ? 3000 : 10000;
      let settled = false;
      const done = (err?: Error, res?: Response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (err) reject(err); else resolve(res!);
      };
      const req = https.request({
        host,
        port,
        path: '/desket/v1/' + route,
        method: options.method ?? 'POST',
        headers: { ...options.headers, authorization: 'Bearer ' + remote.token, connection: 'close' },
        agent: false,
        ca: remote.cert,
        servername: require('node:net').isIP(host) ? undefined : host,
        checkServerIdentity(_host, peer) {
          if (!peer.raw || digest(peer.raw) !== remote.fingerprint) return Error('设备证书已变化');
        },
      }, (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          done(Error('设备请求被重定向'));
          return;
        }
        if ((status < 200 || status >= 300) && status !== 400 && status !== 403 && status !== 206) {
          res.resume();
          done(Error('设备请求失败 HTTP ' + status));
          return;
        }
        const headers = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (typeof v === 'string') headers.set(k, v);
          else if (Array.isArray(v)) headers.set(k, v.join(', '));
        }
        const webStream = Readable.toWeb(res) as ReadableStream<Uint8Array>;
        done(undefined, new Response(webStream, { status, headers }));
      });
      const onAbort = () => {
        req.destroy(signal?.reason instanceof Error ? signal.reason : Error('已取消'));
        done(signal?.reason instanceof Error ? signal.reason : Error('已取消'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => {
        const err = Object.assign(Error('连接超时'), { name: 'TimeoutError' });
        req.destroy(err);
        done(err);
      }, timeoutMs);
      timer.unref?.();
      req.on('error', err => done(err));
      const body = options.body;
      if (!body) {
        req.end();
      } else if (typeof body === 'string' || Buffer.isBuffer(body)) {
        req.end(body);
      } else {
        const nodeStream = Readable.fromWeb(body as import('node:stream/web').ReadableStream);
        nodeStream.on('error', err => { req.destroy(err); done(err); });
        nodeStream.pipe(req);
      }
    });
  }
  async function post(route, input = {}) {
    const body = JSON.stringify(input);
    if (Buffer.byteLength(body) > 2097152) throw Error('同步请求过大');
    const res = await request(route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) },
      body,
    });
    let size = 0;
    const chunks: Uint8Array[] = [];
    for await (const chunk of res.body!) {
      size += chunk.length;
      if (size > 2097152) throw Error('同步响应过大');
      chunks.push(chunk);
    }
    const rawText = Buffer.concat(chunks).toString('utf8');
    let data: Record<string, any> = {};
    try { data = JSON.parse(rawText); } catch {}
    if (!res.ok || data.error) {
      const msg = String(data.error || (res.status === 403 ? '设备请求失败 HTTP 403' : '同步失败')).slice(0, 180);
      throw Object.assign(Error(msg), { status: res.status, revoked: data.revoked === true });
    }
    return data;
  }
  return {
    post,
    file: (id, options) => request('resources/file?id=' + encodeURIComponent(id), options),
    object: (query, options) => request('resources/object?' + query, options),
  };
}

async function connect(invitation: string, known: string[], loopback: boolean, pin?: string, mesh?: object) {
  if (pin && !/^\d{8}$/.test(pin)) throw Error('请输入 8 位配对码');
  const parsed = /^([^#]{1,1200})#([A-Za-z0-9_-]{43})(?:\.([A-Za-z0-9_-]{43}))?$/.exec(invitation.trim());
  if (!parsed || !pin && !parsed[3] || known.includes(parsed[2])) throw Error('请使用另一台新设备的完整邀请');
  const [, addresses, fingerprint, token] = parsed;
  let problem = Error('请检查邀请地址');
  for (const endpoint of addresses.split(',').slice(0, 12)) {
    const parts = /^(?:\[([a-fA-F0-9:]+)\]|([a-zA-Z0-9.-]+)):(\d{1,5})$/.exec(endpoint);
    if (!parts) continue;
    const host = parts[1] || parts[2], port = Number(parts[3]);
    if (port < 1 || port > 65535 || !(pin ? require('./pocket-discovery.cjs').ipv4Lan(host) || loopback && host === '127.0.0.1' : routable(host) || publicHost(host) && [443,39761,39763].includes(port) || loopback && host === '127.0.0.1')) continue;
    let cert;
    try { cert = await certificate(host, port, fingerprint); } catch (error) { problem = error; continue; }
    const remote = { endpoint, fingerprint, cert, token: pin ?? token, bases: {} };
    const data = await client(remote).post(pin ? 'pin' : 'pair', { platform: 'PC', mesh });
    if (!/^[A-Za-z0-9_-]{43}$/.test(data.token)) throw Error('配对凭据无效');
    remote.token = data.token;
    if (data.mesh) Object.assign(remote, { mesh: data.mesh });
    return remote;
  }
  throw problem;
}

function empty(kind, value) {
  switch (kind) {
    case 'model': return !value.baseUrl && !value.providers?.some(row => row.baseUrl);
    case 'preferences': return Object.values(value).every(v => !v);
    case 'worldbook': return !value.entries.length && value.enabled && value.budget === 2400;
    case 'memories': return !value.rows.length && !value.deletedIds?.length;
    case 'events': case 'summaries': return value.rows.length === 0;
    case 'care': return !value.at;
    default: return false;
  }
}

// Retain fingerprints of the common fields, never a second copy of user content.
function stamp(value) {
  return digest(JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item));
}
function fields(value) {
  const result = new Map<string, any>();
  for (const [key, item] of Object.entries(value)) {
    if ((key === 'rows' || key === 'entries' || key === 'providers') && Array.isArray(item)) {
      for (const row of item) {
        if (!row.id || result.has(':' + row.id)) throw Error('同步条目标识无效');
        result.set(':' + row.id, row);
      }
    } else result.set(key, item);
  }
  return result;
}
function fieldHashes(value) {
  return Object.fromEntries([...fields(value)].map(([key, item]) => [key, stamp(item)]));
}
function itemTime(row: any): number {
  if (!row || typeof row !== 'object') return 0;
  for (const key of ['updatedAt', 'updated_at', 'updated', 'at', 'time', 'createdAt', 'created_at', 'created']) {
    const raw = row[key];
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
    if (typeof raw === 'string' && raw) {
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}
function pickWinner(left: any, right: any, leftTime = 0, rightTime = 0) {
  const lt = itemTime(left) || leftTime;
  const rt = itemTime(right) || rightTime;
  if (lt !== rt) return lt > rt ? left : right;
  return stamp(left) >= stamp(right) ? left : right;
}
function mergeSnapshot(kind, left, right, previous, initial = false, leftTime = 0, rightTime = 0) {
  if (kind === 'care') {
    const a = Number.isSafeInteger(left.at) && left.at > 0 && left.at <= Date.now() + 300000 ? left.at : 0;
    const b = Number.isSafeInteger(right.at) && right.at > 0 && right.at <= Date.now() + 300000 ? right.at : 0;
    if (a !== b) return a > b ? left : right;
    return stamp(left) >= stamp(right) ? left : right;
  }
  if (kind === 'model') {
    const norm = v => ({ ...v, baseUrl: String(v.baseUrl || '').replace(/\/+$/, '') });
    const l = norm(left), r = norm(right);
    if (empty('model', l)) return right;
    if (empty('model', r)) return left;
    if (l.providers && r.providers) {
      const a = fields(l), b = fields(r), providers = [];
      for (const key of [...new Set([...a.keys(), ...b.keys()])].sort()) {
        if (!key.startsWith(':')) continue;
        const x = a.get(key), y = b.get(key), old = previous?.[key];
        let row;
        if (isDeepStrictEqual(x, y)) row = x;
        else if (x && stamp(x) === old) row = y;
        else if (y && stamp(y) === old) row = x;
        else if (!x || !y) row = x ?? y;
        else return; // Concurrent edits to the same service require a choice.
        if (row) providers.push(row);
      }
      const ids = [l.activeProviderId, r.activeProviderId].sort();
      const preferred = ids.find(id => stamp(id) !== previous?.activeProviderId) ?? ids[0];
      const active = providers.find(row => row.id === preferred) ?? providers[0];
      if (!active) return;
      const { id, baseUrl, model, memoryModel, enabled } = active;
      return { baseUrl, model, memoryModel, enabled, activeProviderId: id, providers };
    }
    if (l.providers || r.providers) {
      if (l.baseUrl !== r.baseUrl) return;
      return l.providers ? l : r;
    }
    if (l.baseUrl !== r.baseUrl) {
      const baseUrlHash = previous?.baseUrl;
      if (baseUrlHash && stamp(left.baseUrl) === baseUrlHash) return right;
      if (baseUrlHash && stamp(right.baseUrl) === baseUrlHash) return left;
      return pickWinner(left, right, leftTime, rightTime);
    }
    const result: Record<string, any> = { baseUrl: left.baseUrl || right.baseUrl };
    for (const key of ['model', 'memoryModel', 'enabled']) {
      const lv = left[key], rv = right[key], base = previous?.[key];
      if (isDeepStrictEqual(lv, rv)) result[key] = lv;
      else if (previous && stamp(lv) === base) result[key] = rv;
      else if (previous && stamp(rv) === base) result[key] = lv;
      else if (initial && (lv === '' || lv === false)) result[key] = rv;
      else if (initial && (rv === '' || rv === false)) result[key] = lv;
      else result[key] = pickWinner(lv, rv, leftTime, rightTime);
    }
    if (result.enabled && (!result.baseUrl || !result.model)) result.enabled = false;
    return result;
  }
  if (!['preferences', 'wardrobe', 'events', 'summaries', 'memories', 'worldbook'].includes(kind)) return;
  const a = fields(left), b = fields(right), result: Record<string, any> = {}, rows: any[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const l = a.get(key), r = b.get(key), base = previous?.[key];
    let next;
    if (isDeepStrictEqual(l, r)) next = l;
    else if (previous && (l === undefined ? undefined : stamp(l)) === base) next = r;
    else if (previous && (r === undefined ? undefined : stamp(r)) === base) next = l;
    else if (key.startsWith(':')) {
      // Preserve edits over concurrent deletes; for concurrent edits pick newer timestamp (deterministic tie-breaker).
      if (l === undefined || r === undefined) next = l ?? r;
      else next = pickWinner(l, r, leftTime, rightTime);
    } else if (initial && kind === 'preferences' && (l === '' || r === '')) next = l || r;
    else if (l === undefined || r === undefined) next = l ?? r;
    else next = pickWinner(l, r, leftTime, rightTime);
    if (next !== undefined) {
      if (key.startsWith(':')) rows.push(next);
      else result[key] = next;
    }
  }
  if (kind === 'memories') {
    const deleted = new Set([...(left.deletedIds ?? []), ...(right.deletedIds ?? [])]);
    if (deleted.size) result.deletedIds = [...deleted].sort();
    for (let index = rows.length - 1; index >= 0; index--) {
      if (deleted.has(rows[index].id)) rows.splice(index, 1);
    }
  }
  const limit = kind === 'events' ? 200 : 1000;
  const trimmed = rows.length > limit
    ? rows.slice().sort((x, y) => itemTime(y) - itemTime(x)).slice(0, limit)
    : rows;
  if (left.rows) result.rows = trimmed.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (left.entries) {
    const order = new Map<string, number>();
    [...(left.entries ?? []), ...(right.entries ?? [])].forEach((entry: any, idx: number) => {
      if (entry?.id && !order.has(entry.id)) order.set(entry.id, idx);
    });
    result.entries = trimmed.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
  }
  return result;
}

async function snapshot(local, remote, scope, bases, conflicts, choice) {
  const key = binding(scope);
  const here = await local.post('read', { scope });
  const base = bases[key];
  const there = await remote.post('read', { scope, knownRevision: base?.local === here.revision ? base.remote : undefined });
  if (there.unchanged && base?.remote) return;
  const { kind } = scope;
  const a = here.value, b = there.value;
  const normalized = value => ({ ...value, baseUrl: value.baseUrl.replace(/\/+$/, '') });
  if (isDeepStrictEqual(a, b) || kind === 'model' && isDeepStrictEqual(normalized(a), normalized(b)) ||
      kind === 'care' && !a.at && !b.at) {
    bases[key] = { local: here.revision, remote: there.revision, hash: stamp(a), fields: fieldHashes(a) };
    return;
  }
  const pull = base ? base.local === here.revision || base.hash === stamp(a) : empty(kind, a);
  const push = base ? base.remote === there.revision || base.hash === stamp(b) : empty(kind, b);
  const reconcileDeletes = kind === 'memories' && (pull ? a : b).deletedIds?.length ||
    kind === 'model' && (empty(kind, a) !== empty(kind, b) || !!a.providers !== !!b.providers);
  let value = !reconcileDeletes && pull !== push ? (pull ? b : a) : mergeSnapshot(kind, a, b, base?.fields, !base, Number(here.updatedAt) || 0, Number(there.updatedAt) || 0);
  if (!value) {
    if (choice?.key !== key || choice.local !== here.revision || choice.remote !== there.revision) {
      conflicts.push({ key, scope, local: here.revision, remote: there.revision });
      return;
    }
    value = choice.pull ? b : a;
  }
  const common = { hash: stamp(value), fields: fieldHashes(value) };
  const write = async (target, before) => {
    if (isDeepStrictEqual(value, before.value)) return before.revision;
    await target.post('apply', { scope, revision: before.revision, value });
    const updated = await target.post('read', { scope });
    return isDeepStrictEqual(updated.value, value) ? updated.revision : undefined;
  };
  const remoteRevision = await write(remote, there);
  const localRevision = await write(local, here);
  bases[key] = { ...common, remote: remoteRevision, local: localRevision };
}

async function messages(local, remote, scope, bases, multiReply: boolean) {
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
        const page = await source.post('messages', { scope, id, op: 'read', revision, offset, known: [...synced].slice(-500), ...(multiReply ? {multiReply} : {}) });
        const rows = [...carry, ...page.rows];
        if (!offset && rows[0]?.role === 'assistant' && !rows[0].turnId) rows.shift();
        carry = [];
        if (page.next !== null && rows.at(-1)?.role === 'user' && !rows.at(-1).turnId) carry.push(rows.pop());
        for (let start = 0; start < rows.length;) {
          let end = Math.min(start + 20, rows.length);
          if (end < rows.length && rows[end - 1].role === 'user' && !rows[end - 1].turnId) end--;
          const batch = rows.slice(start, end);
          const result = await target.post('messages', { scope, id, op: 'append', revision: current, info: page.info, rows: batch });
          current = result.revision;
          for (const row of batch) synced.add(row.id);
          start = end;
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
  const [left, right] = await Promise.all([local, remote].map(side => side.post('groups', { op: 'index' })));
  const a = new Set<string>(left.ids), b = new Set<string>(right.ids);
  for (const id of new Set([...a, ...b])) {
    if (a.has(id) && b.has(id)) {
      if (!left.heads || !right.heads || left.heads[id] === right.heads[id]) continue;
      const { record } = await remote.post('groups', { op: 'read', id });
      if (record.id !== id) throw Error('共同记录已更新');
      await local.post('groups', { op: 'append', record });
    }
    const [from, to] = a.has(id) ? [local, remote] : [remote, local];
    const { record } = await from.post('groups', { op: 'read', id });
    if (record.id !== id) throw Error('共同记录已更新');
    await to.post('groups', { op: 'append', record });
  }
}

async function runConcurrent<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let cursor = 0;
  const count = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: count }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      await worker(items[idx]);
    }
  }));
}

async function resources(local, remote, categories, bases, supportsObjects = false) {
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
    if (supportsObjects && source.object && target.object) {
      // Each object transfer commits independently. Install characters before dependent collections.
      for (const [key, item] of [...from].sort((a, b) => a[1].type.localeCompare(b[1].type))) {
        if (to.has(key)) {
          if (to.get(key).hash !== item.hash) throw Error('同版本资源内容不同，请核对 ' + item.id);
          bases[key] = item.hash;
          continue;
        }
        if (bases[key] === item.hash) continue;
        const plan = await source.post('resources', { op: 'plan', categories, hash: item.hash });
        const bySha = new Map<string, number>();
        for (const row of plan.items || []) bySha.set(row.sha256, row.bytes);
        const prep = await target.post('resources', {
          op: 'missing',
          categories,
          type: item.type,
          hash: item.hash,
          manifest: plan.manifest,
          files: plan.files,
          ...(plan.signature ? { signature: plan.signature } : {}),
        });
        const missing: string[] = prep.missing || [];
        await runConcurrent(missing, 4, async (sha) => {
          const bytes = bySha.get(sha);
          const data = await source.object(`hash=${encodeURIComponent(item.hash)}&sha=${encodeURIComponent(sha)}`, { method: 'GET' });
          if (data.status !== 200) throw Error('对象读取失败');
          const sent = await target.object(`id=${encodeURIComponent(prep.id)}&sha=${encodeURIComponent(sha)}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/octet-stream',
              ...(bytes !== undefined ? { 'Content-Length': String(bytes) } : {}),
            },
            body: data.body,
          });
          if (!sent.ok || !(await sent.json()).complete) throw Error('对象传输中断');
        });
        await target.post('resources', { op: 'commit-objects', categories, id: prep.id });
        bases[key] = item.hash;
      }
      return;
    }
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

// Check established snapshot baselines in bounded pages. A miss still uses
// the normal read/merge path with a fresh local revision before committing.
const revisionBatchSize = 32;
async function unchangedScopes(local, remote, scopes, bases) {
  const unchanged = new Set();
  const candidates = scopes.filter(scope => {
    const base = bases[binding(scope)];
    return base?.local && base.remote;
  });
  for (let i = 0; i < candidates.length; i += revisionBatchSize) {
    const page = candidates.slice(i, i + revisionBatchSize);
    if (page.length < 2) break;
    const checks = page.map(scope => ({ scope, revision: bases[binding(scope)].remote }));
    let result;
    try { result = await remote.post('revisions', { checks }); }
    catch { break; } // Keep verified pages and fall back to the normal per-scope path.
    if (!Array.isArray(result.matches) || result.matches.length !== page.length) continue;
    for (const [index, scope] of page.entries()) {
      if (result.matches[index] !== true) continue;
      try {
        const here = await local.post('revision', { scope });
        if (here.revision === bases[binding(scope)].local) unchanged.add(scope);
      } catch { /* Recheck this scope through snapshot to report its own error. */ }
    }
  }
  return unchanged;
}

async function reconcile(local, remote, peer, items, hello, choice, kinds?: Set<string>) {
  const enabled = peer.scopes.filter(kind => hello.scopes.includes(kind) && (!kinds || kinds.has(kind)));
  if (hello.activeCharacter) items = items.filter(item => item.characterId === hello.activeCharacter.id && item.version === hello.activeCharacter.version);
  else if (['iOS', 'Android'].includes(hello.platform)) items = [];
  const bases = peer.remote.bases, conflicts = [], issues = [];
  async function attempt(work) {
    try { await work(); } catch (error) { issues.push(error.message); }
  }
  const snapshots: { kind: string; characterId?: string; version?: string }[] = enabled.includes('model') ? [{ kind: 'model' }] : [];
  for (const { characterId, version } of items) {
    for (const kind of enabled) {
      const scope = { kind, characterId, version };
      if (kind === 'messages') await attempt(() => messages(local, remote, scope, bases, !!hello.capabilities?.includes('multiReply')));
      if (['care', 'preferences', 'worldbook', 'wardrobe', 'memories', 'events', 'summaries'].includes(kind)) {
        snapshots.push(scope);
      }
    }
  }
  const unchanged = hello.capabilities?.includes('revisions') && !choice
    ? await unchangedScopes(local, remote, snapshots, bases) : new Set();
  for (const scope of snapshots) {
    await attempt(async () => {
      if (!unchanged.has(scope)) await snapshot(local, remote, scope, bases, conflicts, choice);
      // Key-only edits leave the snapshot unchanged. Never exchange keys after a failed model write.
      if (scope.kind !== 'model' || !peer.automatic || !hello.automatic || hello.needsReview ||
          !hello.scopes.includes('credentials') || !hello.capabilities?.includes('modelKeysV1') ||
          conflicts.some(row => row.scope.kind === 'model')) return;
      try { await require('./model-keys.cjs').reconcile(local, remote); }
      catch { issues.push('模型配置尚未同步完成，稍后会自动重试'); }
    });
  }
  if (enabled.includes('groups')) await attempt(() => groups(local, remote));
  const files = enabled.filter(kind => kind === 'characters' || kind === 'collections');
  if (files.length) await attempt(() => resources(local, remote, files, bases, !!hello.capabilities?.includes('objects')));
  return { conflicts, issue: issues[0] };
}
module.exports = { preferredRoute, connectionIssue, certificate, client, connect, openSocket, reconcile, binding, mergeSnapshot, fieldHashes, revisionBatchSize };
