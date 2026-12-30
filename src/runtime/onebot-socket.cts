const Socket = require('ws');
const { randomUUID } = require('node:crypto');
// Match the HTTP action deadline. Reconnect on the runtime's next health check, never replay sends.
const ACTION_MS = 8000;
const MAX_FRAME_BYTES = 65536;
class OneBotSocket {
  private socket: any;
  private opening?: Promise<void>;
  private closed = false;
  private pending = new Map<string, (error?: Error, value?: unknown) => void>();
  private events = new Set<Promise<void>>();
  constructor(
    private url: string,
    private token: string,
    private onEvent = async (_event: unknown) => {},
    private onError = (_reason: string) => {},
  ) {}

  private open() {
    if (this.closed) throw Error('OneBot 连接已停止');
    if (this.opening) return this.opening;
    if (this.socket?.readyState === Socket.OPEN) return Promise.resolve();
    const socket = new Socket(this.url, {
      headers: this.token ? { Authorization: 'Bearer ' + this.token } : {},
      maxPayload: MAX_FRAME_BYTES,
      handshakeTimeout: ACTION_MS,
      followRedirects: false,
    });
    this.socket = socket;
    this.opening = new Promise<void>((resolve, reject) => {
      const disconnected = () => {
        if (this.socket !== socket) return;
        this.socket = undefined;
        this.opening = undefined;
        const error = Error('OneBot WebSocket 连接中断');
        reject(error);
        for (const finish of this.pending.values()) finish(error);
        if (!this.closed) this.onError(error.message);
      };
      socket.once('open', () => {
        if (socket !== this.socket || this.closed) return;
        this.opening = undefined;
        resolve();
      });
      socket.on('error', disconnected);
      socket.once('close', disconnected);
      socket.on('message', (raw) => {
        if (this.closed || this.socket !== socket || raw.length > MAX_FRAME_BYTES) return;
        let frame;
        try {
          frame = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (typeof frame?.echo === 'string') this.pending.get(frame.echo)?.(undefined, frame);
        else if (frame?.post_type === 'message') {
          const task = this.onEvent(frame).catch(() => {
            if (!this.closed && this.socket === socket) this.onError('OneBot 消息接收失败');
          });
          this.events.add(task);
          void task.finally(() => this.events.delete(task));
        }
      });
      this.disconnect = () => {
        disconnected();
        socket.terminate();
      };
    });
    return this.opening;
  }
  private disconnect = () => {};
  async request(action: string, params: unknown, signal?: AbortSignal) {
    signal?.throwIfAborted();
    await this.open();
    signal?.throwIfAborted();
    const socket = this.socket;
    if (this.closed || socket?.readyState !== Socket.OPEN) throw Error('OneBot 连接已停止');
    return new Promise((resolve, reject) => {
      const echo = randomUUID();
      const cancel = () => finish(Error('OneBot 操作已取消'));
      const timer = setTimeout(() => {
        finish(Error('OneBot 请求超时'));
        if (this.socket === socket) this.disconnect();
      }, ACTION_MS);
      const finish = (error?: Error, value?: unknown) => {
        if (!this.pending.delete(echo)) return;
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        if (error) reject(error);
        else resolve(value);
      };
      this.pending.set(echo, finish);
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        socket.send(JSON.stringify({ action, params, echo }));
      } catch {
        finish(Error('OneBot 请求发送失败'));
      }
    });
  }
  async stop() {
    this.closed = true;
    if (this.socket) this.disconnect();
    await Promise.allSettled(this.events);
  }
}
module.exports = { OneBotSocket };
