import type { createActivityGate } from './activity-gate';

type StopResult = { cancelled?: boolean; closed?: boolean; error?: string };
type ShutdownOptions = {
  gate: ReturnType<typeof createActivityGate>;
  prepareForms: () => boolean | PromiseLike<boolean>;
  stopRole: () => StopResult | PromiseLike<StopResult>;
  disposePlugins: () => unknown | PromiseLike<unknown>;
  onState?: (state: { phase: string; stage: number; purpose: string | null }, cause?: unknown) => void;
};
type ShutdownResult = { ready?: boolean; cancelled?: boolean; purpose?: string | null; error?: string };

export function createShutdownCoordinator({ gate, prepareForms, stopRole, disposePlugins, onState }: ShutdownOptions) {
  let stage = 0;
  let pending: Promise<ShutdownResult> | null = null;
  let phase = 'idle';
  let purpose: string | null = null;
  let error = '';
  const view = () => ({ phase, stage, purpose, error });
  const changed = (cause?: unknown) => {
    try {
      onState?.({ phase, stage, purpose }, cause);
    } catch {}
  };

  function reset() {
    stage = 0;
    phase = 'idle';
    purpose = null;
    error = '';
    gate.open();
    changed();
    return { cancelled: true };
  }

  async function execute(): Promise<ShutdownResult> {
    try {
      phase = 'preparing';
      error = '';
      changed();
      if (stage === 0) {
        gate.freeze();
        await gate.drain();
        stage = 1;
        changed();
      }
      if (stage === 1) {
        gate.forms();
        if (!(await prepareForms())) return reset();
        gate.freeze();
        stage = 2;
        changed();
      }
      if (stage === 2) {
        await gate.drain();
        stage = 3;
        changed();
      }
      if (stage === 3) {
        const result = await stopRole();
        if (result?.cancelled) return reset();
        if (result?.closed !== true) throw Error(result?.error || '角色尚未完整保存停止，请重试退出。');
        stage = 4;
        changed();
      }
      if (stage === 4) {
        await disposePlugins();
        stage = 5;
        changed();
      }
      phase = 'ready';
      changed();
      return { ready: true, purpose };
    } catch (cause) {
      gate.freeze();
      phase = 'blocked';
      error = (cause as Error).message || '退出准备未完成，请重试。';
      changed(cause);
      return { ready: false, error };
    }
  }

  function prepare(request = 'quit'): Promise<ShutdownResult> {
    if (!['quit', 'update'].includes(request)) return Promise.reject(Error('退出用途无效'));
    if (purpose && purpose !== request) return Promise.resolve({ ready: false, error: '另一项退出操作尚未完成。' });
    if (phase === 'ready') return Promise.resolve({ ready: true, purpose });
    purpose = request;
    if (!pending)
      pending = Promise.resolve()
        .then(execute)
        .finally(() => {
          pending = null;
        });
    return pending;
  }
  return Object.freeze({ prepare, view });
}
