const { randomUUID } = require('node:crypto');

type AppearanceReceipt = { ok: boolean; failure?: string };
type AppearancePayload = {
  events?: unknown[];
  line?: { appearanceEvents?: Array<{ transition?: { stages?: unknown[] } }> };
  offset?: number;
};
type Sender = { send(channel: string, packet?: object): void };
type Surface = { isDestroyed(): boolean; webContents: Sender } | null;
type Pending = { sender: Sender; finish(ok: boolean, failure?: string): void };
type Mode = 'preload' | 'advance';

function createAppearanceTasks() {
  const appearanceTasks = new Map<string, Pending>();
  function appearanceTask(window: Surface, mode: Mode, payload: AppearancePayload, signal: AbortSignal | undefined, detail: true): Promise<AppearanceReceipt>;
  function appearanceTask(window: Surface, mode: Mode, payload: AppearancePayload, signal?: AbortSignal, detail?: false): Promise<boolean>;
  function appearanceTask(window: Surface, mode: Mode, payload: AppearancePayload, signal?: AbortSignal, detail = false) {
    if (!window || window.isDestroyed() || signal?.aborted)
      return Promise.resolve(detail ? { ok: false, failure: 'unavailable' } : false);
    const token = randomUUID(), sender = window.webContents;
    return new Promise<AppearanceReceipt | boolean>((resolve) => {
      const finish = (ok: boolean, failure = '') => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        appearanceTasks.delete(token);
        resolve(detail ? { ok: ok === true, failure } : ok === true);
      };
      const cancel = (reason: 'cancelled' | 'timeout') => {
        finish(false, reason);
        try {
          if (!window.isDestroyed()) sender.send('appearance:cancel');
        } catch {}
      };
      const abort = () => cancel('cancelled');
      const stages = (payload.line?.appearanceEvents || []).reduce(
        (count, event) => count + (event.transition?.stages?.length || 0),
        0,
      );
      const timer = setTimeout(() => cancel('timeout'), mode === 'advance' ? 24000 + stages * 1200 : 8000);
      appearanceTasks.set(token, { sender, finish });
      signal?.addEventListener('abort', abort, { once: true });
      try {
        sender.send('appearance:task', { token, mode, ...payload });
      } catch {
        finish(false, 'unavailable');
      }
    });
  }
  return { appearanceTask, appearanceTasks };
}
module.exports = { createAppearanceTasks };
