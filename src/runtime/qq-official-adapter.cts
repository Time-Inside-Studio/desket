// @ts-nocheck — The official SDK is loaded dynamically so the runtime build remains CommonJS.
'use strict';

const { hash, targetKind, text } = require('./bot-adapter.cjs');

let sdkPromise;
function sdk() {
  return (sdkPromise ||= import('@tencent-connect/qqbot-nodejs'));
}

const Media = require('./qq-media.cjs');
// QQ Open Platform, 消息收发概述. Both chat types allow one hour.
const REPLY_LIMIT_MS = 60 * 60 * 1000;
const EVENT_TYPES = {
  private: 'C2C_MESSAGE_CREATE',
  group: 'GROUP_AT_MESSAGE_CREATE',
};
const GROUP_AND_C2C_EVENT = 1 << 25;
const ERROR_TEXT = { 22009: '发送频率超限', 304082: '媒体拉取失败', 304083: '媒体转换失败' };

function config(input = {}, old = {}) {
  const appId = text(input.appId ?? old.appId, 128);
  const targetId = text(input.targetId ?? old.targetId, 256);
  const kind = targetKind(input.targetKind ?? old.targetKind);
  if (appId && !/^\d{1,32}$/.test(appId)) throw Error('QQ 官方 Bot AppID 格式无效');
  if (targetId && !/^[\w-]{1,256}$/.test(targetId)) throw Error('QQ 官方 Bot 目标 ID 格式无效');
  if ((input.enabled ?? old.enabled) === true && (!appId || !targetId)) throw Error('请填写 AppID 和目标 ID');
  return {
    adapter: 'qq-official',
    appId,
    targetId,
    targetKind: kind,
    ...(!targetId && input.manualTarget === true && { manualTarget: true }),
    player: '',
    self: old.self || '',
    binding: old.binding || '',
    enabled: !!EVENT_TYPES[kind] && (input.enabled ?? old.enabled) === true,
    proactive: !!EVENT_TYPES[kind] && (input.proactive ?? old.proactive) === true,
  };
}

function apiFailure(source) {
  const status = source?.httpStatus;
  const rawCode = source?.bizCode;
  const bizCode = typeof rawCode === 'string' && /^[0-9]{1,9}$/.test(rawCode) ? Number(rawCode) : rawCode;
  const gatewayCode = /^GATEWAY_[A-Z_]+$/.test(source?.code || '') ? source.code : '';
  const code = Number.isSafeInteger(bizCode)
    ? String(bizCode)
    : Number.isSafeInteger(status)
      ? String(status)
      : gatewayCode;
  const detail =
    ERROR_TEXT[bizCode] || { 401: '凭据验证失败', 403: '应用权限或 IP 白名单限制', 429: '请求频率超限' }[status];
  const error = Error('QQ 官方 Bot' + (detail ? '：' + detail : '请求未完成') + (code ? '（' + code + '）' : ''));
  error.code = code;
  error.definitive = status >= 400 && status < 500 && ![408, 409].includes(status);
  return error;
}

class QQOfficialAdapter {
  constructor({ createClient } = {}) {
    this.id = 'qq-official';
    this.createClient = createClient || (async (options) => new (await sdk()).QQBot(options));
    this.capabilities = Object.freeze({
      private: true,
      group: true,
      guild: false,
      media: true,
      mediaSend: true,
      proactive: true,
    });
  }

  config(input, old) {
    return config(input, old);
  }

  binding(q, secrets) {
    return hash([this.id, q.appId, q.targetKind, q.targetId, secrets.get('qq-official-secret')]);
  }

  bound(q, secrets) {
    return !!(
      EVENT_TYPES[q.targetKind] && q.appId &&
      q.targetId &&
      secrets.get('qq-official-secret') &&
      q.self === q.appId &&
      q.binding === this.binding(q, secrets)
    );
  }

