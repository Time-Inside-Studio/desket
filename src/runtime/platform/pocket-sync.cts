const { randomBytes, randomInt, randomUUID, createHash, timingSafeEqual, X509Certificate } = require('node:crypto');
const { addresses, discover, formatEndpoint, globalIpv6, ipv4Lan, lan, local, routable, tailscale } = require('./pocket-discovery.cjs');
const { join } = require('node:path');
const { serve } = require('bun');
const { atomic, json } = require('./settings-files.cjs');
const { readPocketData, preparePocketWrite, prepareCredential } = require('./pocket-data.cjs');

const relay = require('./pocket-relay.cjs');
const group = require('./pocket-group.cjs');
const desktop = require('./pocket-client.cjs');
const { createDeviceEvents } = require('./pocket-events.cjs');
const changeWindowMs = 50;
const fullCheckIntervalMs = 300_000;
const profileKinds = ['memories', 'events', 'summaries', 'care', 'wardrobe'] as const;
type Scope = { kind: (typeof profileKinds)[number] | 'model' | 'preferences' | 'worldbook'; characterId?: string; version?: string };
const legacyScopes = ['preferences', 'worldbook', 'model'];
const categories = [...legacyScopes, ...profileKinds, 'groups', 'messages', 'characters', 'collections'];
// Persist and advertise the v1 grant for older clients. A previous opt-out
// must not silently authorize sending a saved key after an upgrade.
function modelGrants(scopes: string[]) {
  return scopes.includes('model') ? [...scopes, 'credentials'] : scopes;
}
function savedScopes(grants: string[]) {
  return categories.filter(kind => grants.includes(kind) && (kind !== 'model' || grants.includes('credentials')));
}
type Hooks = {
  onDeviceEvent?: (peerId: string, topic: string, body: string) => void;
  sendNearbyEvent?: (peerId: string, frame: string) => boolean;
  groups?: (input: object) => object;
  resources?: {
    handle(route: string, input: object, enabled: string[], peerId: string): Promise<object>;
    handleFile?(request: Request, enabled: string[], peerId: string): Promise<Response>;
    handleObject?(request: Request, enabled: string[], peerId: string): Promise<Response>;
    stop(peerId?: string): void;
  };
  write?: (apply: () => void, scope: Scope) => Promise<void>;
  onDiagnostic?: (stage: string, member: string, failures: number, systemCode?: string) => void;
  onStatusChange?: () => void;
};
type Peer = {
  alias?: string; platform?: string; member?: string; id: string; deviceHash: string; label: string; phoneAddresses: string[];
  remote?: { endpoint: string; cert: string; fingerprint: string; token: string; bases: Record<string, unknown> };
  scopes: string[]; automatic: boolean; needsReview: boolean;
};
type Identity = { mesh?: { id: string; peers: { pin: string; endpoints: string[] }[]; removed: string[]; epochs?: Record<string, number> }; key: string; cert: string; peers: Peer[]; selected: string; group: boolean };
type Pending = { owner: string; id: string; scope: Scope; summary: string; apply(): void };
type Repository = {
  root: string;
  library: { view(): { items: object[] } };
  safe: { isEncryptionAvailable(): boolean; prepareEncryption?(): void; encryptString(value: string): Buffer; decryptString(value: Buffer): string };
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
  let scopes = Array.isArray(saved?.scopes) ? savedScopes(saved.scopes) : json(settings.root, file)?.sealed ? savedScopes(legacyScopes) : [...categories];
  let automatic = saved ? saved.automatic === true : !json(settings.root, file)?.sealed;
  let relayHost = typeof saved?.relayHost === 'string' && relay.validRelay(saved.relayHost) ? saved.relayHost : '';
  let mode = saved?.mode === 'lan' || saved?.mode === 'direct' ? saved.mode : 'auto';
  function allowedRoute(value: string) {
    if (mode === 'auto') return true;
    const path = connectionPath(value);
    return mode === 'direct' ? path !== 'relay' : path === 'lan';
  }
  const interfaces = () => network.addresses().filter(ip => mode !== 'lan' || lan(ip));
  let nat = saved?.nat === true;
  let publicEndpoint = typeof saved?.publicEndpoint === 'string' ? saved.publicEndpoint : '';
  let mapped = '';
  let unmap: (() => void) | undefined;
  let unpublish: (() => void) | undefined;
  let relayState = '';
  function publish() {
    unmap?.();
    unmap = undefined;
    mapped = '';
    unpublish?.();
    unpublish = undefined;
    relayState = '';
    if (!identity || !listener) return;
    const localIp = bound.find(ipv4Lan);
    if (mode !== 'lan' && nat && localIp) {
      unmap = require('./pocket-nat.cjs').mapTcp(localIp, listener.port, (value: string) => {
        if (mapped === value) return;
        mapped = value;
        if (invite) invite = invitationEndpoints().join(',') + invite.slice(invite.indexOf('#'));
        changed();
        emitStatus();
      });
    }
    if (!relayHost || mode !== 'auto') return;
    unpublish = relay.publishRelay(relayHost,identity,{host:address,port:listener.port},(state:string) => {
      if (state === relayState) return;
      relayState = state;
      if (invite) invite = invitationEndpoints().join(',') + invite.slice(invite.indexOf('#'));
      changed();
      emitStatus();
    });
  }
  let paused = saved?.paused === true;
  let needsReview = saved?.needsReview === true && !!json(settings.root, file)?.sealed;
  let phoneAddresses: string[] = saved?.phoneAddresses ?? [];
  let directory: Identity | undefined;
  const mesh = group.createGroup(network.port === 0);
  const memberPin = (peer: Peer) => peer.remote?.fingerprint ?? peer.member;
  const packet = () => mesh.packet(identity, fingerprint, boundEndpoints());
  const meshRevision = (value: object) => digest(JSON.stringify(value)).toString('base64url');
  const trace = (stage: string, pin: string, failures = 0, error?: NodeJS.ErrnoException) => {
    const systemCode = error?.code && /^(?:EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPERM|EACCES)$/.test(error.code)
      ? error.code : undefined;
    try { hooks.onDiagnostic?.(stage, digest(pin).toString('hex').slice(0, 8), failures, systemCode); } catch {}
  };
  const wakeAt = new Map<string, number>();
  const wakeFailures = new Map<string, number>();
  const joining = new Set<string>();
  const nearbyRoutes = new Map<string, string[]>();
  const unlinkedSince = new Map<string, number>();
  let meshRetryTimer: ReturnType<typeof setTimeout> | undefined;
  let meshRetryCount = 0;
  function unlinkedPeers() {
    if (!identity?.mesh) return [];
    return identity.mesh.peers.filter(row => !identity!.peers.some(peer => memberPin(peer) === row.pin));
  }
  function scheduleMeshRetry() {
    if (meshRetryTimer || !identity?.mesh || !listener || !automatic || needsReview) return;
    const unlinked = unlinkedPeers();
    if (!unlinked.length) { meshRetryCount = 0; unlinkedSince.clear(); return; }
    const delay = meshRetryCount === 0 ? 1500 : meshRetryCount === 1 ? 4000 : 12000;
    meshRetryCount = Math.min(meshRetryCount + 1, 5);
    meshRetryTimer = setTimeout(() => {
      meshRetryTimer = undefined;
      connectGroup();
    }, delay);
    meshRetryTimer.unref?.();
  }
  function rememberGroup(input, peer: Peer) {
    if (!input || !identity || peer.needsReview || !peer.automatic) return;
    if (memberPin(peer) && input.self !== memberPin(peer)) throw Error('设备身份已变化');
    const previous = new Map(identity.mesh?.peers.map(row => [row.pin, row.endpoints]));
    if (mesh.accept(identity, fingerprint, input, memberPin(peer), true)) {
      peer.member = input.self;
      const removed = identity.mesh!.removed;
      const peers = identity.peers.filter(item => !removed.includes(memberPin(item) ?? ''));
      if (!peers.includes(peer)) throw Object.assign(Error('设备已移出组'), { revoked: true });
      saveDirectory({ ...identity, peers, selected: peers.some(p => p.id === identity!.selected) ? identity.selected : peers[0].id });
      for (const row of identity.mesh!.peers) {
        if (row.pin === input.self || !previous.has(row.pin)) continue;
        const fresh = row.endpoints.filter(value => !previous.get(row.pin)!.includes(value));
        if (fresh.length) rediscovered(row.pin, fresh);
      }
      changed();
    } else if (!peer.member && !peer.remote && identity.mesh?.peers.some(row => row.pin === input.self)) {
      peer.member = input.self;
      saveDirectory(identity);
    }
    connectGroup();
  }
  function connectGroup() {
    if (!identity?.mesh || !listener || !automatic || needsReview) return;
    const now = Date.now();
    let pendingFallback = false;
    for (const {pin, endpoints} of identity.mesh.peers) {
      const existing = identity.peers.find(item => item.remote?.fingerprint === pin) ??
        identity.peers.find(item => item.member === pin);
      const wake = existing && !existing.remote && !wsSockets.get(existing.id)?.size &&
        now - (lastSeen.get(existing.id) ?? 0) > 30000 && now >= (wakeAt.get(pin) ?? 0);
      if (joining.has(pin) || (existing && !wake)) {
        unlinkedSince.delete(pin);
        continue;
      }
      if (wake) {
        const failCount = wakeFailures.get(pin) ?? 0;
        const delayMs = failCount === 0 ? 60_000 : failCount === 1 ? 120_000 : 300_000;
        wakeAt.set(pin, now + delayMs);
      }
      if (!wake && pin <= fingerprint) {
        const first = unlinkedSince.get(pin) ?? now;
        unlinkedSince.set(pin, first);
        // Allow the lower-pin peer 5s to initiate first; fall back to bidirectional connect if it didn't.
        if (now - first < 5000) {
          pendingFallback = true;
          continue;
        }
      }
      joining.add(pin);
      const epoch = generation;
      void (async () => {
        try {
          let firstError;
          for (const endpoint of group.candidates('', nearbyRoutes.get(pin) ?? [], [...endpoints,relay.relayAddress(relayHost,pin)], network.port === 0).filter(allowedRoute)) {
            try {
              const url = new URL('https://' + endpoint);
              const cert = await desktop.certificate(url.hostname.replace(/^\[|\]$/g, ''), Number(url.port || 443), pin);
              const allowed = () => epoch === generation && automatic && !needsReview && identity?.mesh?.peers.some(row => row.pin === pin) &&
                (wake ? enabled(existing!) && !wsSockets.get(existing!.id)?.size : !identity.peers.some(peer => memberPin(peer) === pin));
              if (!allowed()) return;
              const remote = { endpoint, cert, token: fingerprint, fingerprint: pin, bases: {} };
              const connection = desktop.client(remote);
              const { nonce, wake: supported } = await connection.post('challenge');
              if (!allowed()) return;
              if (wake && !supported) return;
              const proof = mesh.response(identity, fingerprint, pin, nonce);
              if (wake) {
                await connection.post('wake', { ...proof, endpoints: boundEndpoints().slice(0, 4) });
                wakeFailures.delete(pin);
                trace('wake', pin);
                return;
              }
              const result = await connection.post('member', proof);
              if (!allowed() || !/^[A-Za-z0-9_-]{43}$/.test(result.token)) return;
              remote.token = result.token;
              const peer = { id: randomUUID(), remote, label: 'Desket · ' + pin.slice(0, 6), deviceHash: digest(secret()).toString('hex'),
                phoneAddresses: [], scopes: [...scopes], automatic, needsReview: false };
              saveDirectory({ ...identity!, peers: [...identity!.peers, peer] });
              unlinkedSince.delete(pin);
              meshRetryCount = 0;
              changed();
              schedule(peer, 50);
              emitStatus();
              return;
            } catch (error) { firstError ??= error; }
          }
          if (epoch !== generation) return;
          if (wake) {
            const count = (wakeFailures.get(pin) ?? 0) + 1;
            wakeFailures.set(pin, count);
            if (count <= 2 || count % 6 === 0) trace('wake-failed', pin, count, firstError);
          } else {
            trace('join-failed', pin, 0, firstError);
            scheduleMeshRetry();
          }
        } finally { joining.delete(pin); }
      })();
    }
    if (pendingFallback) scheduleMeshRetry();
  }
  const selected = () => directory?.peers.find(peer => peer.id === directory?.selected);
  const enabled = (peer: Peer) => !!identity && identity.peers.includes(peer);
  function authenticate(token: string) {
    return identity?.peers.find(peer => !peer.remote && enabled(peer) && allowed(token, peer.deviceHash));
  }
  function selectOptions(peer?: Peer) {
    scopes = peer?.scopes ?? scopes;
    automatic = peer?.automatic ?? true;
    needsReview = peer?.needsReview ?? false;
    phoneAddresses = peer?.phoneAddresses ?? [];
  }
  function saveDirectory(next: Identity) {
    const peers = next.peers.map(peer => ({ ...peer, scopes: modelGrants(peer.scopes) }));
    const sealed = settings.safe.encryptString(JSON.stringify({ ...next, peers })).toString('base64');
    atomic(settings.root, file, { sealed });
    for (const old of directory?.peers ?? []) {
      if (!next.peers.includes(old)) invalidate(old.id);
    }
    directory = next;
    if (listener) identity = next;
    selectOptions(selected());
    persist();
  }
  let bound: string[] = [];
  let pin = '', fingerprint = '', attempts = 0;
  let retire: { (): void; refresh?(): void } | undefined;
  let stopDiscovery: (() => void) | undefined;
  const nearby = new Map<string, string>();
  type Listener = { port: number; stop(force: boolean): Promise<void> };
  const listeners = new Map<string, Listener>();
  let refreshBindings: ((available: string[]) => void) | undefined;
  function persist(options = { scopes, automatic, needsReview }) {
    atomic(settings.root, optionsFile, { ...options, scopes: modelGrants(options.scopes), paused, mode, relayHost, nat, publicEndpoint, phoneAddresses, desktopAddresses: bound });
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
  const wsSockets = new Map<string, Set<{ send(data: string): void; close(): void }>>();
  const eventLinks = new WeakSet<object>();
  const events = createDeviceEvents();
  const notifications = new Map<string, Set<string> | null>();
  let notificationTimer: ReturnType<typeof setTimeout> | undefined;
  const lastSeen = new Map<string, number>();
  const scopeUpdatedAt = new Map<string, number>();
  const revisions = new Map<string, string>();
  const lastChange = new Map<string, { previous: string; kind: string }>();
  const epochs = new Map<string, number>();
  function emitStatus() {
    try { hooks.onStatusChange?.(); } catch {}
  }
  function removePeerLocally(targetPeer: Peer, removedBy?: unknown) {
    // The HTTP fallback may arrive after the socket notification or a new pairing.
    if (!directory || !enabled(targetPeer)) return;
    const targetPin = memberPin(targetPeer);
    // An explicit removal by an authenticated member ends our membership, including
    // incoming-only links. A rejected credential alone only invalidates that peer.
    const groupPins = new Set(directory.mesh?.peers.map(row => row.pin));
    const leaveGroup = !!targetPin && removedBy === targetPin && groupPins.has(targetPin);
    const removed = directory.peers.filter(peer => {
      const pin = memberPin(peer);
      return peer === targetPeer || (pin && (pin === targetPin || (leaveGroup && groupPins.has(pin))));
    });
    const remaining = directory.peers.filter(peer => !removed.includes(peer));
    if (remaining.length) {
      const nextMesh = leaveGroup ? undefined : directory.mesh;
      if (targetPin && nextMesh) nextMesh.peers = nextMesh.peers.filter(row => row.pin !== targetPin);
      const selected = remaining.some(p => p.id === directory!.selected) ? directory.selected : remaining[0].id;
      saveDirectory({ ...directory, mesh: nextMesh, selected, peers: remaining });
      require('node:fs').rmSync(file + '.bak', { force: true });
      for (const { id } of removed) {
        reports.delete(id);
        requests.delete(id);
        outcomes.delete(id);
        revisions.delete(id);
        lastChange.delete(id);
      }
      updateExpiry();
    } else {
      clearPairing();
    }
    message = '对方设备已将本机移出设备组';
    emitStatus();
  }

  function clearPairing() {
    stop();
    directory = undefined;
    reports.clear();
    atomic(settings.root, file, { sealed: null });
    require('node:fs').rmSync(file + '.bak', { force: true });
    phoneAddresses = [];
    needsReview = false;
    persist();
  }

  async function notifyPeersRemoved(targets: Peer[]) {
    if (!targets.length) return;
    let sentWs = false;
    const wsPayload = JSON.stringify({ type: 'removed', by: fingerprint });
    const httpCalls: Promise<unknown>[] = [];
    for (const target of targets) {
      const inbound = wsSockets.get(target.id);
      if (inbound) {
        for (const ws of inbound) {
          try { ws.send(wsPayload); sentWs = true; } catch {}
        }
      }
      const job = jobs.get(target.id);
      if (job?.wsOpen && job.ws) {
        try { job.ws.send({ type: 'removed', by: fingerprint }); sentWs = true; } catch {}
      }
      if (target.remote) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1200);
        timer.unref?.();
        httpCalls.push(
          desktop.client(target.remote, controller.signal)
            .post('leave', { pin: fingerprint })
            .catch(() => {})
            .finally(() => clearTimeout(timer)),
        );
      }
    }
    if (httpCalls.length) {
      await Promise.allSettled(httpCalls);
    } else if (sentWs) {
      await new Promise(resolve => setTimeout(resolve, 60));
    }
  }

  function invalidate(id: string) {
    notifications.delete(id);
    events.forget(id);
    epochs.set(id, (epochs.get(id) ?? 0) + 1);
    cancelJob(id);
    hooks.resources?.stop(id);
    for (const [key, turn] of turns) if (turn.owner.id === id) turns.delete(key);
    waiting.get(id)?.forEach(finish => finish());
    const sockets = wsSockets.get(id);
    if (sockets) {
      wsSockets.delete(id);
      for (const ws of sockets) { try { ws.close(); } catch {} }
    }
    lastSeen.delete(id);
    emitStatus();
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
      await Promise.allSettled(grants.map(async ({ remote, body, peer, multiReply }) => {
        try {
          if (!rows || !enabled(peer)) return;
          const { syncMessages, message, legacyPairs } = require('./pocket-messages.cjs');
          const index = await syncMessages(settings, { scope, op: 'index' });
          const revision = index.sessions.find(item => item.id === id)?.revision;
          const page = await syncMessages(settings, { scope, op: 'read', revision, id, offset: 0, known: [], multiReply });
          const outgoing = multiReply ? rows.map(message) : legacyPairs(rows.map(message));
          if (!page.info || !outgoing.length || !outgoing.every(row => page.ids.includes(row.id))) return;
          const receipt = await remote.post('messages', { ...body, op: 'append', info: page.info,
            rows: outgoing });
          const key = desktop.binding(scope, id);
          const previous = peer.remote.bases[key];
          if (enabled(peer) && (previous?.remote ?? '') === body.revision) {
            const known = new Set([...(previous?.ids ?? []), ...outgoing.map(row => row.id)]);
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
        grants.push({ peer, remote, body, multiReply: job.multiReply });
      }
      return finish;
    } catch (error) {
      await finish();
      throw error;
    }
  }
  type Job = {
    kinds?: Set<string>;
    fullDueAt?: number;
    fullRequested?: boolean;
    lastCursor?: string;
    sentMesh?: string;
    receivedMesh?: string;
    turns?: boolean;
    multiReply?: boolean;
    controller: AbortController;
    watch?: AbortController;
    ws?: { send(data: Record<string, unknown>): void; close(): void };
    wsOpen?: boolean;
    wsEndpoint?: string;
    socketFailures?: number;
    retryAt?: number;
    routeOffset?: number;
    nextAt?: number;
    timer?: ReturnType<typeof setTimeout>;
    running?: boolean;
    dirty?: boolean;
    protocolPaused?: boolean;
    nextProbe?: number;
    failures: number;
  };
  const jobs = new Map<string, Job>();
  type Conflict = { key: string; scope: Scope; local: string; remote: string; peerId?: string };
  const reports = new Map<string, { issue?: string; conflicts: Conflict[]; platform?: string; otherMembers?: number; lastSyncAt?: number }>();
  function cancelJob(id: string) {
    const job = jobs.get(id);
    job?.controller.abort();
    job?.ws?.close();
    job?.watch?.abort();
    clearTimeout(job?.timer);
    jobs.delete(id);
  }
  // Back off rapidly to 5 minutes once a peer fails 3+ times (treated as offline/unreachable).
  const retryDelay = (count: number) => [1000, 3000, 10000, 60000, 300000][Math.max(0, Math.min(count - 1, 4))];
  function schedule(peer: Peer, delay = changeWindowMs, kinds?: string[]) {
    if (!peer.remote || !peer.automatic || peer.needsReview || !enabled(peer)) { cancelJob(peer.id); return; }
    const job: Job = jobs.get(peer.id) ?? { controller: new AbortController(), failures: 0 };
    jobs.set(peer.id, job);
    if (kinds?.length) {
      job.kinds ??= new Set();
      for (const kind of kinds) job.kinds.add(kind);
    } else job.fullRequested = true;
    if (job.running) { job.dirty = true; return; }
    const due = Date.now() + delay;
    if (job.timer && job.nextAt && job.nextAt <= due) return;
    job.nextAt = due;
    job.watch?.abort();
    clearTimeout(job.timer);
    job.timer = setTimeout(() => void exchange(peer, job), delay);
    job.timer.unref?.();
  }
  function watchSocket(peer: Peer, job: Job) {
    const link = peer.remote!;
    const signal = job.controller.signal;
    if (!job.ws || job.wsEndpoint !== link.endpoint) {
      const previous = job.ws;
      job.ws = undefined;
      job.wsOpen = false;
      previous?.close();
      job.wsEndpoint = link.endpoint;
      const socket = desktop.openSocket(link, {
        onOpen() {
          if (signal.aborted || job.ws !== socket) return;
          job.wsOpen = true;
          job.lastCursor = undefined;
          socket.send({ type: 'events.ready', v: 1 });
          job.socketFailures = 0;
          job.retryAt = undefined;
          trace('live', link.fingerprint);
          lastSeen.set(peer.id, Date.now());
          emitStatus();
        },
        onEvent(event) {
          if (signal.aborted || job.ws !== socket) return;
          lastSeen.set(peer.id, Date.now());
          if (event.type === 'removed') {
            removePeerLocally(peer, event.by);
            return;
          }
          if (event.type === 'change') {
            if (event.cursor && event.cursor === job.lastCursor) return;
            job.lastCursor = typeof event.cursor === 'string' ? event.cursor : undefined;
            const kinds = Array.isArray(event.kinds) ? event.kinds : [event.kind];
            const scoped = kinds.length <= categories.length && kinds.every(kind => categories.includes(kind));
            schedule(peer, changeWindowMs, scoped ? kinds : undefined);
          } else receiveFrame(peer, socket, event);
        },
        onClose() {
          if (signal.aborted || job.ws !== socket) return;
          lastSeen.delete(peer.id);
          job.wsOpen = false;
          job.fullRequested = true;
          job.ws = undefined;
          emitStatus();
          job.socketFailures = (job.socketFailures ?? 0) + 1;
          const delay = retryDelay(job.socketFailures);
          job.retryAt = Date.now() + delay;
          trace('disconnected', link.fingerprint, job.socketFailures);
          if (!job.running) schedule(peer, delay);
        },
      }, signal);
      job.ws = socket;
    }
  }
  async function exchange(peer: Peer, job: Job, choice?: object) {
    const signal = job.controller.signal;
    const verify = () => {
      signal.throwIfAborted();
      if (!enabled(peer) || peer.needsReview) throw Error('设备授权已变化');
    };
    job.timer = undefined;
    job.nextAt = undefined;
    job.running = true;
    job.dirty = false;
    const socket = job.wsOpen ? job.ws : undefined;
    let kinds = !choice && socket && !job.fullRequested && (job.fullDueAt ?? 0) > Date.now() ? job.kinds : undefined;
    job.kinds = undefined;
    job.fullRequested = false;
    let exchangingData = false;
    emitStatus();
    try {
      verify();
      const link = peer.remote!;
      const cached = identity?.mesh?.peers.find(row => row.pin === link.fingerprint)?.endpoints ?? [];
      const endpoints = group.candidates(link.endpoint, nearbyRoutes.get(link.fingerprint) ?? [], [...cached, relay.relayAddress(relayHost,link.fingerprint)], network.port === 0).filter(allowedRoute);
      // Bound each attempt even when old addresses time out. Rotate the tail so every
      // cached route gets a turn, always trying the saved and freshest routes first.
      const tail = endpoints.slice(3);
      const offset = (job.routeOffset ?? 0) % (tail.length || 1);
      const batch = [...endpoints.slice(0, 3), ...tail.slice(offset), ...tail.slice(0, offset)].slice(0, 6);
      // Probe only certificates. A single authenticated hello commits the winning route.
      const relayRoute = endpoints.find(value => connectionPath(value) === 'relay');
      if (relayRoute && !batch.includes(relayRoute)) batch.push(relayRoute);
      if (batch.length > 1 && (job.failures || !job.wsOpen || link.endpoint === relayRoute) && Date.now() >= (job.nextProbe ?? 0)) {
        job.nextProbe = Date.now() + 30000;
        const winner = await desktop.preferredRoute(batch, link.fingerprint, signal);
        verify();
        if (winner) batch.unshift(...batch.splice(batch.indexOf(winner), 1));
      }
      // Only reuse membership on a healthy, scoped exchange with the same listener.
      const membership = packet();
      const revisionSent = meshRevision(membership);
      let remote, hello, firstError;
      for (const endpoint of batch) {
        verify();
        const candidate = desktop.client({ ...link, endpoint }, signal);
        try {
          const reuse = kinds && endpoint === job.wsEndpoint && job.receivedMesh;
          hello = await candidate.post('hello', {
            platform: 'PC',
            mesh: reuse && job.sentMesh === revisionSent ? undefined : membership,
            knownMesh: reuse || undefined,
          });
        } catch (error) {
          firstError ??= error;
          if (job.dirty) break;
          continue;
        }
        verify();
        job.routeOffset = 0;
        remote = candidate;
        const moved = link.endpoint !== endpoint;
        link.endpoint = endpoint;
        if (rememberPlatform(peer, hello.platform) || moved) saveDirectory(identity!);
        if (moved) trace('route-changed', link.fingerprint);
        break;
      }
      if (!remote || !hello) {
        verify();
        job.routeOffset = offset + 3;
        refreshDiscovery();
        throw firstError ?? Error('无可用设备地址');
      }
      lastSeen.set(peer.id, Date.now());
      if (!hello.needsReview && hello.automatic) rememberGroup(hello.mesh, peer);
      if (hello.needsReview || !hello.automatic) throw Error('请在对方设备确认同步范围并开启自动接收');
      job.sentMesh = revisionSent;
      if (hello.mesh && hello.platform === 'PC') job.receivedMesh = meshRevision(hello.mesh);
      else if (!kinds) job.receivedMesh = undefined;
      if (peer.automatic && hello.capabilities?.includes('ws')) watchSocket(peer, job);
      if (socket !== job.ws || !job.wsOpen) kinds = undefined;
      job.multiReply = hello.capabilities?.includes('multiReply');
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
        object(query, options) {
          verify();
          const request = new Request('https://localhost/desket/v1/resources/object?' + query, options);
          return hooks.resources!.handleObject!(request, peer.scopes, peer.id);
        },
      };
      const previousBases = JSON.stringify(link.bases);
      exchangingData = true;
      const report = await desktop.reconcile(local, remote, peer, settings.library.view().items, hello, choice, kinds);
      verify();
      const now = Date.now();
      const previous = reports.get(peer.id);
      if (kinds) {
        report.conflicts.push(...(previous?.conflicts ?? []).filter(row => !kinds.has(row.scope.kind)));
        report.issue ??= previous?.issue;
      }
      if (report.issue) job.fullDueAt = 0;
      else if (!kinds) job.fullDueAt = now + fullCheckIntervalMs;
      lastSeen.set(peer.id, now);
      reports.set(peer.id, {
        ...report,
        platform: ['PC', 'iOS', 'Android'].includes(hello.platform) ? hello.platform : undefined,
        otherMembers: Number.isSafeInteger(hello.otherMembers) && hello.otherMembers > 0 ? hello.otherMembers : 0,
        lastSyncAt: report.issue ? reports.get(peer.id)?.lastSyncAt : now,
      });
      if (previousBases !== JSON.stringify(link.bases)) saveDirectory(identity!);
      exchangingData = false;
      if (report.issue) trace('sync-failed', link.fingerprint);
      job.failures = 0;
      message = report.issue ?? (peer.platform || peer.label) + (report.conflicts.length ? ' 有同步冲突待确认' : ' 已同步');
      emitStatus();
      if (peer.automatic && (!job.dirty || hello.capabilities?.includes('ws'))) {
        if (hello.capabilities?.includes('ws')) {
          job.running = false;
          const wait = job.dirty ? changeWindowMs : report.issue ? 30000 : Math.max(changeWindowMs, (job.fullDueAt ?? now) - now);
          const delay = job.retryAt ? Math.max(changeWindowMs, Math.min(wait, job.retryAt - now)) : wait;
          job.nextAt = now + delay;
          job.timer = setTimeout(() => void exchange(peer, job), delay);
          job.timer.unref?.();
          emitStatus();
          return;
        }
        job.running = false;
        emitStatus();
        if (!hello.cursor) { schedule(peer, 30000); return; }
        const watch = new AbortController();
        job.watch = watch;
        const subscription = desktop.client(peer.remote, watch.signal);
        const refreshAt = Date.now() + fullCheckIntervalMs;
        try {
          while (!watch.signal.aborted) {
            const start = Date.now();
            const event = await subscription.post('changes', { cursor: hello.cursor });
            if (watch.signal.aborted) return;
            if (event.cursor !== hello.cursor || Date.now() > refreshAt) { schedule(peer, 50); return; }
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
      if (error && typeof error === 'object' && 'revoked' in error && (error as { revoked?: boolean }).revoked === true) {
        job.running = false;
        removePeerLocally(peer);
        return;
      }
      const isProtocol400 = !!(error && typeof error === 'object' && 'status' in error && (error as { status?: number }).status === 400);
      const prev = reports.get(peer.id);
      const issue = !exchangingData && process.platform === 'darwin' && ['EHOSTUNREACH', 'EACCES', 'EPERM'].includes(error.code)
        ? '无法访问设备，请检查网络和 macOS「隐私与安全性 → 本地网络」中的 Desket 权限' : !exchangingData ? desktop.connectionIssue(error) : error.message;
      reports.set(peer.id, { ...prev, conflicts: prev?.conflicts ?? [], issue });
      message = peer.label + ' · ' + issue;
      job.failures++;
      if (isProtocol400) {
        job.protocolPaused = true;
      }
      const stage = /403|授权|证书|TLS|CERT/.test(error.message) ? 'auth-failed' : exchangingData ? 'sync-failed' : 'connect-failed';
      if (job.failures <= 3 || job.failures % 6 === 0) {
        trace(stage, memberPin(peer) ?? peer.id, job.failures, error);
      }
    }
    job.running = false;
    emitStatus();
    if (!signal.aborted && !job.protocolPaused) {
      schedule(peer, job.dirty ? 50 : retryDelay(job.failures));
    }
  }
  function receiveFrame(peer: Peer, socket: object, frame: Record<string, unknown>) {
    if (!enabled(peer) || peer.needsReview || !peer.automatic) return;
    if (frame.type === 'events.ready' && frame.v === 1) eventLinks.add(socket);
    if (frame.type === 'event' && eventLinks.has(socket)) receiveEvent(peer.id, frame);
  }

  // Both WSS and a future authenticated nearby transport use this entry point.
  function receiveEvent(peerId: string, frame: Record<string, unknown>) {
    const peer = identity?.peers.find(item => item.id === peerId);
    if (!peer?.automatic || peer.needsReview || !hooks.onDeviceEvent || !events.accept(peerId, frame)) return false;
    hooks.onDeviceEvent(peerId, frame.topic as string, frame.body as string);
    return true;
  }

  function sendEvent(peerId: string, topic: string, body: string, ttlMs: number) {
    const peer = identity?.peers.find(item => item.id === peerId);
    if (!peer?.automatic || peer.needsReview) return false;
    const frame = events.frame(topic, body, ttlMs);
    if (!frame) return false;
    const job = jobs.get(peerId);
    if (job?.wsOpen && job.ws && eventLinks.has(job.ws)) {
      job.ws.send(frame);
      return true;
    }
    const text = JSON.stringify(frame);
    for (const socket of wsSockets.get(peerId) ?? []) {
      if (!eventLinks.has(socket)) continue;
      try { socket.send(text); return true; } catch { /* try the next authenticated link */ }
    }
    return hooks.sendNearbyEvent?.(peerId, text) ?? false;
  }

  function flushNotifications() {
    notificationTimer = undefined;
    for (const [id, kinds] of notifications) {
      const payload = JSON.stringify({ type: 'change', cursor: revision(id),
        ...(kinds?.size === 1 ? { kind: [...kinds][0] } : kinds ? { kinds: [...kinds] } : {}) });
      for (const socket of wsSockets.get(id) ?? []) {
        try { socket.send(payload); } catch { /* reconnect checks all scopes */ }
      }
    }
    notifications.clear();
  }

  function changed(kind?: string, source?: string) {
    if (kind) scopeUpdatedAt.set(kind, Date.now());
    for (const peer of directory?.peers ?? []) {
      if (peer.id === source) continue;
      if (kind && !peer.scopes.includes(kind)) continue;
      if (kind) lastChange.set(peer.id, { previous: revision(peer.id), kind });
      else lastChange.delete(peer.id);
      revisions.set(peer.id, randomUUID());
      // The dialer reconciles both ways. Only listeners need to wake a dialer.
      if (wsSockets.get(peer.id)?.size) {
        const pending = notifications.get(peer.id);
        notifications.set(peer.id, !kind || pending === null ? null : (pending ?? new Set<string>()).add(kind));
        notificationTimer ??= setTimeout(flushNotifications, changeWindowMs);
      }
      const job = jobs.get(peer.id);
      if (peer.remote && !job?.failures) schedule(peer, changeWindowMs, kind ? [kind] : undefined);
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
    unmap?.();
    unmap = undefined;
    mapped = '';
    unpublish?.();
    unpublish = undefined;
    relayState = '';
    clearTimeout(notificationTimer);
    notificationTimer = undefined;
    notifications.clear();
    events.clear();
    mesh.clear();
    nearbyRoutes.clear();
    wakeAt.clear();
    wakeFailures.clear();
    unlinkedSince.clear();
    discoveredAt.clear();
    discoveryRefreshAt = 0;
    stopDiscovery?.();
    nearby.clear();
    for (const id of jobs.keys()) cancelJob(id);
    for (const sockets of wsSockets.values()) for (const ws of sockets) { try { ws.close(); } catch {} }
    wsSockets.clear();
    lastSeen.clear();
    clearTimeout(timeout);
    clearTimeout(inviteTimer);
    clearTimeout(meshRetryTimer);
    meshRetryTimer = undefined;
    meshRetryCount = 0;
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
    emitStatus();
  }

  function externalEndpoints() {
    if (!listener || mode === 'lan') return [];
    return [...new Set([publicEndpoint, mapped, relay.relayAddress(relayHost, fingerprint)].filter(Boolean).filter(allowedRoute))];
  }

  function boundEndpoints(): string[] {
    const endpoints = bound.map(ip => formatEndpoint(ip, listeners.get(ip)!.port));
    endpoints.splice(1, 0, ...externalEndpoints());
    return endpoints;
  }

  function invitationEndpoints(): string[] {
    const hosts = [bound[0], bound.find(globalIpv6), bound.find(tailscale), ...bound].filter(Boolean);
    const direct = [...new Set(hosts)].map(ip => formatEndpoint(ip, listeners.get(ip)!.port));
    direct.splice(1, 0, ...externalEndpoints());
    return direct.slice(0,4);
  }

  function rememberPlatform(peer: Peer, platform: unknown) {
    if (typeof platform !== 'string' || !['PC','Android','iOS'].includes(platform) || peer.platform === platform) return false;
    peer.platform = platform;
    return true;
  }
  const discoveredAt = new Map<string, number>();
  let discoveryRefreshAt = 0;
  function refreshDiscovery() {
    if (Date.now() < discoveryRefreshAt) return;
    discoveryRefreshAt = Date.now() + 10000;
    try { retire?.refresh?.(); } catch {}
  }
  function rediscovered(pin: string, hints: string[]) {
    const peer = identity?.peers.find(item => item.remote?.fingerprint === pin);
    const routes = group.candidates('', hints, [], network.port === 0).filter(value => hints.includes(value));
    if (routes.length) nearbyRoutes.set(pin, routes);
    if (Date.now() < (discoveredAt.get(pin) ?? 0)) return;
    discoveredAt.set(pin, Date.now() + 2000);
    if (peer?.remote && !jobs.get(peer.id)?.wsOpen) {
      trace('rediscovered', pin);
      schedule(peer);
    } else if (!peer) {
      wakeAt.delete(pin);
      wakeFailures.delete(pin);
      connectGroup();
    }
  }

  function mergePhoneAddresses(peer: Peer, raw: unknown) {
    if (!Array.isArray(raw)) return;
    const next = [...new Set(raw.filter(ip => typeof ip === 'string' && routable(ip)))].slice(0, 24);
    if (next.join() !== peer.phoneAddresses.join() && directory) {
      peer.phoneAddresses = next;
      saveDirectory(directory);
    }
  }

  function connectionPath(endpoint: string) {
    if (!URL.canParse('https://' + endpoint)) return 'incoming';
    const host = new URL('https://' + endpoint).hostname.replace(/^\[|\]$/g, '');
    if (/^dk-[a-f0-9]{32}[.]/.test(host)) return 'relay';
    if (tailscale(host)) return 'private';
    if (lan(host)) return 'lan';
    return 'direct';
  }

  function members() {
    const now = Date.now();
    const peerList = directory?.peers.map(peer => {
      const { id, label, needsReview: review, remote } = peer;
      const report = reports.get(id);
      const job = jobs.get(id);
      const inboundWs = (wsSockets.get(id)?.size ?? 0) > 0;
      const outboundWs = !!job?.wsOpen;
      const realtime = inboundWs || outboundWs;
      const seenAt = lastSeen.get(id) ?? 0;
      const connected = !!listener && (realtime || (seenAt > 0 && now - seenAt < 90_000 && !job?.failures));
      const platform = peer.platform || report?.platform || (label.startsWith('iOS') ? 'iOS' : label.startsWith('Android') ? 'Android' : label.startsWith('PC') ? 'PC' : 'Pocket');
      const name = remote && peer.platform ? peer.platform + ' · ' + remote.fingerprint.slice(0, 6) : label;
      return {
        id,
        label: peer.alias || name,
        alias: peer.alias,
        outbound: !!remote,
        path: remote ? connectionPath(remote.endpoint) : 'incoming',
        platform,
        needsReview: review,
        pending: requests.has(id),
        connected,
        realtime,
        syncing: !!job?.running,
        lastSyncAt: report?.lastSyncAt,
        lastError: report?.issue,
        memberPin: memberPin(peer),
        otherMembers: report?.otherMembers,
        conflicts: report?.conflicts.length,
        modelConflict: report?.conflicts.find(row => row.scope.kind === 'model'),
      };
    }) ?? [];
    const unique = new Map<string, typeof peerList[number]>();
    for (const row of peerList) {
      const key = row.memberPin || row.id;
      const other = unique.get(key);
      if (!other) { unique.set(key, row); continue; }
      // Old installations can have separate incoming and outgoing grants.
      const preferred = row.realtime || (!other.connected && row.connected) ? row : other;
      const conflictPeer = row.modelConflict ? row : other.modelConflict ? other : undefined;
      unique.set(key, { ...preferred, modelConflict: conflictPeer?.modelConflict && { ...conflictPeer.modelConflict, peerId: conflictPeer.id }, pending: row.pending || other.pending, syncing: row.syncing || other.syncing,
        lastSyncAt: Math.max(row.lastSyncAt ?? 0, other.lastSyncAt ?? 0) || undefined });
    }
    return [...unique.values()];
  }

  function status() {
    if (listener && expiresAt && Date.now() >= expiresAt) stop();
    if (refreshBindings) refreshBindings(interfaces());
    const pending = [...requests.values()][0];
    const paired = !!json(settings.root, file)?.sealed;
    const available = listener ? bound : interfaces();
    const peerList = members();
    const onlineCount = peerList.filter(p => p.connected).length;
    const realtime = peerList.some(p => p.realtime);
    const syncing = peerList.some(p => p.syncing);
    return {
      discovering: !!stopDiscovery,
      nearby: [...nearby].map(([endpoint, fingerprint]) => ({ endpoint, fingerprint })),
      outbound: !!selected()?.remote,
      conflicts: reports.get(directory?.selected ?? '')?.conflicts ?? [],
      peers: peerList,
      onlineCount,
      totalCount: peerList.length,
      realtime,
      syncing,
      paused,
      groupId: directory?.mesh?.id,
      selected: directory?.selected,
      group: directory?.group ?? true,
      addresses: available,
      endpoints: listener ? bound.map(ip => formatEndpoint(ip, listeners.get(ip)!.port)) : [],
      relayHost,
      mode, nat, mapped, publicEndpoint, externalEndpoints: externalEndpoints(),
      relayReady: !!relayState,
      relayEndpoint: listener ? relay.relayAddress(relayHost,fingerprint) : '',
      tailscale: available.filter(tailscale),
      running: !!listener,
      paired,
      needsReview,
      message,
      scopes,
      automatic,
      fingerprint,
      pin: pin || undefined,
      ...(listener ? {
        address,
        port: listener.port,
        expiresAt,
        invite: invite || undefined,
        pairingPhase: invite ? 'waiting' : Date.now() < phaseUntil ? pairingPhase : undefined,
      } : {}),
      ...(pending ? { pending: { id: pending.id, summary: (directory?.peers.find(p => p.id === pending?.owner)?.label ?? '') + ' · ' + pending.summary } } : {}),
    };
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
          stored.peers = [{ id, deviceHash: stored.deviceHash, label: 'Pocket · ' + id.slice(0, 6), phoneAddresses, scopes: modelGrants(scopes), automatic, needsReview }];
          delete stored.deviceHash;
        }
        if (!Array.isArray(stored.peers) || !stored.peers.some((p: Peer) => p.id === stored.selected) ||
            !stored.peers.every((p: Peer) => /^[a-f0-9]{64}$/.test(p.deviceHash) && Array.isArray(p.scopes))) throw Error();
        // Older directories may have deliberately different grants or an inactive member.
        const ranges = stored.peers.map((peer: Peer) => savedScopes(peer.scopes));
        const shared = categories.filter(kind => ranges.every((range: string[]) => range.includes(kind)));
        const auto = stored.peers.every((peer: Peer) => peer.automatic);
        const review = stored.peers.some((peer: Peer, index: number) => peer.needsReview || ranges[index].length !== shared.length || peer.automatic !== auto)
          || (!stored.group && stored.peers.length > 1);
        stored.group = true;
        for (const peer of stored.peers) Object.assign(peer, { scopes: shared, automatic: auto, needsReview: review });
        directory = stored;
        selectOptions(selected());
        return directory;
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ERR_DESKET_KEYCHAIN') throw error;
        throw Error('本机配对凭据无法解密或格式无效，原文件已保留');
      }
    }
  }

  async function loadIdentity(): Promise<Identity> {
    const existing = readDirectory();
    if (existing) return existing;
    // Resolve Keychain authorization locally before a remote pairing request can time out.
    settings.safe.prepareEncryption?.();
    const generated = await require('selfsigned').generate([{ name: 'commonName', value: 'Desket Pocket' }], {
      keyType: 'ec', curve: 'P-256', algorithm: 'sha256', notBeforeDate: new Date(Date.now() - 86400_000),
      notAfterDate: new Date(Date.now() + 5 * 365 * 86400_000),
      extensions: [{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true },
        { name: 'extKeyUsage', serverAuth: true }],
    });
    return { cert: generated.cert, key: generated.private, peers: [], selected: '', group: true };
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
    invite = invitationEndpoints().join(',') + '#' + fingerprint + '.' + code;
    clearTimeout(inviteTimer);
    inviteTimer = setTimeout(() => { invite = inviteHash = pin = ''; }, lifetime);
  }

  async function handle(route: string, input: Record<string, unknown>, token: string, outbound?: Peer) {
    if (!identity || !listener || (expiresAt && Date.now() >= expiresAt)) return { error: '会话已结束' };
    if (route === 'challenge' || route === 'member' || route === 'wake') {
      if (needsReview || !automatic || !identity.mesh) throw Error('设备组暂不可用');
      const answer = mesh.answer(identity.mesh, fingerprint, token, route, input);
      if (answer) return answer;
      const existing = identity.peers.find(item => item.remote?.fingerprint === token) ??
        identity.peers.find(item => item.member === token);
      if (route === 'wake') {
        if (!existing?.remote || !existing.automatic || existing.needsReview) throw Error('设备未获授权');
        const hints = Array.isArray(input.endpoints) ? input.endpoints.slice(0, 4) : [];
        rediscovered(token, hints);
        return { ok: true };
      }
      if (existing?.remote) throw Error('设备已加入');
      const device = secret();
      const peer = { id: existing?.id ?? randomUUID(), member: token, deviceHash: digest(device).toString('hex'), label: 'Desket · ' + token.slice(0, 6),
        phoneAddresses: [], scopes: [...scopes], automatic, needsReview: false };
      saveDirectory({ ...identity, peers: [...identity.peers.filter(item => item !== existing), peer] });
      lastSeen.set(peer.id, Date.now());
      changed();
      emitStatus();
      return { token: device };
    }
    if (route === 'pair' || route === 'pin') {
      if (!invite || !(route === 'pin' ? pin && token === pin : allowed(token, inviteHash))) {
        return { error: '邀请无效或已使用' };
      }
      const device = secret();
      const id = randomUUID();
      const platform = ['Android', 'iOS', 'PC'].includes(String(input.platform)) ? String(input.platform) : 'Pocket';
      const peer: Peer = { id, deviceHash: digest(device).toString('hex'), label: platform + ' · ' + id.slice(0, 6),
        phoneAddresses: [], scopes: [...scopes], automatic, needsReview: route === 'pin' };
      const incoming = (route === 'pair' && (input.mesh as { self?: string })?.self)
        ? (input.mesh as { self: string; id?: string; endpoints?: string[]; epochs?: Record<string, number> })
        : undefined;
      if (incoming) {
        if (typeof incoming.self !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(incoming.self) || incoming.self === fingerprint) {
          throw Error('入组身份无效');
        }
        const otherPeers = identity.peers.filter(p => memberPin(p) !== incoming.self);
        if (identity.mesh?.id && incoming.id && incoming.id !== identity.mesh.id && otherPeers.length > 0) {
          throw Error('设备已在其他设备组中');
        }
        mesh.accept(identity, fingerprint, { ...incoming, peers: [], removed: [] }, undefined, false, true);
        peer.member = incoming.self;
      }
      const keptPeers = incoming
        ? identity.peers.filter(p => memberPin(p) !== incoming.self)
        : identity.peers;
      saveDirectory({ ...identity, selected: id, peers: [...keptPeers, peer] });
      mergePhoneAddresses(peer, input.addresses);
      lastSeen.set(id, Date.now());
      changed();
      invite = inviteHash = pin = '';
      pairingPhase = 'connecting';
      phaseUntil = Date.now() + 15_000;
      updateExpiry();
      message = peer.needsReview ? '请确认同步范围' : '设备已加入设备组';
      emitStatus();
      return { token: device, addresses: boundEndpoints(), mesh: peer.member ? packet() : undefined };
    }
    const peer = outbound ?? authenticate(token);
    if (!peer) return { error: '设备授权已失效，请重新加入设备组' };
    return handleMember(peer, route, input, !!outbound);
  }

  async function handleMember(peer: Peer, route: string, input: Record<string, unknown>, outbound: boolean) {
    const { scopes, needsReview } = peer;
    const automatic = outbound || peer.automatic;
    if (route === 'leave') {
      setTimeout(() => removePeerLocally(peer, input.pin), 50);
      return { ok: true };
    }
    if (route === 'hello') {
      lastSeen.set(peer.id, Date.now());
      if (['PC', 'iOS', 'Android'].includes(String(input.platform))) {
        const prev = reports.get(peer.id);
        reports.set(peer.id, { ...prev, conflicts: prev?.conflicts ?? [], platform: String(input.platform), lastSyncAt: Date.now() });
      }
      if (!outbound && rememberPlatform(peer, input.platform)) saveDirectory(identity!);
      if (!outbound) rememberGroup(input.mesh, peer);
      mergePhoneAddresses(peer, input.addresses);
      if (peer.id === identity.selected && pairingPhase === 'connecting') {
        pairingPhase = 'connected';
        phaseUntil = Date.now() + 8_000;
      }
      emitStatus();
      const membership = !needsReview && automatic && identity.mesh ? packet() : undefined;
      const unchanged = membership && input.knownMesh && input.knownMesh === meshRevision(membership);
      return { mesh: unchanged ? undefined : membership, addresses: boundEndpoints(), scopes: needsReview ? [] : modelGrants(scopes), automatic: !needsReview && automatic, needsReview, cursor: revision(peer.id), peerId: peer.id, group: identity.group, otherMembers: identity.peers.length - 1, capabilities: ['ws', 'turns', 'multiReply', 'careSnapshot', 'careAction', 'binary', 'objects', 'revisions', 'modelKeysV1'], platform: 'PC' };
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
    if (route === 'revisions') {
      const checks = input.checks;
      if (!Array.isArray(checks) || !checks.length || checks.length > desktop.revisionBatchSize) throw Error('同步范围无效');
      const matches = checks.map(check => {
        const scope = scopeOf(check?.scope);
        if (!scopes.includes(scope.kind) || typeof check.revision !== 'string') throw Error('同步范围无效');
        try {
          guard(scope, false);
          return readPocketData(settings, scope).revision === check.revision;
        } catch { return false; }
      });
      return { matches };
    }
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
    if (route === 'modelkeys') {
      const current = generation, epoch = epochs.get(peer.id);
      let response: Record<string, unknown> = {};
      const run = () => {
        if (!enabled(peer) || generation !== current || epoch !== epochs.get(peer.id) || peer.needsReview || !peer.automatic ||
          !peer.scopes.includes('model')) throw Error('模型配置同步已关闭');
        try { response = require('./model-keys.cjs').exchange(settings, input); }
        catch { throw Error('模型服务或密钥已变化，请稍后同步'); }
      };
      if (input.op === 'put') {
        if (hooks.write) await hooks.write(run, { kind: 'model' }); else run();
        changed('model', peer.id);
      } else run();
      return response;
    }
    if (route === 'credentials') {
      if (!scopes.includes('model') || pending) throw Error('请在电脑开启模型配置同步并处理待确认事项');
      pending = { owner: peer.id, id: randomUUID(), scope: { kind: 'model' }, ...prepareCredential(settings, input) };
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
      const updatedAt = scopeUpdatedAt.get(scope.kind) ?? 0;
      return route === 'read' ? { revision, value, ...(updatedAt ? { updatedAt } : {}) } : { revision };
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
    const initial = interfaces();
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
      websocket: {
        open(ws) {
          const data = ws.data as { peerId?: string; gen?: number };
          const peer = identity?.peers.find(item => item.id === data?.peerId);
          if (!data?.peerId || data.gen !== generation || !peer) {
            ws.close();
            return;
          }
          let set = wsSockets.get(data.peerId);
          if (!set) { set = new Set(); wsSockets.set(data.peerId, set); }
          set.add(ws);
          ws.send(JSON.stringify({ type: 'events.ready', v: 1 }));
          lastSeen.set(data.peerId, Date.now());
          trace('inbound', memberPin(peer) ?? data.peerId);
          emitStatus();
        },
        message(ws, raw) {
          const data = ws.data as { peerId?: string; gen?: number };
          if (!data?.peerId || data.gen !== generation) { ws.close(); return; }
          lastSeen.set(data.peerId, Date.now());
          try {
            const text = typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
            if (text.length > 8192) return;
            const parsed = JSON.parse(text);
            if (parsed?.type === 'ping') { ws.send(JSON.stringify({ type: 'pong' })); return; }
            if (parsed?.type === 'removed') {
              const peer = identity?.peers.find(item => item.id === data.peerId);
              if (peer) removePeerLocally(peer, parsed.by);
              return;
            }
            // Legacy dialers also send a hint before pushing. Relay only after commit.
            const peer = identity?.peers.find(item => item.id === data.peerId);
            if (peer && parsed && wsSockets.get(peer.id)?.has(ws)) receiveFrame(peer, ws, parsed);
          } catch { /* ignore invalid ws payload */ }
        },
        close(ws) {
          const data = ws.data as { peerId?: string; gen?: number };
          if (!data?.peerId || data.gen !== generation) return;
          const set = wsSockets.get(data.peerId);
          if (set) {
            set.delete(ws);
            if (!set.size) wsSockets.delete(data.peerId);
          }
          if (!set?.size && !jobs.get(data.peerId)?.wsOpen) lastSeen.delete(data.peerId);
          emitStatus();
        },
      },
      async fetch(request, server) {
        const pathname = new URL(request.url).pathname;
        const auth = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43}|\d{8})$/)?.[1];
        if (!auth || current !== generation ||
            (pathname === '/desket/v1/pin' && network.port && (!ipv4Lan(server.requestIP(request)?.address ?? '') || server.requestIP(request)?.address === hostname)) ||
            (mode === 'lan' && !lan(server.requestIP(request)?.address ?? '')) ||
            !network.local(server.requestIP(request)?.address ?? '', hostname) ||
            request.headers.has('origin')) {
          return respond({ error: '无效的设备请求' }, 403);
        }
        if (pathname === '/desket/v1/ws') {
          if (request.method !== 'GET') return respond({ error: '无效的设备请求' }, 403);
          const peer = authenticate(auth);
          if (!peer || peer.needsReview || !identity || !listener || (expiresAt && Date.now() >= expiresAt)) {
            return respond({ error: '设备未获授权', revoked: !peer }, 403);
          }
          const upgraded = server.upgrade(request, { data: { peerId: peer.id, gen: current } });
          if (upgraded) return undefined as unknown as Response;
          return respond({ error: '长连接升级失败' }, 400);
        }
        if (pathname === '/desket/v1/resources/object') {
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
          if (!hooks.resources?.handleObject || !scopes.some(kind => kind === 'characters' || kind === 'collections')) {
            return respond({ error: '请在电脑启用资源同步' }, 400);
          }
          server.timeout(request, 600);
          try {
            return await hooks.resources.handleObject(request, scopes, peer.id);
          } catch (failure) {
            const detail = failure instanceof Error && /^[\u4e00-\u9fff]/.test(failure.message) ? failure.message : '对象传输失败';
            return respond({ error: detail.slice(0, 180) }, 400);
          }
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
        const route = /^\/desket\/v1\/(challenge|member|wake|pair|pin|leave|hello|changes|read|revision|revisions|push|apply|status|cancel|resources|modelkeys|credentials|groups|messages|care)$/.exec(pathname)?.[1];
        const contentType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
        if (!route || request.method !== 'POST' || contentType !== 'application/json') {
          return respond({ error: '无效的设备请求' }, 403);
        }
        if (route === 'pin') {
          if (tailscale(hostname) || hostname.includes(':')) return respond({ error: 'Tailscale 或 IPv6 配对请使用扫码或完整邀请' }, 403);
          if (!pin || auth !== pin) {
            if (pin && ++attempts >= 5) { pin = ''; message = '临时码已暂停，请扫码或重新开启配对'; }
            return respond({ error: '临时码无效' }, 403);
          }
        } else if (!['challenge', 'member', 'wake'].includes(route) && !(route === 'pair' ? allowed(auth, inviteHash) : authenticate(auth))) return respond({ error: '设备未获授权', revoked: route !== 'pair' }, 403);
        try {
          const input = await readBoundedJson(request);
          if (current !== generation || !input || typeof input !== 'object' || Array.isArray(input)) throw Error();
          if (route === 'changes') {
            server.timeout(request, 100);
            const peer = authenticate(auth);
            if (!peer || peer.needsReview) return respond({ error: '设备未确认', revoked: !peer }, 403);
            const query = input as Record<string, unknown>;
            return respond(await waitForChange(peer, query.cursor, request.signal, query.scoped === true));
          }
          return respond(await handle(route, input as Record<string, unknown>, auth));
        } catch (failure) {
          const isChinese = failure instanceof Error && /^[\u4e00-\u9fff]/.test(failure.message);
          if (!isChinese) console.error('[pocket-sync]', route, failure);
          const detail = isChinese ? failure.message : '同步数据校验失败';
          const revoked = !!(failure && typeof failure === 'object' && 'revoked' in failure && (failure as { revoked?: boolean }).revoked === true);
          return respond({ error: detail.slice(0, 180), ...(revoked ? { revoked: true } : {}) }, revoked ? 403 : 400);
        }
      },
    });
    const available = interfaces();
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
      nearbyRoutes.clear();
      discoveredAt.clear();
      wakeAt.clear();
      bound = active;
      address = bound[0];
      listener = listeners.get(address)!;
      if (invite) invite = invite.replace(/^[^#]+/, invitationEndpoints().join(','));
      retire?.();
      const broadcast = bound.filter(lan);
      retire = undefined;
      if (broadcast.length && network.port) {
        try {
          retire = group.presence(fingerprint, listener.port, (name, endpoints) => {
            const salt = name.split('-')[1];
            for (const row of identity?.mesh?.peers ?? []) {
              if (group.alias(row.pin, salt) !== name) continue;
              rediscovered(row.pin, endpoints);
            }
          });
        } catch { /* Cached addresses work without multicast. */ }
      }
      if (identity) {
        publish();
        for (const job of jobs.values()) {
          job.failures = 0;
          job.routeOffset = 0;
          job.nextProbe = 0;
          job.fullRequested = true;
        }
        for (const peer of identity.peers) if (peer.remote) schedule(peer, 0);
        persist(); changed();
      }
    }
    refreshBindings = updateBindings;
    updateBindings(available);
    if (!listener) throw Error('同步地址暂时不可用');
    identity = credentials;
    publish();
    connectGroup();
    for (const peer of identity.peers) if (peer.remote) schedule(peer);
    if (!credentials.peers.length) issueInvite();
    updateExpiry();
    paused = false;
    persist();
    message = needsReview ? '请确认同步范围' : credentials.peers.length ? '已向信任设备开放同步' : '等待新设备加入';
  }

  async function resume() {
    if (refreshBindings) { refreshBindings(interfaces()); connectGroup(); return; }
    if (paused || !json(settings.root, file)?.sealed) return;
    const peers = readDirectory();
    if (!peers?.peers.some(p => !p.needsReview && p.automatic)) return;
    const available = interfaces();
    if (available.length) await start(available[0], true);
  }

  async function command(name: string, input: { mode?: string; nat?: boolean; alias?: string; invite?: string; endpoint?: string; fingerprint?: string; code?: string; choice?: object; address?: string; id?: string; group?: boolean; scopes?: string[]; automatic?: boolean }) {
    if (listener && expiresAt && Date.now() >= expiresAt) stop();
    if (name !== 'pocket-forget' && !directory && json(settings.root, file)?.sealed) readDirectory();
    const pending = [...requests.values()][0];
    switch (name) {
      case 'pocket-status': break;
      case 'pocket-discover': {
        stopDiscovery?.();
        nearby.clear();
        const own = interfaces().map(ip => formatEndpoint(ip, network.port));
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
        invite = inviteHash = pin = '';
        const current = identity!;
        const split = invitation.indexOf('#');
        if (split > 0) invitation = invitation.slice(0, split).split(',').filter(allowedRoute).join(',') + invitation.slice(split);
        const remote = await desktop.connect(invitation, [fingerprint], network.port === 0, input.endpoint ? input.code : undefined, input.endpoint ? undefined : packet());
        stopDiscovery?.();
        nearby.clear();
        if (identity !== current) throw Error('同步设置已变更');
        const id = randomUUID();
        const peer = { id, remote, label: 'Desket · ' + remote.fingerprint.slice(0, 6), deviceHash: digest(secret()).toString('hex'),
          phoneAddresses: [], scopes: [...scopes], automatic, needsReview: false };
        if (remote.mesh) {
          mesh.accept(current, fingerprint, remote.mesh, remote.fingerprint, false, true);
          delete remote.mesh;
        }
        const kept = current.peers.filter(p => memberPin(p) !== remote.fingerprint);
        saveDirectory({ ...current, selected: id, peers: [...kept, peer] });
        connectGroup();
        invite = inviteHash = pin = '';
        pairingPhase = undefined;
        updateExpiry();
        changed();
        emitStatus();
        message = '已加入设备组';
        break;
      }
      case 'pocket-exchange': {
        if (!identity || !listener) throw Error('请先开启设备同步');
        changed();
        connectGroup();
        let triggered = false;
        for (const peer of identity.peers) {
          if (!peer.remote || !enabled(peer) || peer.needsReview) continue;
          if (jobs.get(peer.id)?.running) continue;
          cancelJob(peer.id);
          const job = { controller: new AbortController(), failures: 0 };
          jobs.set(peer.id, job);
          void exchange(peer, job, input.id === peer.id ? input.choice : undefined);
          triggered = true;
        }
        message = triggered ? '正在同步' : '已通知组内设备同步';
        break;
      }
      case 'pocket-cancel-invite':
        if (invite && input.invite?.split('#')[1] === invite.split('#')[1]) {
          clearTimeout(inviteTimer);
          invite = inviteHash = pin = '';
          if (!identity?.peers.length) stop();
        }
        break;
      case 'pocket-invite':
        if (pending || needsReview) throw Error('请先处理待确认事项');
        if (!listener) await start(input.address ?? '');
        issueInvite();
        pin = '';
        break;
      case 'pocket-relay': {
        const host = input.address?.trim().toLowerCase() ?? '';
        if (host && !relay.validRelay(host)) throw Error('请填写有效的中继域名');
        const endpoint = input.endpoint?.trim().toLowerCase() ?? '';
        if (endpoint && !group.candidates('', [], [endpoint]).includes(endpoint)) throw Error('请核对公网地址和端口');
        const previous = { relayHost, nat, publicEndpoint, mode };
        mode = input.mode === 'lan' || input.mode === 'direct' ? input.mode : 'auto';
        relayHost = host;
        publicEndpoint = endpoint;
        nat = input.nat === true;
        try { persist(); } catch (error) {
          ({ relayHost, nat, publicEndpoint, mode } = previous);
          throw error;
        }
        if (mode !== previous.mode) {
          refreshBindings?.(interfaces());
          for (const peer of identity?.peers ?? []) {
            invalidate(peer.id);
            if (peer.remote) schedule(peer, 0);
          }
        }
        publish();
        if (invite) invite = invitationEndpoints().join(',') + invite.slice(invite.indexOf('#'));
        changed();
        break;
      }
      case 'pocket-device': {
        const peer = directory?.peers.find(row => row.id === input.id);
        if (!directory || !peer || typeof input.alias !== 'string' || input.alias.length > 48 || /[\x00-\x1f]/.test(input.alias)) throw Error('请核对设备名称');
        const endpoint = input.endpoint?.trim();
        if (endpoint) {
          if (!peer.remote || !allowedRoute(endpoint) || !group.candidates(endpoint, [], [], network.port === 0).includes(endpoint)) throw Error('无效的设备地址');
          await desktop.client({...peer.remote,endpoint}).post('hello', {platform:'PC'});
          if (!directory.peers.includes(peer)) throw Error('设备已移出组');
        }
        const previous = { alias: peer.alias, endpoint:peer.remote?.endpoint };
        peer.alias = input.alias.trim();
        if (endpoint && peer.remote) peer.remote.endpoint = endpoint;
        try { saveDirectory(directory); } catch (error) {
          peer.alias = previous.alias;
          if (peer.remote && previous.endpoint) peer.remote.endpoint = previous.endpoint;
          throw error;
        }
        if (endpoint && endpoint !== previous.endpoint) {
          cancelJob(peer.id);
          schedule(peer, 0);
        }
        break;
      }
      case 'pocket-select': {
        if (!directory || !directory.peers.some(p => p.id === input.id)) throw Error('请核对设备和待确认事项');
        saveDirectory({ ...directory, selected: input.id!, group: true });
        invite = inviteHash = pin = '';
        pairingPhase = undefined;
        if (listener) updateExpiry();
        changed();
        message = '已切换手动操作的设备';
        break;
      }
      case 'pocket-start': await start(input.address ?? ''); break;
      case 'pocket-options': {
        if (!Array.isArray(input.scopes) || typeof input.automatic !== 'boolean') throw Error('同步设置无效');
        const next = categories.filter(kind => input.scopes!.includes(kind));
        const target = selected();
        if (target && directory) {
          saveDirectory({ ...directory, group: true, peers: directory.peers.map(peer =>
            ({ ...peer, scopes: next, automatic: input.automatic!, needsReview: false })) });
          reports.clear();
          for (const [id, request] of requests) {
            if (!next.includes(request.scope.kind)) requests.delete(id);
          }
        } else persist({ scopes: next, automatic: input.automatic, needsReview: false });
        scopes = next;
        automatic = input.automatic;
        needsReview = false;
        pairingPhase = undefined;
        message = '同步设置已保存';
        if (listener && identity?.peers.length) updateExpiry();
        changed();
        emitStatus();
        break;
      }
      case 'pocket-stop': stop(); paused = true; persist(); emitStatus(); message = '已暂停同步'; break;
      case 'pocket-forget': {
        if (!directory && json(settings.root, file)?.sealed) readDirectory();
        const targetPeer = (input.id ? directory?.peers.find(p => p.id === input.id) : undefined) ?? selected();
        const targetId = targetPeer?.id ?? directory?.selected ?? '';
        const targetPin = targetPeer ? memberPin(targetPeer) : undefined;
        const matched = directory?.peers.filter(p => p.id === targetId || (!!targetPin && memberPin(p) === targetPin)) ?? [];
        if (matched.length) await notifyPeersRemoved(matched);
        if (directory && targetPeer && directory.peers.some(item => item.id !== targetId && (!targetPin || memberPin(item) !== targetPin))) {
          if (targetPin && directory.mesh) {
            mesh.forget(directory, targetPin);
          }
          reports.delete(targetId);
          const peers = directory.peers.filter(p => p.id !== targetId && (!targetPin || memberPin(p) !== targetPin));
          const nextSelected = peers.some(p => p.id === directory!.selected) ? directory.selected : peers[0].id;
          saveDirectory({ ...directory, selected: nextSelected, peers });
          require('node:fs').rmSync(file + '.bak', { force: true });
          requests.delete(targetId);
          outcomes.delete(targetId);
          revisions.delete(targetId);
          lastChange.delete(targetId);
          if (listener) updateExpiry();
          changed();
          emitStatus();
          message = '已将设备移出设备组';
          break;
        }
        clearPairing();
        emitStatus();
        message = '已退出设备组';
        break;
      }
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
        emitStatus();
        break;
      }
      default: throw Error('未知同步命令');
    }
    return status();
  }
  function summary() {
    const paired = !!json(settings.root, file)?.sealed;
    if (!paired) return { configured: false, running: false, onlineCount: 0, totalCount: 0, realtime: false, syncing: false, paused, needsReview: false, hasPending: false, peers: [] };
    const peers = members().map(({ id, label, platform, connected, realtime, syncing, pending, lastSyncAt }) =>
      ({ id, label, platform, connected, realtime, syncing, pending, lastSyncAt }));
    const onlineCount = peers.filter(peer => peer.connected).length;
    const realtime = peers.some(peer => peer.realtime);
    const syncing = peers.some(peer => peer.syncing);
    return {
      configured: true,
      running: !!listener,
      automatic,
      paused,
      onlineCount,
      totalCount: peers.length,
      realtime,
      syncing,
      needsReview,
      hasPending: requests.size > 0,
      peers,
    };
  }
  return { command, stop, resume, changed, sendEvent, receiveEvent, checkTurn, reserveTurn, summary };
}

module.exports = { createPocketSync };
