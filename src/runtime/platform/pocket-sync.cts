const { randomBytes, randomInt, randomUUID, createHash, timingSafeEqual, X509Certificate } = require('node:crypto');
const { addresses, announce, discover, formatEndpoint, ipv4Lan, local, routable, tailscale } = require('./pocket-discovery.cjs');
const { join } = require('node:path');
const { serve } = require('bun');
const { atomic, json } = require('./settings-files.cjs');
const { readPocketData, preparePocketWrite, prepareCredential } = require('./pocket-data.cjs');

const desktop = require('./pocket-client.cjs');
const profileKinds = ['memories', 'events', 'summaries', 'care', 'wardrobe'] as const;
type Scope = { kind: (typeof profileKinds)[number] | 'model' | 'preferences' | 'worldbook' | 'credentials'; characterId?: string; version?: string };
const defaults = ['preferences', 'worldbook', 'model'];
const categories = [...defaults, ...profileKinds, 'groups', 'messages', 'characters', 'collections', 'credentials'];
type Hooks = {
  groups?: (input: object) => object;
  resources?: {
    handle(route: string, input: object, enabled: string[], peerId: string): Promise<object>;
    handleFile?(request: Request, enabled: string[], peerId: string): Promise<Response>;
    stop(peerId?: string): void;
  };
  write?: (apply: () => void, scope: Scope) => Promise<void>;
};
type Peer = {
  id: string; deviceHash: string; label: string; phoneAddresses: string[];
  remote?: { endpoint: string; cert: string; fingerprint: string; token: string; bases: Record<string, unknown> };
  scopes: string[]; automatic: boolean; needsReview: boolean;
};
type Identity = { key: string; cert: string; peers: Peer[]; selected: string; group: boolean };
type Pending = { owner: string; id: string; scope: Scope; summary: string; apply(): void };
type Repository = {
  root: string;
  library: { view(): { items: object[] } };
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
  let directory: Identity | undefined;
  const selected = () => directory?.peers.find(peer => peer.id === directory?.selected);
  const enabled = (peer: Peer) => !!identity && (identity.group || peer.id === identity.selected) && identity.peers.includes(peer);
  function authenticate(token: string) {
    return identity?.peers.find(peer => !peer.remote && enabled(peer) && allowed(token, peer.deviceHash));
  }
  const localOptions = () => ({ scopes, automatic });
  function selectOptions(peer?: Peer) {
    scopes = peer?.scopes ?? [...defaults];
    automatic = peer?.automatic ?? true;
    needsReview = peer?.needsReview ?? false;
    phoneAddresses = peer?.phoneAddresses ?? [];
  }
  function saveDirectory(next: Identity) {
    const sealed = settings.safe.encryptString(JSON.stringify(next)).toString('base64');
    atomic(settings.root, file, { sealed });
    for (const old of directory?.peers ?? []) {
      if (!next.peers.includes(old) || (!next.group && next.selected !== old.id && enabled(old))) invalidate(old.id);
    }
    directory = next;
    if (listener) identity = next;
    selectOptions(selected());
    persist();
  }
  let bound: string[] = [];
  let pin = '', fingerprint = '', attempts = 0;
  let retire: (() => void) | undefined;
  let stopDiscovery: (() => void) | undefined;
  const nearby = new Map<string, string>();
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
  const requests = new Map<string, Pending>();
  const outcomes = new Map<string, { id: string; state: 'applied' | 'rejected' }>();
  let generation = 0;
  let cursor = randomUUID();
  let inviteTimer: ReturnType<typeof setTimeout> | undefined;
  const waiting = new Map<string, Set<() => void>>();
  const revisions = new Map<string, string>();
  const lastChange = new Map<string, { previous: string; kind: string }>();
  const epochs = new Map<string, number>();
  function invalidate(id: string) {
    epochs.set(id, (epochs.get(id) ?? 0) + 1);
    cancelJob(id);
    hooks.resources?.stop(id);
    for (const [key, turn] of turns) if (turn.owner.id === id) turns.delete(key);
    waiting.get(id)?.forEach(finish => finish());
  }
  const revision = (id: string) => revisions.get(id) ?? cursor;

  type Turn = { owner: Peer; turnId: string; until: number };
  const turns = new Map<string, Turn>();
  const turnKey = (scope, id) => JSON.stringify([scope?.characterId, scope?.version, id]);
  function activeTurn(key: string) {
    const turn = turns.get(key);
    if (turn && turn.until > Date.now() && enabled(turn.owner)) return turn;
    turns.delete(key);
  }
  function checkTurn(characterId: string, version: string, id: string) {
    if (activeTurn(turnKey({ characterId, version }, id))) throw Error('另一台设备正在回复，请稍后发送');
  }
  async function reserveTurn(characterId: string, version: string, id: string) {
    const scope = { kind: 'messages', characterId, version };
    const grants = [];
    async function finish(rows?) {
      await Promise.allSettled(grants.map(async ({ remote, body, peer }) => {
        try {
          if (!rows || !enabled(peer)) return;
          const { syncMessages } = require('./pocket-messages.cjs');
          const index = await syncMessages(settings, { scope, op: 'index' });
          const revision = index.sessions.find(item => item.id === id)?.revision;
          const page = await syncMessages(settings, { scope, op: 'read', revision, id, offset: 0, known: [] });
          if (!page.info || !rows.every(row => page.ids.includes(row.id))) return;
          const receipt = await remote.post('messages', { ...body, op: 'append', info: page.info,
            rows: rows.map(({ id, role, text, time }) => ({ id, role, text, time })) });
          const key = desktop.binding(scope, id);
          const previous = peer.remote.bases[key];
          if (enabled(peer) && (previous?.remote ?? '') === body.revision) {
            const known = new Set([...(previous?.ids ?? []), ...rows.map(row => row.id)]);
            const ids = page.ids.filter(id => known.has(id));
            peer.remote.bases[key] = { local: ids.length === page.ids.length ? revision : '', remote: receipt.revision, ids };
            saveDirectory(identity!);
          }
        } finally {
          await remote.post('messages', { ...body, op: 'release' }).catch(() => {});
          schedule(peer);
        }
      }));
    }
    try {
      for (const peer of identity?.peers ?? []) {
        const job = jobs.get(peer.id);
        if (!job?.turns || !peer.remote || !enabled(peer) || !peer.automatic || !peer.scopes.includes('messages')) continue;
        const base = peer.remote.bases[desktop.binding(scope, id)] as { remote: string } | undefined;
        const body = { scope, op: 'reserve', id, revision: base?.remote ?? '', turnId: randomUUID() };
        const remote = desktop.client(peer.remote, job.controller.signal);
        let result;
        try {
          result = await remote.post('messages', body);
        } catch (error) {
          if (error.name !== 'TimeoutError' && !['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'ConnectionRefused', 'FailedToOpenSocket', 'SocketClosed'].includes(error.code)) throw error;
          job.turns = false;
          schedule(peer, 5000);
          continue;
        }
        if (result.turnId !== body.turnId) throw Error('请重新同步会话');
        grants.push({ peer, remote, body });
      }
      return finish;
    } catch (error) {
      await finish();
      throw error;
    }
  }
  type Job = { turns?: boolean; controller: AbortController; watch?: AbortController; timer?: ReturnType<typeof setTimeout>; running?: boolean; dirty?: boolean; failures: number };
  const jobs = new Map<string, Job>();
  const reports = new Map<string, { issue?: string; conflicts: object[] }>();
  function cancelJob(id: string) {
    const job = jobs.get(id);
    job?.watch?.abort();
    job?.controller.abort();
    clearTimeout(job?.timer);
    jobs.delete(id);
  }
  function schedule(peer: Peer, delay = 100) {
    if (!peer.remote || !peer.automatic || peer.needsReview || !enabled(peer)) { cancelJob(peer.id); return; }
    const job: Job = jobs.get(peer.id) ?? { controller: new AbortController(), failures: 0 };
    jobs.set(peer.id, job);
    if (job.running) { job.dirty = true; return; }
    job.watch?.abort();
    clearTimeout(job.timer);
    job.timer = setTimeout(() => void exchange(peer, job), delay);
    job.timer.unref?.();
  }
  async function exchange(peer: Peer, job: Job, choice?: object) {
    const signal = job.controller.signal;
    const verify = () => {
      signal.throwIfAborted();
      if (!enabled(peer) || peer.needsReview) throw Error('设备授权已变化');
    };
    job.running = true;
    job.dirty = false;
    try {
      verify();
      const remote = desktop.client(peer.remote, signal);
      const hello = await remote.post('hello', { platform: 'PC' });
      if (hello.needsReview || !hello.automatic) throw Error('请在对方设备确认同步范围并开启自动接收');
      job.turns = hello.capabilities?.includes('turns') && hello.scopes.includes('messages');
      const local = {
        async post(route, data) {
          verify();
          const result = await handle(route, data, '', peer);
          if (result.error) throw Error(result.error);
          return result;
        },
        file(id, options) {
          verify();
          const request = new Request('https://localhost/desket/v1/resources/file?id=' + encodeURIComponent(id), options);
          return hooks.resources!.handleFile!(request, peer.scopes, peer.id);
        },
      };
      const previousBases = JSON.stringify(peer.remote.bases);
      const report = await desktop.reconcile(local, remote, peer, settings.library.view().items, hello, choice);
      verify();
      reports.set(peer.id, report);
      if (previousBases !== JSON.stringify(peer.remote.bases)) saveDirectory(identity!);
      if (report.issue) throw Error(report.issue);
      job.failures = 0;
      message = peer.label + (report.conflicts.length ? ' 有待确认的变更' : ' 已同步');
      if (hello.cursor && !job.dirty && peer.automatic) {
        job.running = false;
        const watch = new AbortController();
        job.watch = watch;
        const subscription = desktop.client(peer.remote, watch.signal);
        const refreshAt = Date.now() + 300000;
        try {
          while (!watch.signal.aborted) {
            const start = Date.now();
            const event = await subscription.post('changes', { cursor: hello.cursor });
            if (watch.signal.aborted) return;
            if (event.cursor !== hello.cursor || Date.now() > refreshAt) { schedule(peer, 150); return; }
            if (Date.now() - start < 2000) { schedule(peer, 30000); return; }
          }
        } catch (error) {
          if (watch.signal.aborted) return;
          throw error;
        }
        return;
      }
    } catch (error) {
      if (signal.aborted) return;
      job.turns = false;
      message = peer.label + ' · ' + error.message;
      job.failures++;
    }
    job.running = false;
    if (!signal.aborted) schedule(peer, job.dirty ? 150 : Math.min(300000, 5000 * 2 ** Math.min(job.failures, 6)));
  }
  function changed(kind?: string, source?: string) {
    for (const peer of directory?.peers ?? []) {
      if (peer.id === source) continue;
      if (kind && !peer.scopes.includes(kind)) continue;
      if (peer.remote) schedule(peer);
      if (kind) lastChange.set(peer.id, { previous: revision(peer.id), kind });
      else lastChange.delete(peer.id);
      revisions.set(peer.id, randomUUID());
      waiting.get(peer.id)?.forEach(finish => finish());
    }
  }

  function waitForChange(peer: Peer, previous: unknown, signal: AbortSignal, scoped: boolean) {
    if (typeof previous !== 'string') throw Error('请重新连接电脑');
    const current = () => {
      const change = lastChange.get(peer.id);
      const cursor = revision(peer.id);
      return scoped && change?.previous === previous ? { cursor, kind: change.kind } : { cursor };
    };
    if (previous !== revision(peer.id) || signal.aborted) return current();
    const subscriptions = waiting.get(peer.id) ?? new Set<() => void>();
    if (subscriptions.size >= 4) throw Error('此设备的订阅已满');
    waiting.set(peer.id, subscriptions);
    return new Promise<{ cursor: string }>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        subscriptions.delete(finish);
        if (!subscriptions.size) waiting.delete(peer.id);
        resolve(current());
      };
      const timer = setTimeout(finish, 90_000);
      subscriptions.add(finish);
      signal.addEventListener('abort', finish, { once: true });
    });
  }

  function stop() {
    generation++;
    stopDiscovery?.();
    nearby.clear();
    for (const id of jobs.keys()) cancelJob(id);
    clearTimeout(timeout);
    clearTimeout(inviteTimer);
    waiting.forEach(items => items.forEach(finish => finish()));
    turns.clear();
    epochs.clear();
    revisions.clear();
    lastChange.clear();
    cursor = randomUUID();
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
    requests.clear();
    outcomes.clear();
    identity = undefined;
  }

  function boundEndpoints(): string[] {
    return bound.map(ip => formatEndpoint(ip, listeners.get(ip)!.port));
  }

  function mergePhoneAddresses(peer: Peer, raw: unknown) {
    if (!Array.isArray(raw)) return;
    const next = [...new Set(raw.filter(ip => typeof ip === 'string' && routable(ip)))].slice(0, 24);
    if (next.join() !== peer.phoneAddresses.join() && directory) {
      peer.phoneAddresses = next;
      saveDirectory(directory);
    }
  }

  function status() {
    if (listener && expiresAt && Date.now() >= expiresAt) stop();
    if (refreshBindings) refreshBindings(network.addresses());
    const pending = requests.get(directory?.selected ?? "");
    const paired = !!json(settings.root, file)?.sealed;
    const available = listener ? bound : network.addresses();
    return { discovering: !!stopDiscovery, nearby: [...nearby].map(([endpoint, fingerprint]) => ({ endpoint, fingerprint })),
      outbound: !!selected()?.remote, conflicts: reports.get(directory?.selected ?? '')?.conflicts ?? [],
      peers: directory?.peers.map(({id, label, needsReview}) => ({id, label, needsReview, pending: requests.has(id)})) ?? [],
      selected: directory?.selected, group: directory?.group ?? false, addresses: available, endpoints: listener ? boundEndpoints() : [], tailscale: available.filter(tailscale), running: !!listener, paired, needsReview, message, scopes, automatic, fingerprint, pin: pin || undefined,
      ...(listener ? { address, port: listener.port, expiresAt, invite: invite || undefined,
        pairingPhase: invite ? 'waiting' : Date.now() < phaseUntil ? pairingPhase : undefined } : {}),
      ...(pending ? { pending: { id: pending.id, summary: (directory?.peers.find(p => p.id === pending?.owner)?.label ?? '') + ' · ' + pending.summary } } : {}) };
  }

  function readDirectory(): Identity | undefined {
    if (directory) return directory;
    if (!settings.safe?.isEncryptionAvailable()) throw Error('配对需要本机凭据保护服务');
    const sealed = json(settings.root, file)?.sealed;
    if (sealed) {
      try {
        const stored = JSON.parse(settings.safe.decryptString(Buffer.from(sealed, 'base64')));
        if (!stored.key || !stored.cert) throw Error();
        if (stored.deviceHash) {
          const id = stored.deviceHash.slice(0, 16);
          stored.selected = id;
          stored.group = false;
          stored.peers = [{ id, deviceHash: stored.deviceHash, label: 'Pocket · ' + id.slice(0, 6), phoneAddresses, scopes, automatic, needsReview }];
          delete stored.deviceHash;
        }
        if (!Array.isArray(stored.peers) || !stored.peers.some((p: Peer) => p.id === stored.selected) ||
            !stored.peers.every((p: Peer) => /^[a-f0-9]{64}$/.test(p.deviceHash) && Array.isArray(p.scopes))) throw Error();
        directory = stored;
        selectOptions(selected());
        return directory;
      } catch { throw Error('本机配对凭据读取失败，请解除配对后重新连接'); }
    }
  }

  async function loadIdentity(): Promise<Identity> {
    const existing = readDirectory();
    if (existing) return existing;
    const generated = await require('selfsigned').generate([{ name: 'commonName', value: 'Desket Pocket' }], {
      keyType: 'ec', curve: 'P-256', algorithm: 'sha256', notBeforeDate: new Date(Date.now() - 86400_000),
      notAfterDate: new Date(Date.now() + 5 * 365 * 86400_000),
      extensions: [{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true },
        { name: 'extKeyUsage', serverAuth: true }],
    });
    return { cert: generated.cert, key: generated.private, peers: [], selected: '', group: false };
  }

  function updateExpiry() {
    clearTimeout(timeout);
    expiresAt = identity?.peers.some(peer => enabled(peer) && peer.automatic && !peer.needsReview) ? 0 : Date.now() + lifetime;
    if (expiresAt) timeout = setTimeout(stop, lifetime);
  }

  function issueInvite() {
    if (!listener || !identity) throw Error('请先开启同步');
    const code = secret();
    attempts = 0;
    pin = String(randomInt(100_000_000)).padStart(8, '0');
    inviteHash = digest(code).toString('hex');
    invite = formatEndpoint(address, listener.port) + '#' + fingerprint + '.' + code;
    clearTimeout(inviteTimer);
    inviteTimer = setTimeout(() => { invite = inviteHash = pin = ''; }, lifetime);
  }

  async function handle(route: string, input: Record<string, unknown>, token: string, outbound?: Peer) {
    if (!identity || !listener || (expiresAt && Date.now() >= expiresAt)) return { error: '会话已结束' };
    if (route === 'pair' || route === 'pin') {
      if (!invite || !(route === 'pin' ? pin && token === pin : allowed(token, inviteHash))) {
        return { error: '邀请无效或已使用' };
      }
      const device = secret();
      const id = randomUUID();
      const platform = ['Android', 'iOS', 'PC'].includes(String(input.platform)) ? String(input.platform) : 'Pocket';
      const peer: Peer = { id, deviceHash: digest(device).toString('hex'), label: platform + ' · ' + id.slice(0, 6),
        phoneAddresses: [], scopes: identity.peers.length ? [...defaults] : localOptions().scopes,
        automatic: identity.peers.length ? true : localOptions().automatic, needsReview: true };
      saveDirectory({ ...identity, selected: id, peers: [...identity.peers, peer] });
      mergePhoneAddresses(peer, input.addresses);
      changed();
      invite = inviteHash = pin = '';
      pairingPhase = 'connecting';
      phaseUntil = Date.now() + 15_000;
      updateExpiry();
      message = '设备已连接，请确认同步范围。';
      return { token: device, addresses: boundEndpoints() };
    }
    const peer = outbound ?? authenticate(token);
    if (!peer) return { error: '设备授权已失效，请重新配对' };
    const { scopes, needsReview } = peer;
    const automatic = !!outbound || peer.automatic;
    if (route === 'hello') {
      mergePhoneAddresses(peer, input.addresses);
      if (peer.id === identity.selected && pairingPhase === 'connecting') {
        pairingPhase = 'connected';
        phaseUntil = Date.now() + 8_000;
      }
      return { addresses: boundEndpoints(), scopes: needsReview ? [] : scopes, automatic: !needsReview && automatic, needsReview, cursor: revision(peer.id), peerId: peer.id, group: identity.group, capabilities: ['turns', 'careSnapshot', 'careAction', 'binary'], platform: 'PC' };
    }
    if (needsReview) return { error: '请先在电脑确认同步范围' };
    let pending = requests.get(peer.id);
    if (route === 'status' || route === 'cancel') {
      if (pending?.owner === peer.id && pending.id === input.id) {
        if (route === 'status') return { state: 'pending' };
        outcomes.set(peer.id, { id: pending.id, state: 'rejected' });
        message = '对方已取消发送';
        requests.delete(peer.id);
      }
      const outcome = outcomes.get(peer.id);
      return { state: outcome && input.id === outcome.id ? outcome.state : 'unknown' };
    }
    if (settings.busy) return { error: '电脑正在处理设置，请稍后重试' };
    if (route === 'groups') {
      if (!scopes.includes('groups') || !hooks.groups) throw Error('请先开启多人文字记录同步');
      if (input.op === 'append' && (!automatic || pending)) throw Error('电脑已暂停自动接收');
      const result = await hooks.groups(input);
      if (input.op === 'append' && 'added' in result && result.added) changed('groups', peer.id);
      return result;
    }
    if (route === 'messages') {
      if (!scopes.includes('messages')) throw Error('请在电脑开启对话记录同步');
      if (input.op === 'care' && !automatic) return { handled: false };
      const key = turnKey(input.scope, input.id);
      const held = activeTurn(key);
      const owns = held && held.owner === peer && held.turnId === input.turnId;
      if (input.op === 'release') {
        if (owns) turns.delete(key);
        return { released: !!owns };
      }
      if (input.op === 'append' || input.op === 'reserve') {
        if (!automatic || pending) throw Error('电脑已暂停自动接收，请在电脑开启自动同步并处理待确认事项');
        if (held && !owns) throw Error('另一台设备正在回复，请稍后发送');
        if (input.op === 'append' && input.turnId !== undefined && !owns) throw Error('发送权已过期，请重新同步');
      }
      const result = await require('./pocket-messages.cjs').syncMessages(settings, input, () => {
        const turnId = input.turnId;
        if (typeof turnId !== 'string' || !/^[a-zA-Z0-9_-]{16,64}$/.test(turnId)) throw Error('轮次标识无效');
        for (const [id, turn] of turns) {
          if (activeTurn(id) && turn.owner === peer && id !== key) throw Error('请先完成当前回复');
        }
        const until = Date.now() + 180_000;
        turns.set(key, { owner: peer, turnId, until });
        return { turnId, until };
      });
      if (input.op === 'append' && owns && turns.get(key) === held) turns.delete(key);
      if (result.added) changed('messages', peer.id);
      return result;
    }
    if (route === 'resources') {
      if (!hooks.resources || !scopes.some(kind => kind === 'characters' || kind === 'collections')) throw Error('请在电脑启用资源同步');
      return hooks.resources.handle(route, input, scopes, peer.id);
    }
    if (route === 'credentials') {
      if (!scopes.includes('credentials') || pending) throw Error('请在电脑开启凭据同步并处理待确认事项');
      pending = { owner: peer.id, id: randomUUID(), scope: { kind: 'credentials' }, ...prepareCredential(settings, input) };
      message = '请核对模型地址，确认替换本机连接密钥';
      requests.set(peer.id, pending);
      return { id: pending.id };
    }
    const scope = scopeOf(input.scope as Scope);
    if (!scopes.includes(scope.kind)) throw Error('电脑已关闭该类别的同步');
    guard(scope, false);
    if (route === 'care') {
      if (!automatic || pending || scope.kind !== 'care') throw Error('请先开启养成自动同步');
      readPocketData(settings, scope);
      const result = require('./pocket-profile.cjs').settle(settings, scope, input);
      if (result.revision !== input.revision) changed('care', peer.id);
      return result;
    }
    if (route === 'read' || route === 'revision') {
      const { revision, value } = readPocketData(settings, scope);
      if (input.knownRevision === revision) return { revision, unchanged: true };
      return route === 'read' ? { revision, value } : { revision };
    }
    if (pending) return { error: '电脑还有一项待确认的写入，请先处理' };
    if (typeof input.revision !== 'string' || !input.revision) return { error: '请重新获取电脑数据版本' };
    const prepared = preparePocketWrite(settings, scope, input.value, input.revision);
    if (route === 'apply') {
      const current = generation, epoch = epochs.get(peer.id);
      const apply = () => {
        if (current !== generation || epoch !== epochs.get(peer.id) || !enabled(peer) || !automatic || !scopes.includes(scope.kind) || requests.has(peer.id)) throw Error('电脑已暂停自动写入');
        guard(scope, !hooks.write);
        prepared.apply();
      };
      if (hooks.write) await hooks.write(apply, scope); else apply();
      changed(scope.kind, peer.id);
      message = '已自动接收 ' + peer.label + ' 的变更';
      return { state: 'applied' };
    }
    pending = { owner: peer.id, id: randomUUID(), scope, summary: prepared.summary, apply: prepared.apply };
    message = '来自手机的变更等待确认。写入前请先停止电脑上的角色。';
    requests.set(peer.id, pending);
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
          if (!['GET', 'HEAD', 'PUT'].includes(request.method) || !authenticate(auth)) {
            return respond({ error: '设备未获授权' }, 403);
          }
          if (!identity || !listener || (expiresAt && Date.now() >= expiresAt)) {
            return respond({ error: '会话已结束' }, 400);
          }
          const peer = authenticate(auth)!;
          const { scopes, needsReview } = peer;
          if (needsReview) return respond({ error: '请先在电脑确认同步范围' }, 400);
          if (settings.busy) return respond({ error: '电脑正在处理设置，请稍后重试' }, 400);
          if (!hooks.resources?.handleFile || !scopes.some(kind => kind === 'characters' || kind === 'collections')) {
            return respond({ error: '请在电脑启用资源同步' }, 400);
          }
          server.timeout(request, 600);
          try {
            return await hooks.resources.handleFile(request, scopes, peer.id);
          } catch (failure) {
            const detail = failure instanceof Error && /^[\u4e00-\u9fff]/.test(failure.message) ? failure.message : '资源传输失败';
            return respond({ error: detail.slice(0, 180) }, 400);
          }
        }
        const route = /^\/desket\/v1\/(pair|pin|hello|changes|read|revision|push|apply|status|cancel|resources|credentials|groups|messages|care)$/.exec(pathname)?.[1];
        if (!route || request.method !== 'POST' || request.headers.get('content-type') !== 'application/json') {
          return respond({ error: '无效的设备请求' }, 403);
        }
        if (route === 'pin') {
          if (tailscale(hostname) || hostname.includes(':')) return respond({ error: 'Tailscale 或 IPv6 配对请使用扫码或完整邀请' }, 403);
          if (!pin || auth !== pin) {
            if (pin && ++attempts >= 5) { pin = ''; message = '临时码已暂停，请扫码或重新开启配对'; }
            return respond({ error: '临时码无效' }, 403);
          }
        } else if (!(route === 'pair' ? allowed(auth, inviteHash) : authenticate(auth))) return respond({ error: '设备未获授权' }, 403);
        try {
          const input = await readBoundedJson(request);
          if (current !== generation || !input || typeof input !== 'object' || Array.isArray(input)) throw Error();
          if (route === 'changes') {
            server.timeout(request, 100);
            const peer = authenticate(auth);
            if (!peer || peer.needsReview) return respond({error:'设备未确认'}, 403);
            const query = input as Record<string, unknown>;
            return respond(await waitForChange(peer, query.cursor, request.signal, query.scoped === true));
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
    for (const peer of identity.peers) if (peer.remote) schedule(peer);
    if (!credentials.peers.length) issueInvite();
    updateExpiry();
    paused = false;
    persist();
    message = needsReview ? '请确认同步范围' : credentials.peers.length ? '已向信任设备开放同步' : '等待设备配对';
  }

  async function resume() {
    if (refreshBindings) { refreshBindings(network.addresses()); return; }
    if (paused || !json(settings.root, file)?.sealed) return;
    const peers = readDirectory();
    if (!peers?.peers.some(p => (peers.group || p.id === peers.selected) && !p.needsReview && p.automatic)) return;
    const available = network.addresses();
    if (available.length) await start(available[0], true);
  }

  async function command(name: string, input: { invite?: string; endpoint?: string; fingerprint?: string; code?: string; choice?: object; address?: string; id?: string; group?: boolean; scopes?: string[]; automatic?: boolean }) {
    if (listener && expiresAt && Date.now() >= expiresAt) stop();
    if (name !== 'pocket-forget' && !directory && json(settings.root, file)?.sealed) readDirectory();
    if (input.id && ['pocket-options','pocket-forget'].includes(name) && input.id !== directory?.selected) throw Error('当前设备已变化，请刷新');
    const pending = requests.get(directory?.selected ?? '');
    switch (name) {
      case 'pocket-status': break;
      case 'pocket-discover': {
        stopDiscovery?.();
        nearby.clear();
        const own = network.addresses().map(ip => formatEndpoint(ip, network.port));
        stopDiscovery = discover((endpoint, hash) => {
          if (nearby.size >= 64 || own.includes(endpoint) || hash === fingerprint || directory?.peers.some(p => p.remote?.fingerprint === hash)) return;
          nearby.set(endpoint, hash);
        }, () => { stopDiscovery = undefined; });
        break;
      }
      case 'pocket-connect': {
        let invitation = input.invite;
        if (input.endpoint) {
          if (!input.fingerprint || nearby.get(input.endpoint) !== input.fingerprint || !input.code) throw Error('请重新选择附近设备并输入配对码');
          invitation = input.endpoint + '#' + input.fingerprint;
        }
        if (pending || needsReview || !invitation) throw Error('请先处理待确认事项并填写完整邀请');
        if (!listener) await start(input.address ?? '');
        const current = identity!;
        const known = [fingerprint, ...current.peers.flatMap(p => p.remote ? [p.remote.fingerprint] : [])];
        const remote = await desktop.connect(invitation, known, network.port === 0, input.endpoint ? input.code : undefined);
        stopDiscovery?.();
        nearby.clear();
        if (identity !== current) throw Error('同步设置已变更');
        const id = randomUUID();
        const peer = { id, remote, label: 'PC · ' + remote.fingerprint.slice(0, 6), deviceHash: digest(secret()).toString('hex'),
          phoneAddresses: [], scopes: [...defaults], automatic: true, needsReview: true };
        saveDirectory({ ...current, selected: id, peers: [...current.peers, peer] });
        invite = inviteHash = pin = '';
        pairingPhase = undefined;
        updateExpiry();
        changed();
        message = '请确认同步范围';
        break;
      }
      case 'pocket-exchange': {
        const peer = selected();
        if (!peer?.remote || !enabled(peer) || peer.needsReview || peer.id !== input.id) throw Error('请开启设备同步并确认范围');
        if (jobs.get(peer.id)?.running) throw Error('正在同步');
        cancelJob(peer.id);
        const job = { controller: new AbortController(), failures: 0 };
        jobs.set(peer.id, job);
        void exchange(peer, job, input.choice);
        message = '正在同步';
        break;
      }
      case 'pocket-invite':
        if (pending || needsReview) throw Error('请先处理待确认事项');
        if (!listener) await start(input.address ?? '');
        issueInvite();
        break;
      case 'pocket-select': {
        if (!directory || !directory.peers.some(p => p.id === input.id) || (pending && !directory.group)) throw Error('请核对设备和待确认事项');
        const group = typeof input.group === 'boolean' ? input.group : directory.group;
        saveDirectory({ ...directory, selected: input.id!, group });
        if (!group) {
          for (const id of requests.keys()) if (id !== input.id) requests.delete(id);
        }
        invite = inviteHash = pin = '';
        pairingPhase = undefined;
        if (listener) updateExpiry();
        changed();
        message = group ? '已开启设备组同步' : '已切换设备';
        break;
      }
      case 'pocket-start': await start(input.address ?? ''); break;
      case 'pocket-options': {
        if (!Array.isArray(input.scopes) || typeof input.automatic !== 'boolean') throw Error('同步设置无效');
        const next = categories.filter(kind => input.scopes!.includes(kind));
        const target = selected();
        if (target && directory) {
          reports.delete(target.id);
          saveDirectory({ ...directory, peers: directory.peers.map(p => p === target ?
            { ...p, scopes: next, automatic: input.automatic!, needsReview: false } : p) });
        } else persist({ scopes: next, automatic: input.automatic, needsReview: false });
        scopes = next;
        automatic = input.automatic;
        needsReview = false;
        pairingPhase = undefined;
        message = '同步设置已保存';
        if (pending && pending.owner === target?.id && !scopes.includes(pending.scope.kind)) requests.delete(pending.owner);
        if (listener && identity?.peers.length) updateExpiry();
        changed();
        break;
      }
      case 'pocket-stop': stop(); paused = true; persist(); message = '已关闭同步'; break;
      case 'pocket-forget':
        if (!directory && json(settings.root, file)?.sealed) readDirectory();
        if (directory && directory.peers.length > 1) {
          const removed = directory.selected;
          reports.delete(removed);
          const peers = directory.peers.filter(p => p.id !== removed);
          saveDirectory({ ...directory, selected: peers[0].id, peers });
          require('node:fs').rmSync(file + '.bak', { force: true });
          requests.delete(removed);
          outcomes.delete(removed);
          revisions.delete(removed);
          lastChange.delete(removed);
          if (listener) updateExpiry();
          changed();
          message = '已解除所选设备配对';
          break;
        }
        stop();
        directory = undefined;
        reports.clear();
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
          const owner = identity?.peers.find(p => p.id === pending?.owner);
          if (!owner || !enabled(owner) || !owner.scopes.includes(pending.scope.kind)) throw Error('发送设备权限已变更');
          guard(pending.scope, true);
          pending.apply();
        }
        outcomes.set(pending.owner, { id: pending.id, state: approve ? 'applied' : 'rejected' });
        changed();
        message = approve ? '已接收手机上的变更' : '已拒绝本次写入';
        requests.delete(pending.owner);
        break;
      }
      default: throw Error('未知同步命令');
    }
    return status();
  }
  return { command, stop, resume, changed, checkTurn, reserveTurn };
}

module.exports = { createPocketSync };