  summary(q, secrets) {
    return {
      adapter: this.id,
      listening: this.bot?.connectionState === 'connected',
      state: this.bot?.connectionState || 'idle',
      bound: this.bound(q, secrets),
      hasToken: !!secrets.get('qq-official-secret'),
      capabilities: this.capabilities,
    };
  }

  async client(q, secrets) {
    const secret = secrets.get('qq-official-secret');
    if (!EVENT_TYPES[q.targetKind]) throw Error('请选择单聊或群聊');
    if (!q.appId || !secret) throw Error('请先保存机器人凭据');
    return this.createClient({
      appId: q.appId,
      appSecret: secret,
      intents: GROUP_AND_C2C_EVENT,
      reconnect: { maxAttempts: 12 },
    });
  }

  async getIdentity(q, secrets, signal) {
    if (!q.targetId) throw Error('请先识别聊天对象');
    const bot = await this.client(q, secrets);
    try {
      signal?.throwIfAborted();
      await bot.messageApi.getGatewayUrl(bot.getCredentials());
      signal?.throwIfAborted();
      return { id: q.appId, name: 'QQ 官方 Bot' };
    } catch (error) {
      throw apiFailure(error);
    } finally {
      bot.stop();
    }
  }

  normalize(msg, q, now = Date.now()) {
    const kind = msg.kind === 'c2c' ? 'private' : msg.kind;
    if (
      !EVENT_TYPES[kind] || kind !== q.targetKind ||
      msg.rawEventType !== EVENT_TYPES[kind] ||
      !msg.author?.id ||
      msg.author.isBot ||
      msg.raw?.author?.bot ||
      msg.author.id === q.appId
    )
      return null;
    const targetId = kind === 'group' ? msg.groupOpenid : msg.author.id;
    if (targetId !== q.targetId) return null;
    const messageId = msg.messageId;
    const time = Date.parse(msg.timestamp);
    if (
      typeof messageId !== 'string' ||
      !messageId ||
      messageId.length > 256 ||
      !Number.isFinite(time) ||
      time > now + 300000
    )
      return null;
    const deadline = Math.min(now, time) + REPLY_LIMIT_MS;
    if (deadline <= now) return null;
    const content = String(msg.content || '')
      .replace(/^<@!?\d+>\s*/, '')
      .trim()
      .slice(0, 1950);
    const media = [];
    const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];
    let omitted = Math.max(0, attachments.length - 25);
    for (const attachment of attachments.slice(0, 25)) {
      if (!/^image\//i.test(attachment?.content_type || '') || media.length >= Media.MAX_IMAGES) {
        omitted++;
        continue;
      }
      try {
        const url = Media.mediaURL(String(attachment.url || '').replace(/^\/\//, 'https://')).href;
        if (url.length > 4096 || attachment.size > Media.MAX_BYTES) {
          omitted++;
          continue;
        }
        media.push({ url, file: '', summary: '' });
      } catch {
        omitted++;
      }
    }
    if (!content && !media.length && !omitted) return null;
    const eventId =
      typeof msg.raw?.event_id === 'string' && msg.raw.event_id.length <= 256 ? msg.raw.event_id : undefined;
    return {
      id: this.id + ':' + hash([q.appId, kind, targetId, messageId]),
      adapter: this.id,
      role: 'user',
      text: content || (media.length ? '[图片]' : '[附件]'),
      time,
      media,
      semantic: !!content,
      omitted: Math.min(omitted, 100),
      replyContext: { kind, targetId, messageId, ...(eventId ? { eventId } : {}), deadline },
    };
  }

  async start(q, secrets, { onMessage, onConnection, onError, discovery } = {}) {
    const session = {};
    this.session = session;
    const bot = await this.client(q, secrets);
    if (this.session !== session) {
      bot.stop();
      return;
    }
    this.bot = bot;
    if (discovery || onMessage) bot.on('message', async (_context, message) => {
      if (this.session !== session) return;
      if (discovery) {
        const targetId = q.targetKind === 'group' ? message.groupOpenid : message.author?.id;
        if (typeof targetId !== 'string' || !/^[\w-]{1,256}$/.test(targetId)) return;
        const candidate = this.normalize(message, { ...q, targetId });
        if (candidate?.text === discovery.code && candidate.time >= discovery.since - 1000)
          discovery.found(targetId);
        return;
      }
      const row = this.normalize(message, q);
      if (row) await onMessage?.(row);
    });
    bot.on('connection', (state) => {
      if (this.session === session) onConnection?.(state === 'connected');
    });
    bot.on('error', (error) => {
      if (this.session === session) onError?.(apiFailure(error).message);
    });
    this.startTask = Promise.resolve(bot.start()).catch((error) => {
      if (this.session === session) onError?.(apiFailure(error).message);
    });
  }

  async stop() {
    this.session = null;
    const bot = this.bot,
      task = this.startTask;
    this.bot = null;
    this.startTask = null;
    bot?.stop();
    await task;
  }

  async health(q) {
    return { connected: this.bot?.connectionState === 'connected', identity: { id: q.appId } };
  }

  async send(q, _secrets, item, part, signal) {
    const bot = this.bot;
    if (!bot || bot.connectionState !== 'connected')
      throw Object.assign(Error('QQ 官方 Bot 正在连接'), { definitive: true });
    const context = item.replyContext;
    const proactive = !context && ['event', 'proactive'].includes(item.kind) && !item.mediaPayload;
    if (!EVENT_TYPES[q.targetKind] || (!context && !proactive) || context?.deadline <= Date.now())
      throw Object.assign(Error('QQ 官方 Bot 回复时限已结束'), { expired: true, code: 'QQ_REPLY_EXPIRED' });
    if (context && (context.kind !== q.targetKind || context.targetId !== q.targetId))
      throw Object.assign(Error('QQ 官方 Bot 投递目标已改变'), { definitive: true });
    const { kind, targetId, messageId, eventId } = context || { kind: q.targetKind, targetId: q.targetId };
    const credentials = bot.getCredentials();
    const body = {
      content: item.mediaPayload ? ' ' : part.text,
      ...(proactive ? {} : messageId ? { msg_id: messageId } : { event_id: eventId }),
    };
    try {
      signal?.throwIfAborted();
      if (item.mediaPayload) {
        if (kind !== 'group' && kind !== 'private')
          throw Object.assign(Error('此目标支持文本回复'), { definitive: true });
        const { type, bytes, filename } = item.mediaPayload;
        const uploaded = await bot.mediaApi.uploadMedia(
          kind === 'group' ? 'group' : 'c2c',
          targetId,
          type,
          credentials,
          { buffer: bytes, fileName: filename, srvSendMsg: false },
        );
        signal?.throwIfAborted();
        if (context.deadline <= Date.now()) throw Object.assign(Error('QQ 官方 Bot 回复时限已结束'), { expired: true });
        if (typeof uploaded?.file_info !== 'string' || !uploaded.file_info)
          throw Object.assign(Error('QQ 官方 Bot 未返回媒体凭证'), { definitive: true });
        body.media = { file_info: uploaded.file_info };
      }
      const scope = kind === 'group' ? 'group' : 'c2c';
      const result = proactive
        ? await bot.messageApi.sendProactiveMessage(scope, targetId, part.text, credentials)
        : await bot.messageApi.sendRaw(scope, targetId, credentials, {
            ...body,
            msg_type: body.media ? 7 : 0,
            msg_seq: item.mediaPayload ? 2 : 1,
          });
      if (typeof result?.id !== 'string' || !result.id) throw Error('QQ 官方 Bot 未返回消息 ID');
      return { messageId: result.id };
    } catch (error) {
      throw error.expired || error.definitive ? error : apiFailure(error);
    }
  }
}

module.exports = { QQOfficialAdapter, config };
