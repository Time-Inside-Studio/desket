// @ts-nocheck — Adapter implementation uses the existing OneBot v11 protocol module.
'use strict';

const OneBot = require('./onebot.cjs');

class OneBotV11Adapter {
  constructor({ onMessage = () => {}, onError = () => {} } = {}) {
    this.id = 'onebot-v11';
    this.onMessage = onMessage;
    this.onError = onError;
    this.receiver = null;
    this.version = 0;
    this.capabilities = Object.freeze({ private: true, group: true, guild: false, media: true, proactive: true });
  }

  config(input = {}, old = {}) {
    const q = OneBot.config(input, old.adapter === 'qq-official' ? {} : old);
    return { ...q, adapter: 'onebot-v11', targetKind: q.targetKind, targetId: q.targetId };
  }

  fingerprint(config, token, secret) {
    return OneBot.fingerprint(config, token, secret);
  }

  bound(config, secrets) {
    return (
      !!(config.targetKind === 'group' ? config.targetId : config.player) &&
      !!config.self &&
      config.binding === this.fingerprint(config, secrets.get('qq'), secrets.get('qq-events'))
    );
  }

  summary(config, secrets) {
    return {
      adapter: this.id,
      connected: !!this.connected,
      error: this.error || '',
      listening: !!this.receiver?.server || !!this.socket && this.connected,
      bound: this.bound(config, secrets),
      hasToken: !!secrets.get('qq'),
      hasEventSecret: !!secrets.get('qq-events'),
      eventUrl: OneBot.websocket(config) ? '' : 'http://127.0.0.1:' + (config.eventPort || 3001) + '/onebot/events',
      capabilities: this.capabilities,
    };
  }

  async request(config, secrets, name, body = {}, signal) {
    const token = secrets.get('qq');
    if (!OneBot.websocket(config)) return OneBot.action(config, token, name, body, signal);
    const temporary = !this.socket;
    const socket = this.socket || new (require('./onebot-socket.cjs').OneBotSocket)(config.baseUrl, token);
    const abort = () => void socket.stop();
    if (temporary) signal?.addEventListener('abort', abort, { once: true });
    try { return await OneBot.action(config, token, name, body, signal, socket); }
    finally {
      if (temporary) { signal?.removeEventListener('abort', abort); await socket.stop(); }
    }
  }

  async getIdentity(config, secrets, signal) {
    const identity = await this.request(config, secrets, 'get_login_info', {}, signal);
    return { id: identity.self, name: identity.nickname, kind: 'private' };
  }

  normalize(event, config, now) {
    const row = OneBot.privateMessage(event, config, now);
    return row ? { ...row, adapter: this.id } : null;
  }

  async start(config, secrets, { version, onMessage, onError } = {}) {
    await this.stop();
    this.version = version ?? this.version + 1;
    const current = this.version;
    this.onMessage = onMessage || this.onMessage;
    this.onError = onError || this.onError;
    if (OneBot.websocket(config)) {
      const { OneBotSocket } = require('./onebot-socket.cjs');
      this.socket = new OneBotSocket(config.baseUrl, secrets.get('qq'), async (event) => {
        if (current !== this.version || !this.connected) return;
        const row = this.normalize(event, config, Date.now());
        if (row) await this.onMessage(row);
      }, (reason) => {
        if (current !== this.version) return;
        this.connected = false;
        this.onError(reason);
      });
      return;
    }
    this.receiver = new OneBot.Receiver({
      secret: secrets.get('qq-events'),
      onEvent: async (event) => {
        if (current !== this.version) return;
        const row = this.normalize(event, config, Date.now());
        if (row) await this.onMessage(row);
      },
      onError: (error) => {
        if (current === this.version) {
          this.error = String(error || 'OneBot 事件监听出错');
          this.onError(this.error);
        }
      },
    });
    try {
      await this.receiver.start(config.eventPort);
      this.connected = false;
      this.error = '';
    } catch (error) {
      await this.stop();
      this.error = error?.message || 'OneBot 事件监听启动失败';
      throw error;
    }
  }

  async stop() {
    this.version++;
    const socket = this.socket;
    this.socket = null;
    const receiver = this.receiver;
    this.receiver = null;
    this.connected = false;
    if (socket) await socket.stop();
    if (receiver) await receiver.stop();
  }

  async health(config, secrets, signal) {
    const version = this.version;
    try {
      const identity = await this.getIdentity(config, secrets, signal);
      if (version !== this.version) return { connected: false };
      this.connected = identity.id === String(config.self);
      this.error = this.connected ? '' : '桥接登录账号与绑定小号不符';
      return { connected: this.connected, identity, error: this.error };
    } catch (error) {
      if (version !== this.version) return { connected: false };
      this.connected = false;
      this.error = error?.message || 'OneBot 连接失败';
      return { connected: false, identity: null, error: this.error };
    }
  }

  async send(config, secrets, item, part, signal) {
    if (OneBot.websocket(config) && (!this.socket || !this.connected))
      throw Object.assign(Error('OneBot 尚未确认登录账号'), { definitive: true });
    const group = config.targetKind === 'group';
    const body = {
      ...(group ? { group_id: Number(config.targetId) } : { user_id: Number(config.player) }),
      message: [{ type: 'text', data: { text: part.text } }],
      auto_escape: true,
    };
    const result = await this.request(config, secrets, group ? 'send_group_msg' : 'send_private_msg', body, signal);
    return { messageId: result.messageId, raw: result };
  }

  binding(config, secrets) {
    return this.fingerprint(config, secrets.get('qq'), secrets.get('qq-events'));
  }
}

module.exports = { OneBotV11Adapter };
