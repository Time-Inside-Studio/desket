const { randomBytes, randomInt, randomUUID, createHash, timingSafeEqual, X509Certificate } = require('node:crypto');
const { addresses, announce, formatEndpoint, ipv4Lan, local, routable, tailscale } = require('./pocket-discovery.cjs');
const { join } = require('node:path');
const { serve } = require('bun');
const { atomic, json } = require('./settings-files.cjs');
const { readPocketData, preparePocketWrite, prepareCredential } = require('./pocket-data.cjs');

const profileKinds = ['memories', 'events', 'summaries', 'care', 'wardrobe'] as const;
type Scope = { kind: (typeof profileKinds)[number] | 'model' | 'preferences' | 'worldbook' | 'credentials'; characterId?: string; version?: string };
const defaults = ['preferences', 'worldbook', 'model'];
const categories = [...defaults, ...profileKinds, 'groups', 'messages', 'characters', 'collections', 'credentials'];
type Hooks = {
  groups?: (input: object) => object;
  resources?: {
    handle(route: string, input: object, enabled: string[]): Promise<object>;
    handleFile?(request: Request, enabled: string[]): Promise<Response>;
    stop(): void;
  };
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
const maxStreamBytes = 513 * 1024 * 1024;
const digest = (value: string | Buffer): Buffer => createHash('sha256').update(value).digest();
const secret = (): string => randomBytes(32).toString('base64url');
const allowed = (value: string, hash?: string) => !!hash && /^[A-Za-z0-9_-]{43}$/.test(value) &&
  timingSafeEqual(digest(value), Buffer.from(hash, 'hex'));

function scopeOf(input: Scope): Scope {
  if (input?.kind === 'model') return { kind: 'model' };
  if ((input?.kind === 'preferences' || input?.kind === 'worldbook' || profileKinds.some(kind => kind === input?.kind)) &&
      typeof input.characterId === 'string' && input.characterId.length <= 120 && /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(input.characterId) &&
      typeof input.version === 'string' && /^[0-9A-Za-z.\-+]{1,80}$/.test(input.version)) {
    return { kind: input.kind, characterId: input.characterId, version: input.version };
  }
  throw Error('同步类别或角色标识无效');
}

function createPocketSync(settings: Repository, guard: (scope: Scope, writing: boolean) => void,
                          network: { addresses(): string[]; local(ip: string, hostname: string): boolean; port: number } = { addresses, local, port: 39761 }, hooks: Hooks = {}) {
  const file = join(settings.root, 'pocket-pairing.json');
  const optionsFile = join(settings.root, 'pocket-options.json');
  const saved = json(settings.root, optionsFile);
  let scopes = Array.isArray(saved?.scopes) ? categories.filter(kind => saved.scopes.includes(kind)) : [...defaults];
  let automatic = saved ? saved.automatic === true : !json(settings.root, file)?.sealed;
  let paused = saved?.paused === true;
  let needsReview = saved?.needsReview === true && !!json(settings.root, file)?.sealed;
  let phoneAddresses: string[] = saved?.phoneAddresses ?? [];
  let bound: string[] = [];
  let pin = '', fingerprint = '', attempts = 0;
  let retire: (() => void) | undefined;
  type Listener = { port: number; stop(force: boolean): Promise<void> };
  const listeners = new Map<string, Listener>();
  let refreshBindings: ((available: string[]) => void) | undefined;
  function persist(options = { scopes, automatic, needsReview }) {
    atomic(settings.root, optionsFile, { ...options, paused, phoneAddresses, desktopAddresses: bound });
  }
  let listener: Listener | undefined;
  let identity: Identity | undefined;
  let invite = '', inviteHash = '', address = '', message = '', expiresAt = 0;
  let pairingPhase: 'connecting' | 'connected' | undefined;
  let phaseUntil = 0;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let pending: Pending | undefined;
  let outcome: { id: string; state: 'applied' | 'rejected' } | undefined;
  let generation = 0;
  let cursor = randomUUID();
  let wake: (() => void) | undefined;

  function changed(kind?: string) {
    if (kind && !scopes.includes(kind)) return;
    cursor = randomUUID();
    wake?.();
  }

  function waitForChange(previous: unknown, signal: AbortSignal) {
    if (typeof previous !== 'string') throw Error('请重新连接电脑');
    if (previous !== cursor || signal.aborted) return { cursor };
    wake?.();
    return new Promise<{ cursor: string }>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        if (wake === finish) wake = undefined;
        resolve({ cursor });
      };
      const timer = setTimeout(finish, 90_000);
      wake = finish;
      signal.addEventListener('abort', finish, { once: true });
    });
  }

  function stop() {
    generation++;
    changed();
    clearTimeout(timeout);
    retire?.();
    retire = undefined;
    hooks.resources?.stop();
    refreshBindings = undefined;
    for (const server of listeners.values()) void server.stop(true);
    listeners.clear();
    bound = [];
    pin = fingerprint = '';
    listener = undefined;
    invite = inviteHash = address = message = '';
    pairingPhase = undefined;
    expiresAt = 0;
    pending = outcome = identity = undefined;
  }

  function boundEndpoints(): string[] {
    return bound.map(ip => formatEndpoint(ip, listeners.get(ip)!.port));
  }

  function mergePhoneAddresses(raw: unknown) {
    if (!Array.isArray(raw)) return;
    const next = [...new Set(raw.filter(ip => typeof ip === 'string' && routable(ip)))].slice(0, 24);
    if (next.join() !== phoneAddresses.join()) { phoneAddresses = next; persist(); }
  }

  function status() {
    if (listener && expiresAt && Date.now() >= expiresAt) stop();
    if (refreshBindings) refreshBindings(network.addresses());
    const paired = !!json(settings.root, file)?.sealed;
    const available = listener ? bound : network.addresses();
    return { addresses: available, endpoints: listener ? boundEndpoints() : [], tailscale: available.filter(tailscale), running: !!listener, paired, needsReview, message, scopes, automatic, fingerprint, pin: pin || undefined,
      ...(listener ? { address, port: listener.port, expiresAt, invite: invite || undefined,
        pairingPhase: invite ? 'waiting' : Date.now() < phaseUntil ? pairingPhase : undefined } : {}),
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
    expiresAt = identity?.deviceHash && automatic && !needsReview ? 0 : Date.now() + lifetime;
    if (expiresAt) timeout = setTimeout(stop, lifetime);
  }

  async function handle(route: string, input: Record<string, unknown>, token: string) {
    if (!identity || !listener || (expiresAt && Date.now() >= expiresAt)) return { error: '会话已结束' };
    if (route === 'pair' || route === 'pin') {
      if (!invite || identity.deviceHash || !(route === 'pin' ? pin && token === pin : allowed(token, inviteHash))) {
        return { error: '邀请无效或已使用' };
      }
      mergePhoneAddresses(input.addresses);
      const device = secret();
      const next = { ...identity, deviceHash: digest(device).toString('hex') };
      let sealed: string;
      try {
        sealed = settings.safe.encryptString(JSON.stringify(next)).toString('base64');
      } catch (failure) {
        console.error('[pocket-sync] safeStorage encrypt failed:', failure);
        const raw = failure instanceof Error ? failure.message : String(failure);
        const code = /\((-?\d+)\)/.exec(raw)?.[1];
        const hint = raw.includes('macOS Keychain')
          ? `电脑钥匙串访问失败${code ? ` (${code})` : ''}，请允许桌面端访问钥匙串或在「钥匙串访问」中移除旧的 Desket Go Safe Storage 条目后重试`
          : '电脑凭据保护服务写入失败，请检查系统凭据权限后重试';
        throw Error(hint);
      }
      persist({ scopes, automatic, needsReview: true });
      atomic(settings.root, file, { sealed });
      needsReview = true;
      identity = next;
      invite = inviteHash = pin = '';
      pairingPhase = 'connecting';
      phaseUntil = Date.now() + 15_000;
      updateExpiry();
      message = '手机已连接，请确认同步范围。';
      return { token: device, addresses: boundEndpoints() };
    }
    if (!allowed(token, identity.deviceHash)) return { error: '设备授权已失效，请重新配对' };
    if (route === 'hello') {
      mergePhoneAddresses(input.addresses);
      if (pairingPhase === 'connecting') {
        pairingPhase = 'connected';
        phaseUntil = Date.now() + 8_000;
      }
      return { addresses: boundEndpoints(), scopes: needsReview ? [] : scopes, automatic: !needsReview && automatic, needsReview, cursor };
    }
    if (needsReview) return { error: '请先在电脑确认同步范围' };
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
    if (route === 'groups') {
      if (!scopes.includes('groups') || !hooks.groups) throw Error('请先开启多人文字记录同步');
      if (input.op === 'append' && (!automatic || pending)) throw Error('电脑已暂停自动接收');
      return hooks.groups(input);
    }
    if (route === 'messages') {
      if (!scopes.includes('messages')) throw Error('请在电脑开启对话记录同步');
      if (input.op === 'care' && !automatic) return { handled: false };
      if (input.op === 'append' && (!automatic || pending)) throw Error('电脑已暂停自动接收，请在电脑开启自动同步并处理待确认事项');
      return require('./pocket-messages.cjs').syncMessages(settings, input);
    }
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
      if (input.knownRevision === revision) return { revision, unchanged: true };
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

  async function start(host: string, background = false) {
    const initial = network.addresses();
    const chosen = host || initial[0] || '';
    if (listener || !initial.includes(chosen)) throw Error('请先关闭当前同步，选择有效的局域网或 Tailscale 地址');
    const current = ++generation;
    const credentials = await loadIdentity();
    if (generation !== current) throw Error('同步已关闭');
    fingerprint = digest(new X509Certificate(credentials.cert).raw).toString('base64url');
    const respond = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
    const readBoundedJson = async (request: Request): Promise<unknown> => {
      const len = request.headers.get('content-length');
      if (len && Number(len) > maxBytes) throw Error('请求过大');
      const body = request.body;
      let rawText: string;
      if (body) {
        const reader = body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
              await reader.cancel().catch(() => {});
              throw Error('请求过大');
            }
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }
        rawText = Buffer.concat(chunks, total).toString('utf8');
      } else {
        const buf = await request.arrayBuffer();
        if (buf.byteLength > maxBytes) throw Error('请求过大');
        rawText = Buffer.from(buf).toString('utf8');
      }
      if (!rawText) throw Error('请求为空');
      return JSON.parse(rawText);
    };
    const bind = (hostname: string) => serve({
      hostname, port: network.port, tls: { cert: credentials.cert, key: credentials.key },
      development: false, maxRequestBodySize: maxStreamBytes, idleTimeout: 10,
      async fetch(request, server) {
        const pathname = new URL(request.url).pathname;
        const auth = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43}|\d{8})$/)?.[1];
        if (!auth || current !== generation ||
            !network.local(server.requestIP(request)?.address ?? '', hostname) ||
            request.headers.has('origin')) {
          return respond({ error: '无效的设备请求' }, 403);
        }
        if (pathname === '/desket/v1/resources/file') {
          if (!['GET', 'HEAD', 'PUT'].includes(request.method) || !allowed(auth, identity?.deviceHash)) {
            return respond({ error: '设备未获授权' }, 403);
          }
          if (!identity || !listener || (expiresAt && Date.now() >= expiresAt)) {
            return respond({ error: '会话已结束' }, 400);
          }
          if (needsReview) return respond({ error: '请先在电脑确认同步范围' }, 400);
          if (settings.busy) return respond({ error: '电脑正在处理设置，请稍后重试' }, 400);
          if (!hooks.resources?.handleFile || !scopes.some(kind => kind === 'characters' || kind === 'collections')) {
            return respond({ error: '请在电脑启用资源同步' }, 400);
          }
          server.timeout(request, 600);
          try {
            return await hooks.resources.handleFile(request, scopes);
          } catch (failure) {
            const detail = failure instanceof Error && /^[\u4e00-\u9fff]/.test(failure.message) ? failure.message : '资源传输失败';
            return respond({ error: detail.slice(0, 180) }, 400);
          }
        }
        const route = /^\/desket\/v1\/(pair|pin|hello|changes|read|revision|push|apply|status|cancel|resources|credentials|groups|messages)$/.exec(pathname)?.[1];
        if (!route || request.method !== 'POST' || request.headers.get('content-type') !== 'application/json') {
          return respond({ error: '无效的设备请求' }, 403);
        }
        if (route === 'pin') {
          if (tailscale(hostname) || hostname.includes(':')) return respond({ error: 'Tailscale 或 IPv6 配对请使用扫码或完整邀请' }, 403);
          if (!pin || auth !== pin) {
            if (pin && ++attempts >= 5) { pin = ''; message = '临时码已暂停，请扫码或重新开启配对'; }
            return respond({ error: '临时码无效' }, 403);
          }
        } else if (!allowed(auth, route === 'pair' ? inviteHash : identity?.deviceHash)) return respond({ error: '设备未获授权' }, 403);
        try {
          const input = await readBoundedJson(request);
          if (current !== generation || !input || typeof input !== 'object' || Array.isArray(input)) throw Error();
          if (route === 'changes') {
            server.timeout(request, 100);
            return respond(await waitForChange((input as Record<string, unknown>).cursor, request.signal));
          }
          return respond(await handle(route, input as Record<string, unknown>, auth));
        } catch (failure) {
          const isChinese = failure instanceof Error && /^[\u4e00-\u9fff]/.test(failure.message);
          if (!isChinese) console.error('[pocket-sync]', route, failure);
          const detail = isChinese ? failure.message : '同步数据校验失败';
          return respond({ error: detail.slice(0, 180) }, 400);
        }
      },
    });
    const available = network.addresses();
    if (!available.includes(chosen)) throw Error('网络地址已变化，请刷新');
    try { listeners.set(chosen, bind(chosen)); } catch (failure) {
      if (!background && available.length === 1) throw failure;
    }
    function updateBindings(next: string[]) {
      for (const [ip, server] of listeners) {
        if (next.includes(ip)) continue;
        listeners.delete(ip);
        void server.stop(true);
      }
      for (const ip of next) {
        if (listeners.has(ip)) continue;
        try { listeners.set(ip, bind(ip)); } catch {}
      }
      const active = [...listeners.keys()];
      if (!active.length) { stop(); return; }
      if (active.join() === bound.join()) return;
      bound = active;
      address = bound[0];
      listener = listeners.get(address)!;
      if (invite) invite = invite.replace(/^[^#]+/, formatEndpoint(address, listener.port));
      retire?.();
      const broadcast = bound.filter(ipv4Lan);
      retire = broadcast.length ? announce(broadcast, fingerprint) : undefined;
      if (identity) { persist(); changed(); }
    }
    refreshBindings = updateBindings;
    updateBindings(available);
    if (!listener) throw Error('同步地址暂时不可用');
    identity = credentials;
    if (!credentials.deviceHash) {
      const code = secret();
      attempts = 0;
      pin = String(randomInt(100_000_000)).padStart(8, '0');
      inviteHash = digest(code).toString('hex');
      invite = `${formatEndpoint(address, listener.port)}#${fingerprint}.${code}`;
    }
    updateExpiry();
    paused = false;
    persist();
    message = needsReview ? '请确认同步范围' : credentials.deviceHash ? '已向配对手机开放同步' : '等待手机配对';
  }

  async function resume() {
    if (refreshBindings) { refreshBindings(network.addresses()); return; }
    if (paused || needsReview || !automatic || !json(settings.root, file)?.sealed) return;
    const available = network.addresses();
    if (available.length) await start(available[0], true);
  }

  async function command(name: string, input: { address?: string; id?: string; scopes?: string[]; automatic?: boolean }) {
    if (listener && expiresAt && Date.now() >= expiresAt) stop();
    switch (name) {
      case 'pocket-status': break;
      case 'pocket-start': await start(input.address ?? ''); break;
      case 'pocket-options': {
        if (!Array.isArray(input.scopes) || typeof input.automatic !== 'boolean') throw Error('同步设置无效');
        const next = categories.filter(kind => input.scopes!.includes(kind));
        persist({ scopes: next, automatic: input.automatic, needsReview: false });
        scopes = next;
        automatic = input.automatic;
        needsReview = false;
        pairingPhase = undefined;
        message = '同步设置已保存';
        if (pending && !scopes.includes(pending.scope.kind)) pending = undefined;
        hooks.resources?.stop();
        if (listener && identity?.deviceHash) updateExpiry();
        changed();
        break;
      }
      case 'pocket-stop': stop(); paused = true; persist(); message = '已关闭同步'; break;
      case 'pocket-forget':
        stop();
        atomic(settings.root, file, { sealed: null });
        require('node:fs').rmSync(file + '.bak', { force: true });
        phoneAddresses = [];
        needsReview = false;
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
        changed();
        message = approve ? '已接收手机上的变更' : '已拒绝本次写入';
        pending = undefined;
        break;
      }
      default: throw Error('未知同步命令');
    }
    return status();
  }
  return { command, stop, resume, changed };
}

module.exports = { createPocketSync };
