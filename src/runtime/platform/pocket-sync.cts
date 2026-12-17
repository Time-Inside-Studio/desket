const { randomBytes, randomInt, randomUUID, createHash, timingSafeEqual, X509Certificate } = require('node:crypto');
const { networkInterfaces } = require('node:os');
const { join } = require('node:path');
const { serve } = require('bun');
const { atomic, json } = require('./settings-files.cjs');
const { readPocketData, preparePocketWrite, prepareCredential } = require('./pocket-data.cjs');

type Scope = { kind: 'model' | 'preferences' | 'worldbook' | 'credentials'; characterId?: string; version?: string };
const defaults = ['preferences', 'worldbook', 'model'];
const categories = [...defaults, 'characters', 'collections', 'credentials'];
type Hooks = {
  resources?: { handle(route: string, input: object, enabled: string[]): Promise<object>; stop(): void };
  write?: (apply: () => void, scope: Scope) => Promise<void>;
};
type Identity = { key: string; cert: string; deviceHash?: string };
type Pending = { id: string; scope: Scope; summary: string; apply(): void };
type Repository = {
  root: string;
  safe: { isEncryptionAvailable(): boolean; encryptString(value: string): Buffer; decryptString(value: Buffer): string };
  busy: boolean;
};

const lifetime = 15 * 60_000;
const maxBytes = 2 * 1024 * 1024;
const digest = (value: string | Buffer): Buffer => createHash('sha256').update(value).digest();
const secret = (): string => randomBytes(32).toString('base64url');
const allowed = (value: string, hash?: string) => !!hash && /^[A-Za-z0-9_-]{43}$/.test(value) &&
  timingSafeEqual(digest(value), Buffer.from(hash, 'hex'));
const local = (ip: string) => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
function addresses(): string[] {
  return (Object.values(networkInterfaces()).flat() as import('node:os').NetworkInterfaceInfo[])
    .filter(item => item?.family === 'IPv4' && !item.internal && local(item.address)).map(item => item.address);
}

function scopeOf(input: Scope): Scope {
  if (input?.kind === 'model') return { kind: 'model' };
  if ((input?.kind === 'preferences' || input?.kind === 'worldbook') &&
      typeof input.characterId === 'string' && input.characterId.length <= 120 && /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(input.characterId) &&
      typeof input.version === 'string' && /^[0-9A-Za-z.\-+]{1,80}$/.test(input.version)) {
    return { kind: input.kind, characterId: input.characterId, version: input.version };
  }
  throw Error('同步类别或角色标识无效');
}

