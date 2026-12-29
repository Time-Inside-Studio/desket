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
      listening: !!this.receiver?.server,
      bound: this.bound(config, secrets),
      hasToken: !!secrets.get('qq'),
      hasEventSecret: !!secrets.get('qq-events'),
      eventUrl: 'http://127.0.0.1:' + (config.eventPort || 3001) + '/onebot/events',
      capabilities: this.capabilities,
    };
  }

  async request(config, secrets, name, body = {}, signal) {
    const result = await OneBot.action(config, secrets.get('qq'), name, body, signal);
    return result;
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
    const receiver = this.receiver;
    this.receiver = null;
    this.connected = false;
    if (receiver) await receiver.stop();
  }

  async health(config, secrets, signal) {
    try {
      const identity = await this.getIdentity(config, secrets, signal);
      this.connected = identity.id === String(config.self);
      this.error = this.connected ? '' : '桥接登录账号与绑定小号不符';
      return { connected: this.connected, identity, error: this.error };
    } catch (error) {
      this.connected = false;
      this.error = error?.message || 'OneBot 连接失败';
      return { connected: false, identity: null, error: this.error };
    }
  }

  async send(config, secrets, item, part, signal) {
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
