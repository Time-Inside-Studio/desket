// @ts-nocheck — Existing JavaScript contracts need explicit types.
const crypto = require('node:crypto'),
  Adapters = require('./bot-adapters.cjs'),
  Events = require('./important-events.cjs'),
  Sentences = require('./sentence-output.js');
const DISCOVERY_MS = 3 * 60_000; // Temporary gateway and single-use code lifetime.
class BotRuntime {
  constructor(
    companion,
    {
      adapter,
      chat,
      generate,
      canGenerate = () => true,
      available = () => true,
      canSend,
      onJournal = () => {},
      onStop = () => {},
      claimConnection = () => () => {},
      random = Math.random,
      clock = Date.now,
      timers = { setTimeout, clearTimeout },
      diagnostics,
      diagnosticScope = {},
    } = {},
  ) {
    this.c = companion;
    this.diagnostics = diagnostics;
    this.diagnosticScope = diagnosticScope;
    this.diagnosticFailures = new Map();
    this.adapter = adapter || Adapters.create(companion.store.data.qq.adapter);
    this.claimConnection = claimConnection;
    this.chat = chat;
    this.generate = generate;
    this.canGenerate = canGenerate;
    this.available = available;
    this.canSend = canSend || (() => this.available());
    this.onJournal = onJournal;
    this.random = random;
    this.now = clock;
    this.timers = timers;
    this.sendTimer = null;
    this.onStop = onStop;
    this.connected = false;
    this.error = '';
    this.processing = false;
    this.flushing = false;
    this.version = 0;
    this.nextCheck = 0;
    this.controllers = new Set();
    this.wakePending = false;
    this.healthTask = null;
    this.flushTask = null;
    this.pending = new Set();
    this.stopError = false;
    this.proactivePending = new Set();
  }
  get paused() {
    return !!this._paused;
  }
  record(code, { level = 'info', status = 'succeeded', details = {}, error, detached = true } = {}) {
    if (!this.diagnostics) return;
    if (level === 'error' || level === 'warn') {
      const now = Date.now(), previous = this.diagnosticFailures.get(code) || { time: 0, count: 0 };
      previous.count++;
      if (now - previous.time < 10000) { this.diagnosticFailures.set(code, previous); return; }
      details = { ...details, count: previous.count }; previous.count = 0; previous.time = now;
      this.diagnosticFailures.set(code, previous);
    }
    this.diagnostics.event(code, { module: 'bot', category: level === 'error' ? 'error' : 'state', level, status, scope: this.diagnosticScope, details, error, detached });
  }
  set paused(value) {
    if (!!value === this.paused) return;
    this._paused = !!value;
    this.c.onChange();
    if (value) this.cancelSendTimer();
    else this.wake();
  }
  cancelSendTimer() {
    if (this.sendTimer !== null) this.timers.clearTimeout(this.sendTimer);
    this.sendTimer = null;
  }
  scheduleSend(at) {
    this.cancelSendTimer();
    this.sendTimer = this.timers.setTimeout(
      () => {
        this.sendTimer = null;
        if (this.sendReady()) this.wake();
      },
      Math.max(1, at - this.now()),
    );
    this.sendTimer?.unref?.();
  }
  get data() {
    return this.c.store.data;
  }
  bound(q = this.data.qq) {
    return this.adapter.bound(q, this.c.secrets);
  }
  get receiver() {
    return this.adapter.receiver || this.adapter.bot;
  }
  workingState(enabled) {
    if (this.discovery) return 'identifying';
    if (!enabled) return 'disabled';
    if (!this.data.qq.enabled || !this.bound()) return 'unbound';
    if (this.error || this.c.store.fatal || this.stopError || this.adapter.bot?.connectionState === 'disconnected') return 'error';
    if (this.paused || !this.canSend()) return 'paused';
    return this.connected ? 'online' : 'connecting';
  }
  summary() {
    return { ...this.adapter.summary(this.data.qq, this.c.secrets), connected: this.connected, error: this.error };
  }
  track(promise) {
    const task = Promise.resolve(promise);
    this.pending.add(task);
    task.then(
      () => this.pending.delete(task),
      () => this.pending.delete(task),
    );
    return task;
  }
  async drain() {
    while (this.pending.size) await Promise.allSettled(this.pending);
    if (this.stopError) throw Error('事件监听释放失败');
  }
  request(name, body, externalSignal) {
    if (this.c.stopped) return Promise.reject(Error('角色连接已停止'));
    const controller = new AbortController(),
      version = this.version;
    this.controllers.add(controller);
    return this.track(
      (async () => {
        try {
          const signal = externalSignal ? AbortSignal.any([externalSignal, controller.signal]) : controller.signal;
          const result =
            typeof name === 'function'
              ? await name(signal)
              : await this.adapter.request(this.data.qq, this.c.secrets, name, body, signal);
          if (controller.signal.aborted || version !== this.version || this.c.stopped) throw Error('角色连接已停止');
          return result;
        } catch (error) {
          if (!controller.signal.aborted && version === this.version && !this.c.stopped) this.record('bot.request.failed', { level: 'error', status: 'failed', details: { method: typeof name === 'string' ? name : 'adapter-request' }, error, detached: false });
          throw error;
        } finally {
          this.controllers.delete(controller);
        }
      })(),
    );
  }
  async drainProactive() {
    await Promise.allSettled(this.proactivePending);
  }
  proactiveRequest(body) {
    const provider = this.c.proactiveService();
    const task = this.request(body, {}, provider?.sendSignal(this.c));
    this.proactivePending.add(task);
    task.then(
      () => this.proactivePending.delete(task),
      () => this.proactivePending.delete(task),
    );
    return task;
  }
  async endDiscovery(id) {
    const session = this.discovery;
    if (!session || (id && session.id !== id)) return;
    this.discovery = null;
    this.c.onChange();
    clearTimeout(session.timer);
    try { await session.adapter.stop(); } finally { session.release(); }
  }
  async discover() {
    const q = this.data.qq;
    if (this.adapter.id !== 'qq-official' || !q.appId || this.paused || this.bound())
      throw Error('请先保存未绑定的 QQ 官方连接和会话类型');
    const version = this.version;
    await this.endDiscovery();
    if (version !== this.version || this.c.stopped || this.discovery) throw Error('设置已改变，请重试');
    this.proof = null;
    const code = String(crypto.randomInt(10000000, 100000000));
    const session = this.discovery = {
      id: crypto.randomUUID(), code, since: Date.now(), adapter: Adapters.create('qq-official'),
      release: this.claimConnection(q), ready: false,
    };
    session.timer = setTimeout(() => this.track(this.endDiscovery(session.id)), DISCOVERY_MS);
    session.timer.unref?.();
    try {
      this.c.onChange();
      await session.adapter.start(q, this.c.secrets, {
        discovery: { code, since: session.since, found: targetId => {
          if (this.discovery === session && session.ready && !session.targetId && Date.now() < session.since + DISCOVERY_MS)
            session.targetId = targetId;
        } },
        onConnection: ready => { session.ready = ready; },
        onError: () => { session.failed = true; },
      });
      return { id: session.id };
    } catch (error) {
      await this.endDiscovery(session.id);
      throw error;
    }
  }
  stop() {
    this.proof = null;
    const discoveryClosing = this.endDiscovery();
    const wasConnected = this.connected;
    this.cancelSendTimer();
    this.onStop();
    this.version++;
    const adapter = this.adapter,
      releaseConnection = this.releaseConnection;
    this.releaseConnection = null;
    this.connected = false;
    if (wasConnected) this.record('bot.receiver.stopped', { status: 'stopped' });
    this.nextCheck = 0;
    this.c.cancel('proactive');
    for (const controller of this.controllers) controller.abort();
    const closing = Promise.resolve()
      .then(() => adapter.stop())
      .then(() => releaseConnection?.())
      .catch((error) => {
        this.record('bot.stop.failed', { level: 'error', status: 'failed', error });
        this.stopError = true;
      });
    this.receiverClosing = Promise.allSettled([this.receiverClosing, closing, discoveryClosing]).then(() => {});
    return this.track(this.receiverClosing);
  }
  sendReady() {
    return (
      !this.c.stopped && !this.c.store.fatal && !this.paused && this.canSend() && this.data.qq.enabled && this.bound()
    );
  }
  wake() {
    if (this.wakePending || this.c.stopped) return;
    this.wakePending = true;
    const version = this.version;
    queueMicrotask(() => {
      this.wakePending = false;
      if (this.c.stopped || this.c.store.fatal || this.paused || !this.data.qq.enabled || !this.bound()) return;
      // Generate and deliver independently: a later model request must not hold a finished reply.
      void this.pump().catch((error) => {
        if (this.c.stopped || version !== this.version) return;
        this.record('bot.receive.failed', { level: 'error', status: 'failed', error });
        this.error = '接收队列保存失败，已保留现有记录';
        this.c.onChange();
      });
      void this.flush().catch((error) => {
        if (this.c.stopped || version !== this.version) return;
        this.record('bot.queue.failed', { level: 'error', status: 'failed', error });
        this.error = '发送队列保存失败，请检查磁盘空间';
        this.c.onChange();
      });
    });
  }
  start() {
    return this.track(this.startReceiver());
  }
  async startReceiver() {
    const closing = this.stop(),
      version = this.version;
    await closing;
    if (this.c.stopped || version !== this.version || this.c.store.fatal) return;
    const id = this.data.qq.adapter || 'onebot-v11';
    if (this.adapter.id !== id) this.adapter = Adapters.create(id);
    if (!this.data.qq.enabled || !this.bound()) { this.record('bot.receiver.skipped', { details: { reason: !this.data.qq.enabled ? 'disabled' : 'unbound', kind: id } }); return; }
    this.record('bot.receiver.starting', { status: 'started', details: { kind: id } });
    try {
      this.error = '';
      this.releaseConnection = this.claimConnection(this.data.qq);
      await this.adapter.start(this.data.qq, this.c.secrets, {
        onMessage: (row) => version === this.version && this.receive(row),
        onError: (error) => {
          if (version !== this.version) return;
          if (error) this.record('bot.connection.failed', { level: 'warn', status: 'failed', details: { kind: id, reason: 'adapter-error' }, error });
          this.error = String(error);
          this.connected = false;
          this.nextCheck = 0;
          this.c.onChange();
          if (!error) this.wake();
        },
        onConnection: (connected) => {
          if (version !== this.version) return;
          if (this.connected !== connected) this.record('bot.connection.changed', { details: { kind: id, result: connected ? 'connected' : 'disconnected' } });
          this.connected = connected;
          this.nextCheck = 0;
          if (connected) {
            this.error = '';
            this.wake();
          }
          this.c.onChange();
        },
      });
      if (version !== this.version) return;
      this.record('bot.receiver.started', { details: { kind: id } });
      this.nextCheck = 0;
      if (id === 'onebot-v11' && require('./onebot.cjs').websocket(this.data.qq)) await this.health();
      if (version !== this.version) return;
      this.wake();
    } catch (error) {
      if (version !== this.version) return;
      this.record('bot.receiver.failed', { level: 'error', status: 'failed', details: { kind: id }, error });
      await this.adapter.stop();
      this.releaseConnection?.();
      this.releaseConnection = null;
      this.error = error.message;
    }
    if (version === this.version && !this.c.stopped) this.c.onChange();
  }
  async command(command, input = {}) {
    command = command.replace(/^bot:/, 'qq:');
    if (this.c.stopped) throw Error('角色连接已停止');
    if (command === 'qq:disable') {
      this.proof = null;
      const closing = this.stop();
      this.c.change((d) => {
        d.qq.enabled = false;
        d.qq.proactive = false;
      });
      await closing;
      return this.c.view();
    }
    if (command === 'qq:save') {
      const old = this.data.qq,
        id = input.adapter || old.adapter || 'onebot-v11',
        adapter = Adapters.create(id);
      const q = adapter.config(input, old);
      const keys = id === 'qq-official' ? ['qq-official-secret'] : ['qq', 'qq-events'];
      const values =
        id === 'qq-official'
          ? [input.clearSecret ? '' : input.appSecret || this.c.secrets.get(keys[0])]
          : [
              input.clearToken ? '' : input.token || this.c.secrets.get(keys[0]),
              input.clearSecret || input.clearEventSecret ? '' : input.eventSecret || this.c.secrets.get(keys[1]),
            ];
      if (values.some((value) => typeof value !== 'string' || value.length > 4000 || /[\r\n]/.test(value)))
        throw Error('机器人密钥格式无效');
      const previous = keys.map((key) => this.c.secrets.get(key));
      if (
        old.adapter !== 'qq-official' &&
        id === 'onebot-v11' &&
        previous[0] &&
        !input.token &&
        !input.clearToken &&
        new URL(q.baseUrl).origin !== new URL(old.baseUrl).origin
      )
        throw Error('桥接域名更换，请重新输入或清除访问令牌');
      if (
        id === 'qq-official' &&
        old.appId &&
        old.appId !== q.appId &&
        previous[0] &&
        !input.appSecret &&
        !input.clearSecret
      )
        throw Error('AppID 已改变，请重新填写 AppSecret');
      const secrets = { get: (key) => values[keys.indexOf(key)] || '' };
      if ((old.adapter || 'onebot-v11') !== id || !adapter.bound(q, secrets)) {
        q.binding = '';
        q.self = '';
        q.enabled = false;
        q.proactive = false;
      }
      this.proof = null;
      const closing = this.stop();
      try {
        keys.forEach((key, index) => this.c.secrets.set(key, values[index]));
        this.c.change((d) => {
          d.qq = q;
          if (!old.proactive && q.proactive) d.proactive.next = this.next(this.now(), q);
        });
      } catch (error) {
        keys.forEach((key, index) => this.c.secrets.set(key, previous[index]));
        await closing;
        await this.start();
        throw error;
      }
      await closing;
      this.adapter = adapter;
      await this.start();
      return this.c.view();
    }
    if (command === 'qq:discover') return this.discover();
    if (command === 'qq:discover-cancel') {
      if (input.id) await this.endDiscovery(input.id);
      return {ok:true};
    }
    if (command === 'qq:discover-status') {
      const session = this.discovery;
      if (!session || session.id !== input.id) return { expired:true };
      const expired = session.failed || Date.now() >= session.since + DISCOVERY_MS;
      if (expired || session.targetId) {
        await this.endDiscovery(session.id);
        return expired ? {expired:true} : {targetId:session.targetId};
      }
      return session.ready ? {code:session.code} : {};
    }
    if (command === 'qq:test') {
      await this.endDiscovery();
      this.proof = null;
      const q = this.data.qq,
        version = this.version;
      if (this.adapter.id === 'onebot-v11' && (!q.targetId ||
          (!require('./onebot.cjs').websocket(q) && !this.c.secrets.get('qq-events'))))
        throw Error('请先保存聊天对象，HTTP 上报还需要事件签名密钥');
      const identity = await this.request((signal) => this.adapter.getIdentity(q, this.c.secrets, signal));
      if (version !== this.version) throw Error('设置已更改，请重新测试');
      if (this.adapter.id === 'onebot-v11' && identity.id === q.player) throw Error('桌宠小号不能与玩家账号相同');
      const result = { self: identity.id, nickname: identity.name };
      this.proof = {
        ...result,
        expires: this.now() + 300000,
        binding: this.adapter.binding({ ...q, self: result.self }, this.c.secrets),
      };
      return result;
    }
    if (command === 'qq:bind') {
      const proof = this.proof;
      if (
        !input.confirmed ||
        !proof ||
        proof.expires < this.now() ||
        input.self !== proof.self ||
        proof.binding !== this.adapter.binding({ ...this.data.qq, self: proof.self }, this.c.secrets)
      )
        throw Error('请先测试连接并核对机器人及目标身份');
      this.c.change((d) => {
        d.qq.self = proof.self;
        d.qq.binding = proof.binding;
        d.qq.enabled = true;
        d.proactive.next = this.next(this.now(), d.qq);
      });
      this.proof = null;
      await this.start();
      return this.c.view();
    }
    if (command === 'qq:retry') {
      const item = this.data.outbox.find((x) => x.id === input.id);
      if (
        !item ||
        item.mediaReply ||
        (item.adapter === 'qq-official' && item.status === 'uncertain') ||
        !['failed', 'uncertain'].includes(item.status) ||
        !input.confirmed
      )
        throw Error('请先核对未送达，再明确重试');
      if (this.expired(item, this.now())) throw Error('消息已过期或绑定已改变，不能重发');
      this.c.change((d) => {
        const row = d.outbox.find((x) => x.id === item.id);
        row.status = 'pending';
        row.error = '';
        delete row.errorCode;
      });
      this.nextCheck = 0;
      this.wake();
      return this.c.view();
    }
    throw Error('未知机器人操作');
  }
  expired(item, now) {
    const q = this.data.qq;
    return (
      item.expires <= now ||
      item.binding !== q.binding ||
      (item.adapter || 'onebot-v11') !== this.adapter.id ||
      (this.adapter.id === 'onebot-v11' && item.player !== q.player)
    );
  }
  next(now, q = this.data.qq) {
    return now + ((q.minHours || 2) + this.random() * ((q.maxHours || 6) - (q.minHours || 2))) * 3600000;
  }
  async receive(event) {
    if (this.c.stopped || !this.data.qq.enabled || !this.bound()) return;
    if (this.paused) throw new Error('系统暂停');
    const row = event?.adapter ? event : this.adapter.normalize?.(event, this.data.qq, this.now());
    if (!row || row.adapter !== this.adapter.id || this.data.qqSeen.includes(row.id)) return;
    this.c.change((d) => {
      if (d.qqInbox.filter((x) => x.status === 'pending' || x.status === 'generating').length >= 20)
        throw new Error('待处理私聊队列已满');
      d.qqSeen.push(row.id);
      d.qqSeen = d.qqSeen.slice(-5000);
      d.qqInbox = d.qqInbox
        .filter((x) => ['pending', 'generating'].includes(x.status))
        .concat(d.qqInbox.filter((x) => !['pending', 'generating'].includes(x.status)).slice(-79));
      d.qqInbox.push({ ...row, status: 'pending', binding: d.qq.binding });
      d.proactive.lastChat = this.now();
    });
    this.c.noteUser(this.now());
    try {
      this.onJournal({
        id: row.id,
        text: row.text,
        time: row.time,
        role: row.role,
        channel: 'qq',
        kind: 'chat',
        context: { channel: 'qq', source: 'qq-incoming' },
      });
    } catch {}
    this.wake();
  }
  mediaContext() {
    if (
      !this.adapter.capabilities.mediaSend ||
      !['private', 'group'].includes(this.data.qq.targetKind) ||
      !this.sendReady()
    )
      return null;
    return (
      this.data.qqInbox.findLast(
        (row) =>
          row.binding === this.data.qq.binding &&
          row.adapter === this.adapter.id &&
          row.replyContext?.deadline > this.now(),
      ) || null
    );
  }
  async sendMedia(inboundId, media) {
    const inbound = this.data.qqInbox.find(
      (row) =>
        row.id === inboundId &&
        row.binding === this.data.qq.binding &&
        row.adapter === this.adapter.id &&
        row.replyContext?.deadline > this.now(),
    );
    if (
      !this.adapter.capabilities.mediaSend ||
      !this.sendReady() ||
      !inbound ||
      !['private', 'group'].includes(inbound.replyContext.kind)
    )
      throw Error('请选择当前机器人收到的有效消息');
    const context = inbound.replyContext,
      id = 'media:' + inbound.id,
      binding = this.data.qq.binding;
    if (this.data.outbox.some((row) => row.id === id)) throw Error('这条消息已有媒体发送记录');
    await this.health();
    if (!this.connected || !this.sendReady() || binding !== this.data.qq.binding || context.deadline <= this.now())
      throw Error('机器人连接或回复时限已改变');
    const part = { text: '[媒体]', start: 0, end: 4 },
      item = {
        id,
        text: part.text,
        parts: [part],
        partIndex: 0,
        nextSendAt: 0,
        kind: 'reply',
        sourceId: inboundId,
        adapter: this.adapter.id,
        binding,
        replyContext: context,
        expires: context.deadline,
        created: this.now(),
        status: 'sending',
        mediaReply: true,
      };
    this.c.change((data) => {
      if (data.outbox.some((row) => row.id === id)) throw Error('这条消息已有媒体发送记录');
      if (data.outbox.length >= 1000) throw Error('机器人发送记录已满');
      data.outbox.push(item);
    });
    const settle = (status, detail) =>
      this.c.change((data) => {
        const row = data.outbox.find((entry) => entry.id === id);
        if (!row || row.status !== 'sending') return;
        row.status = status;
        if (status === 'sent') {
          row.partIndex = 1;
          row.parts[0].messageId = detail.messageId;
          row.parts[0].sentAt = this.now();
        } else {
          row.error = detail.message;
          if (detail.code) row.errorCode = detail.code;
        }
      });
    try {
      const result = await this.request((signal) =>
        this.adapter.send(this.data.qq, this.c.secrets, { ...item, mediaPayload: media }, part, signal),
      );
      settle('sent', result);
      return { ok: true };
    } catch (error) {
      settle(error.expired ? 'expired' : error.definitive ? 'failed' : 'uncertain', error);
      throw error;
    }
  }
  pump() {
    return this.track(this.runPump());
  }
  async runPump() {
    if (
      this.processing ||
      this.c.stopped ||
      this.c.store.fatal ||
      this.paused ||
      !this.chat ||
      !this.available() ||
      !this.data.qq.enabled ||
      !this.bound()
    )
      return;
    this.processing = true;
    const version = this.version;
    try {
      while (this.available() && this.data.qq.enabled && version === this.version) {
        const item = this.data.qqInbox.find((x) => x.status === 'pending');
        if (!item) break;
        if (
          item.binding !== this.data.qq.binding ||
          item.time < this.now() - 86400000 ||
          (item.replyContext && item.replyContext.deadline <= this.now())
        ) {
          this.c.change((d) => {
            const row = d.qqInbox.find((x) => x.id === item.id);
            row.status = 'expired';
            row.media = [];
          });
          continue;
        }
        this.c.change((d) => (d.qqInbox.find((x) => x.id === item.id).status = 'generating'));
        try {
          const result = await this.chat(item.text, {
            channel: 'qq',
            sessionId: this.c.botSession?.().id,
            id: item.id,
            time: item.time,
            media: item.media || [],
            semantic: item.semantic ?? true,
            omitted: item.omitted || 0,
            externalShared: ['group', 'guild', 'dm'].includes(this.data.qq.targetKind || item.replyContext?.kind),
          });
          if (!result?.ok) throw new Error(result?.error || '对话失败');
          if (version !== this.version) throw new Error('QQ 已停用或绑定已更改');
          this.enqueue({
            id: result.id || crypto.randomUUID(),
            text: result.text,
            spokenText: result.spokenText,
            replies: result.replies,
            kind: 'reply',
            sourceId: item.id,
            split: !result.localOnly,
            replyContext: item.replyContext,
          });
          this.c.change((d) => {
            const row = d.qqInbox.find((x) => x.id === item.id);
            row.status = 'done';
            row.media = [];
            row.notice = result.notice || '';
          });
        } catch (error) {
          if (this.c.stopped) return;
          this.c.change((d) => {
            const row = d.qqInbox.find((x) => x.id === item.id);
            if (!row || row.status !== 'generating') return;
            row.status = version === this.version ? 'failed' : 'expired';
            row.media = [];
            row.error = String(error.message).slice(0, 160);
          });
        }
      }
    } finally {
      this.processing = false;
      if (version !== this.version) this.wake();
    }
    void this.flush().catch(() => {
      if (this.c.stopped || version !== this.version) return;
      this.error = '发送队列保存失败，请检查磁盘空间';
      this.c.onChange();
    });
  }
  enqueue({
    id = crypto.randomUUID(),
    text,
    spokenText = text,
    replies = undefined,
    kind = 'event',
    sourceId = '',
    now = this.now(),
    split = true,
    replyContext,
  }) {
    if (typeof text !== 'string' || !text.trim() || text.length > require('./reply-text.cjs').MAX_RECORD)
      throw new Error('发送文字无效');
    if (!this.bound()) throw new Error('QQ 尚未绑定');
    if ((!this.adapter.capabilities.proactive || kind === 'reply') && this.adapter.id === 'qq-official' && !replyContext) throw Error('当前机器人连接支持在收到消息后回复');
    if (replyContext && replyContext.deadline <= now) throw Error('机器人回复时限已结束');
    if (this.adapter.id === 'qq-official') split = false;
    const spoken = typeof spokenText === 'string' && text.startsWith(spokenText) ? spokenText : text;
    let parts = split ? Sentences.split(spoken) : [{ text, start: 0, end: text.length }];
    if (split && Array.isArray(replies) && replies.join('') === spoken) {
      let offset = 0;
      parts = replies.map(line => {
        const start = offset;
        offset += line.length;
        return { text: line, start, end: offset };
      });
    }
    if (split && spoken.length < text.length) {
      const suffix = text.slice(spoken.length),
        notice = suffix.trim();
      if (notice) {
        const start = spoken.length + suffix.indexOf(notice);
        parts.push({ text: notice, start, end: start + notice.length });
      }
    }
    if (!parts.length) throw new Error('发送文字无效');
    this.c.change((d) => {
      if (d.outbox.some((x) => x.id === id)) return;
      if (d.outbox.length >= 1000) {
        const victim = d.outbox.findIndex((x) => ['sent', 'expired'].includes(x.status));
        if (victim < 0) throw new Error('QQ 发送记录已满，请核对未完成项');
        d.outbox.splice(victim, 1);
      }
      d.outbox.push({
        id,
        text,
        parts,
        partIndex: 0,
        nextSendAt: 0,
        kind,
        sourceId,
        player: d.qq.player,
        binding: d.qq.binding,
        created: now,
        expires: replyContext?.deadline ?? now + (kind === 'proactive' ? 1800000 : 86400000),
        adapter: this.adapter.id,
        ...(replyContext ? { replyContext } : {}),
        status: 'pending',
      });
    });
    this.wake();
    return id;
  }
  async health(now = this.now()) {
    const version = this.version;
    if (this.healthTask?.version === version) return this.healthTask.promise;
    if (now < this.nextCheck) return;
    const task = { version };
    this.healthTask = task;
    task.promise = Promise.resolve().then(async () => {
      try {
        if (version !== this.version || !this.sendReady()) return;
        const result = await this.request((signal) => this.adapter.health(this.data.qq, this.c.secrets, signal));
        if (version !== this.version) return;
        this.connected = result.connected;
        this.error = result.error || '';
      } catch (error) {
        if (version !== this.version) return;
        this.record('bot.health.failed', { level: 'warn', status: 'failed', error });
        this.connected = false;
        this.error = '桥接连接失败，已暂停发送';
      } finally {
        if (this.healthTask === task) this.healthTask = null;
      }
      this.nextCheck = this.now() + (this.connected ? 60000 : 5000);
      this.c.onChange();
    });
    return this.track(task.promise);
  }
  flush() {
    if (this.flushTask) return this.flushTask;
    this.cancelSendTimer();
    if (!this.sendReady() || !this.data.outbox.some((x) => x.status === 'pending')) return Promise.resolve();
    this.flushing = true;
    const version = this.version;
    this.flushTask = Promise.resolve()
      .then(async () => {
        if (version !== this.version || !this.sendReady()) return;
        await this.health();
        if (version !== this.version || !this.connected || !this.sendReady()) return;
        // Read the live queue after each send, including replies enqueued while a request was in flight.
        while (version === this.version && this.sendReady()) {
          const proactive = this.c.proactiveService();
          let item = this.data.outbox.find(
            (x) =>
              !x.mediaReply &&
              (x.adapter === 'qq-official'
                ? x.status === 'pending'
                : ['pending', 'sending', 'failed', 'uncertain'].includes(x.status)) &&
              (x.kind !== 'event' || !this.c.remindersManaged || this.c.reminderService()) &&
              (x.kind !== 'proactive' ||
                !this.c.proactiveManaged ||
                (proactive &&
                  this.data.proactive.task?.id === x.id &&
                  ['sending', 'queued'].includes(this.data.proactive.task.status))),
          );
          if (!item) break;
          const now = this.now();
          if (
            this.expired(item, now) ||
            (item.kind === 'proactive' &&
              (Events.quiet(now, this.data.qq.quietStart, this.data.qq.quietEnd) ||
                now - this.data.proactive.lastChat < 1800000))
          ) {
            this.c.change((d) => (d.outbox.find((x) => x.id === item.id).status = 'expired'));
            continue;
          }
          if (item.status !== 'pending') break;
          if (item.nextSendAt > now) {
            this.scheduleSend(item.nextSendAt);
            break;
          }
          if (!item.parts) {
            this.c.change((d) => {
              const row = d.outbox.find((x) => x.id === item.id);
              const parts = Sentences.split(row.text);
              row.parts = parts.length ? parts : [{ text: row.text, start: 0, end: row.text.length }];
              row.partIndex = 0;
              row.nextSendAt = 0;
            });
            item = this.data.outbox.find((x) => x.id === item.id);
          }
          const index = item.partIndex,
            part = item.parts[index];
          this.c.change((d) => {
            const row = d.outbox.find((x) => x.id === item.id);
            row.status = 'sending';
            row.attempted = now;
          });
          try {
            const send = (signal) => this.adapter.send(this.data.qq, this.c.secrets, item, part, signal),
              result = await (item.kind === 'proactive' && this.c.proactiveManaged
                ? this.proactiveRequest(send)
                : this.request(send));
            if (
              item.kind === 'proactive' &&
              this.c.proactiveManaged &&
              (proactive !== this.c.proactiveService() || this.data.proactive.task?.status !== 'queued')
            )
              return;
            if (this.c.stopped) return;
            this.c.change((d) => {
              const row = d.outbox.find((x) => x.id === item.id);
              if (!row || row.status !== 'sending') return;
              row.parts[index].messageId = result.messageId;
              row.parts[index].sentAt = this.now();
              row.partIndex = index + 1;
              row.status = row.partIndex === row.parts.length ? 'sent' : 'pending';
              row.nextSendAt = row.status === 'pending' ? this.now() + Sentences.qqDelay(part.text) : 0;
              row.messageId = result.messageId;
              row.sentAt = this.now();
            });
          } catch (error) {
            if (
              item.kind === 'proactive' &&
              this.c.proactiveManaged &&
              (proactive !== this.c.proactiveService() ||
                !['sending', 'queued'].includes(this.data.proactive.task?.status))
            )
              return;
            if (this.c.stopped) return;
            if (version === this.version) {
              this.connected = false;
              this.nextCheck = this.now() + 5000;
              this.error = '发送未完成，请查看发送记录';
            }
            this.c.change((d) => {
              const row = d.outbox.find((x) => x.id === item.id);
              if (!row || row.status !== 'sending') return;
              row.status = error.expired ? 'expired' : error.definitive ? 'failed' : 'uncertain';
              row.error = String(error.message).slice(0, 160);
              if (error.code) row.errorCode = String(error.code).slice(0, 50);
            });
            break;
          }
          if (version !== this.version || this.c.stopped) return;
          if (index + 1 === item.parts.length && item.kind === 'proactive' && this.c.proactiveManaged)
            proactive?.receipt(this.c, item.id, 'done', this.now());
          if (index + 1 === item.parts.length)
            try {
              this.onJournal({
                id: item.id,
                time: this.now(),
                role: 'assistant',
                text: item.text,
                kind: item.kind === 'reply' ? 'chat' : 'event',
                context: { channel: 'qq', source: 'qq-' + item.kind },
              });
            } catch {}
        }
      })
      .finally(() => {
        this.flushTask = null;
        this.flushing = false;
        if (version === this.version && !this.c.stopped) this.c.onChange();
      });
    return this.track(this.flushTask);
  }
  async tick(now = this.now()) {
    if (!this.sendReady()) return;
    await this.health(now);
    if (!this.connected) return;
    this.wake();
    await this.flush();
    if (!this.adapter.capabilities.proactive) return;
    if (this.c.proactiveManaged) {
      await this.c.proactiveService()?.tick(this.c, now);
      return;
    }
    const q = this.data.qq,
      p = this.data.proactive,
      day = Events.day(now);
    if (
      !q.proactive ||
      this.processing ||
      !this.generate ||
      !this.canGenerate() ||
      !this.available() ||
      Events.quiet(now, q.quietStart, q.quietEnd) ||
      now - p.lastChat < 1800000 ||
      this.data.qqInbox.some((x) => ['pending', 'generating'].includes(x.status)) ||
      this.data.outbox.some((x) => x.kind === 'proactive' && x.status === 'pending')
    )
      return;
    if (!p.next) {
      this.c.change((d) => (d.proactive.next = this.next(now)));
      return;
    }
    if (now < p.next || (p.day === day && p.attempts >= 3) || this.c.jobs.has('proactive')) return;
    const version = this.version,
      lastChat = p.lastChat;
    this.c.change((d) => {
      if (d.proactive.day !== day) {
        d.proactive.day = day;
        d.proactive.attempts = 0;
      }
      d.proactive.attempts++;
      d.proactive.next = this.next(now);
    });
    try {
      const text = await this.c.job('proactive', (signal) => this.generate(signal));
      if (
        !text ||
        version !== this.version ||
        !this.available() ||
        !this.data.qq.proactive ||
        this.data.proactive.lastChat !== lastChat ||
        Events.quiet(this.now(), q.quietStart, q.quietEnd)
      )
        return;
      this.enqueue({ text, kind: 'proactive', now: this.now() });
      await this.flush(this.now());
    } catch {}
  }
}
module.exports = { BotRuntime };