function createPocketSync(settings: Repository, guard: (scope: Scope, writing: boolean) => void,
                          network = { addresses, local, port: 39761 }, hooks: Hooks = {}) {
  const file = join(settings.root, 'pocket-pairing.json');
  const optionsFile = join(settings.root, 'pocket-options.json');
  const saved = json(settings.root, optionsFile);
  let scopes = Array.isArray(saved?.scopes) ? categories.filter(kind => saved.scopes.includes(kind)) : [...defaults];
  let automatic = saved ? saved.automatic === true : !json(settings.root, file)?.sealed;
  let paused = saved?.paused === true;
  let phoneAddresses: string[] = saved?.phoneAddresses ?? [];
  let bound: string[] = [];
  let pin = '', fingerprint = '', attempts = 0;
  let retire: (() => void) | undefined;
  const extras: { stop(force: boolean): Promise<void> }[] = [];
  function persist() {
    atomic(settings.root, optionsFile, { scopes, automatic, paused, phoneAddresses, desktopAddresses: bound });
  }
  let listener: { port: number; stop(force: boolean): Promise<void> } | undefined;
  let identity: Identity | undefined;
  let invite = '', inviteHash = '', address = '', message = '', expiresAt = 0;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let pending: Pending | undefined;
  let outcome: { id: string; state: 'applied' | 'rejected' } | undefined;
  let generation = 0;

  function stop() {
    generation++;
    clearTimeout(timeout);
    retire?.();
    retire = undefined;
    hooks.resources?.stop();
    for (const server of extras.splice(0)) void server.stop(true);
    bound = [];
    pin = fingerprint = '';
    void listener?.stop(true);
    listener = undefined;
    invite = inviteHash = address = message = '';
    expiresAt = 0;
    pending = outcome = identity = undefined;
  }

  function status() {
    if (listener && expiresAt && Date.now() >= expiresAt) stop();
    const paired = !!json(settings.root, file)?.sealed;
    return { addresses: network.addresses(), running: !!listener, paired, message, scopes, automatic, fingerprint, pin: pin || undefined,
      ...(listener ? { address, port: listener.port, expiresAt, invite: invite || undefined } : {}),
      ...(pending ? { pending: { id: pending.id, summary: pending.summary } } : {}) };
  }

  async function loadIdentity(): Promise<Identity> {
    if (!settings.safe?.isEncryptionAvailable()) throw Error('配对需要本机凭据保护服务');
    const sealed = json(settings.root, file)?.sealed;
    if (sealed) {
      try {
        const stored = JSON.parse(settings.safe.decryptString(Buffer.from(sealed, 'base64')));
        if (!/^[a-f0-9]{64}$/.test(stored.deviceHash) || !stored.key || !stored.cert) throw Error();
        return stored;
      } catch { throw Error('本机配对凭据读取失败，请解除配对后重新连接'); }
    }
    const generated = await require('selfsigned').generate([{ name: 'commonName', value: 'Desket Pocket' }], {
      keyType: 'ec', curve: 'P-256', algorithm: 'sha256', notBeforeDate: new Date(Date.now() - 86400_000),
      notAfterDate: new Date(Date.now() + 5 * 365 * 86400_000),
      extensions: [{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true },
        { name: 'extKeyUsage', serverAuth: true }],
    });
    return { cert: generated.cert, key: generated.private };
  }

  function updateExpiry() {
    clearTimeout(timeout);
    expiresAt = identity?.deviceHash && automatic ? 0 : Date.now() + lifetime;
    if (expiresAt) timeout = setTimeout(stop, lifetime);
  }

  async function handle(route: string, input: Record<string, unknown>, token: string) {
    if (!identity || !listener || (expiresAt && Date.now() >= expiresAt)) return { error: '会话已结束' };
    if (route === 'pair' || route === 'pin') {
      if (!invite || identity.deviceHash || !(route === 'pin' ? pin && token === pin : allowed(token, inviteHash))) {
        return { error: '邀请无效或已使用' };
      }
      const device = secret();
      const next = { ...identity, deviceHash: digest(device).toString('hex') };
      const sealed = settings.safe.encryptString(JSON.stringify(next)).toString('base64');
      atomic(settings.root, file, { sealed });
      identity = next;
      invite = inviteHash = pin = '';
      updateExpiry();
      message = automatic ? '手机已配对，后台同步已开启' : '手机已配对，可在手机上选择同步内容';
      return { token: device };
    }
    if (!allowed(token, identity.deviceHash)) return { error: '设备授权已失效，请重新配对' };
    if (route === 'hello') {
      if (Array.isArray(input.addresses)) {
        const next = [...new Set(input.addresses.filter(ip => typeof ip === 'string' && local(ip) && require('node:net').isIPv4(ip)))].slice(0, 16);
        if (next.join() !== phoneAddresses.join()) { phoneAddresses = next; persist(); }
      }
      return { addresses: bound.map(ip => `${ip}:${listener!.port}`), scopes, automatic };
    }
    if (route === 'status' || route === 'cancel') {
      if (pending && pending.id === input.id) {
        if (route === 'status') return { state: 'pending' };
        outcome = { id: pending.id, state: 'rejected' };
        message = '手机已取消发送';
        pending = undefined;
      }
      return { state: outcome && input.id === outcome.id ? outcome.state : 'unknown' };
    }
    if (settings.busy) return { error: '电脑正在处理设置，请稍后重试' };
    if (route === 'resources') {
      if (!hooks.resources || !scopes.some(kind => kind === 'characters' || kind === 'collections')) throw Error('请在电脑启用资源同步');
      return hooks.resources.handle(route, input, scopes);
    }
    if (route === 'credentials') {
      if (!scopes.includes('credentials') || pending) throw Error('请在电脑开启凭据同步并处理待确认事项');
      pending = { id: randomUUID(), scope: { kind: 'credentials' }, ...prepareCredential(settings, input) };
      message = '请核对模型地址，确认替换本机连接密钥';
      return { id: pending.id };
    }
    const scope = scopeOf(input.scope as Scope);
    if (!scopes.includes(scope.kind)) throw Error('电脑已关闭该类别的同步');
    guard(scope, false);
    if (route === 'read' || route === 'revision') {
      const { revision, value } = readPocketData(settings, scope);
      return route === 'read' ? { revision, value } : { revision };
    }
    if (pending) return { error: '电脑还有一项待确认的写入，请先处理' };
    if (typeof input.revision !== 'string' || !input.revision) return { error: '请重新获取电脑数据版本' };
    const prepared = preparePocketWrite(settings, scope, input.value, input.revision);
    if (route === 'apply') {
      const current = generation;
      const apply = () => {
        if (current !== generation || !automatic || !scopes.includes(scope.kind) || pending) throw Error('电脑已暂停自动写入');
        guard(scope, !hooks.write);
        prepared.apply();
      };
      if (hooks.write) await hooks.write(apply, scope); else apply();
      message = '已自动接收手机上的变更';
      return { state: 'applied' };
    }
    pending = { id: randomUUID(), scope, summary: prepared.summary, apply: prepared.apply };
    message = '来自手机的变更等待确认。写入前请先停止电脑上的角色。';
    return { id: pending.id };
  }

  async function start(host: string) {
    if (listener || !network.addresses().includes(host)) throw Error('请先关闭当前同步，选择有效的局域网地址');
    const current = ++generation;
    const credentials = await loadIdentity();
    if (generation !== current) throw Error('同步已关闭');
    fingerprint = digest(new X509Certificate(credentials.cert).raw).toString('base64url');
    const respond = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
    const bind = (hostname: string) => serve({
      hostname, port: network.port, tls: { cert: credentials.cert, key: credentials.key },
      development: false, maxRequestBodySize: maxBytes, idleTimeout: 10,
      async fetch(request, server) {
        const route = /^\/desket\/v1\/(pair|pin|hello|read|revision|push|apply|status|cancel|resources|credentials)$/.exec(new URL(request.url).pathname)?.[1];
        const auth = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43}|\d{8})$/)?.[1];
        if (!route || !auth || current !== generation ||
            request.method !== 'POST' || !network.local(server.requestIP(request)?.address ?? '') ||
            request.headers.has('origin') || request.headers.get('content-type') !== 'application/json') {
          return respond({ error: '无效的设备请求' }, 403);
        }
        if (route === 'pin') {
          if (!pin || auth !== pin) {
            if (pin && ++attempts >= 5) { pin = ''; message = '临时码已暂停，请扫码或重新开启配对'; }
            return respond({ error: '临时码无效' }, 403);
          }
        } else if (!allowed(auth, route === 'pair' ? inviteHash : identity?.deviceHash)) return respond({ error: '设备未获授权' }, 403);
        try {
          const input = await request.json();
          if (current !== generation || !input || typeof input !== 'object' || Array.isArray(input)) throw Error();
          return respond(await handle(route, input as Record<string, unknown>, auth));
        } catch (failure) {
          const detail = failure instanceof Error && /^[\u4e00-\u9fff]/.test(failure.message) ? failure.message : '同步数据校验失败';
          return respond({ error: detail.slice(0, 180) }, 400);
        }
      },
    });
    listener = bind(host);
    bound = [host];
    if (network.port === 39761) {
      for (const ip of new Set(network.addresses())) {
        if (ip === host) continue;
        try { extras.push(bind(ip)); bound.push(ip); } catch {}
      }
      retire = require('./pocket-discovery.cjs').announce(bound, fingerprint);
    }
    address = host;
    identity = credentials;
    if (!credentials.deviceHash) {
      const code = secret();
      attempts = 0;
      pin = String(randomInt(100_000_000)).padStart(8, '0');
      inviteHash = digest(code).toString('hex');
      invite = `${address}:${listener.port}#${fingerprint}.${code}`;
    }
    updateExpiry();
    paused = false;
    persist();
    message = credentials.deviceHash ? '已向配对手机开放同步' : '等待手机配对';
  }

  async function resume() {
    if (paused || !automatic || !json(settings.root, file)?.sealed) return;
    const available = network.addresses();
    if (listener && bound.every(ip => available.includes(ip)) && available.every(ip => bound.includes(ip))) return;
    if (listener) stop();
    if (available.length) await start(available[0]);
  }

  async function command(name: string, input: { address?: string; id?: string; scopes?: string[]; automatic?: boolean }) {
    if (listener && expiresAt && Date.now() >= expiresAt) stop();
    switch (name) {
      case 'pocket-status': break;
      case 'pocket-start': await start(input.address ?? ''); break;
      case 'pocket-options': {
        if (!Array.isArray(input.scopes) || typeof input.automatic !== 'boolean') throw Error('同步设置无效');
        scopes = categories.filter(kind => input.scopes!.includes(kind));
        automatic = input.automatic;
        if (pending && !scopes.includes(pending.scope.kind)) pending = undefined;
        hooks.resources?.stop();
        if (listener && identity?.deviceHash) updateExpiry();
        persist();
        break;
      }
      case 'pocket-stop': stop(); paused = true; persist(); message = '已关闭同步'; break;
      case 'pocket-forget':
        stop();
        atomic(settings.root, file, { sealed: null });
        require('node:fs').rmSync(file + '.bak', { force: true });
        phoneAddresses = [];
        scopes = [...defaults];
        automatic = true;
        persist();
        message = '本机已解除配对';
        break;
      case 'pocket-approve':
      case 'pocket-reject': {
        if (!pending || pending.id !== input.id) throw Error('待确认的内容已更新，请刷新状态');
        const approve = name === 'pocket-approve';
        if (approve) {
          guard(pending.scope, true);
          pending.apply();
        }
        outcome = { id: pending.id, state: approve ? 'applied' : 'rejected' };
        message = approve ? '已接收手机上的变更' : '已拒绝本次写入';
        pending = undefined;
        break;
      }
      default: throw Error('未知同步命令');
    }
    return status();
  }
  return { command, stop, resume };
}

module.exports = { createPocketSync };
