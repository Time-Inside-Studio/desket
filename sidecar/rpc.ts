import { createInterface } from 'node:readline';
import { isRpcId, parseRpcPacket, type RpcPacket } from '../src/shared/contracts/rpc';

type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

function contextEligible(method: string, params: unknown) {
  if (method === 'window.send') return false;
  return (
    method === 'window.create' ||
    method.startsWith('dialog.') ||
    method.startsWith('shell.') ||
    method === 'image.normalize' ||
    (method === 'window.command' &&
      ['ready-native', 'preloadNativeImages', 'loadURL'].includes((params as any)?.method))
  );
}

export function attachContext(method: string, params: unknown, context: Record<string, unknown> | undefined) {
  if (!contextEligible(method, params) || !params || typeof params !== 'object' || Array.isArray(params)) return params;
  const { _diagnostics: _ignored, ...rest } = params as Record<string, unknown>;
  const scope: Record<string, string> = {};
  for (const key of ['traceId', 'spanId', 'parentSpanId', 'instanceId']) {
    const value = context?.[key];
    if (
      typeof value === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
    )
      scope[key] = value;
  }
  return Object.keys(scope).length ? { ...rest, _diagnostics: scope } : rest;
}

export function createRPC(
  receive: (method: string, params: any) => unknown,
  onDisconnect: () => void,
  onError: (kind: string, method?: string, error?: unknown) => void = () => {},
  getContext: () => Record<string, unknown> | undefined = () => undefined,
  streams?: { input: NodeJS.ReadableStream; write: (text: string) => unknown },
) {
  const pending = new Map<number, Pending>();
  const input = createInterface({ input: streams?.input ?? process.stdin, crlfDelay: Infinity });
  const output = streams?.write ?? process.stdout.write.bind(process.stdout);
  let nextId = 0;
  let connected = true;

  function sendPacket(packet: RpcPacket) {
    if (!connected) return;
    output(JSON.stringify(packet) + '\n');
  }

  function send(method: string, params: unknown) {
    if (!connected) return;
    sendPacket({
      method,
      params: contextEligible(method, params) ? attachContext(method, params, getContext()) : params,
    });
  }

  function call<T = any>(method: string, params: unknown): Promise<T> {
    if (!connected) return Promise.reject(new Error('Desket host disconnected'));
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(
        () => {
          pending.delete(id);
          onError('timeout', method);
          reject(new Error(`Host request timed out: ${method}`));
        },
        /^(?:dialog|credential|menu)\./.test(method) ? 10 * 60_000 : 30_000,
      );
      pending.set(id, { resolve, reject, timer });
      try {
        sendPacket({
          id,
          method,
          params: contextEligible(method, params) ? attachContext(method, params, getContext()) : params,
        });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        onError('send', method, error);
        reject(error);
      }
    });
  }

  input.on('line', async (line) => {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (error) {
      onError('invalid-message', undefined, error);
      console.error('Invalid Desket host message:', error);
      return;
    }
    const packet = parseRpcPacket(value);
    if (!packet) {
      onError('invalid-message');
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const candidate = value as Record<string, unknown>;
        if (typeof candidate.method === 'string' && isRpcId(candidate.id)) {
          sendPacket({ id: candidate.id, error: 'rpc-invalid-message' });
        }
      }
      return;
    }
    if ('method' in packet) {
      try {
        const result = await receive(packet.method, packet.params);
        if (packet.id) sendPacket({ id: packet.id, result: result ?? null });
      } catch (error) {
        onError('receive', packet.method, error);
        if (packet.id) {
          sendPacket({ id: packet.id, error: error instanceof Error ? error.message : String(error) });
        } else {
          console.error('Desket host notification failed:', error);
        }
      }
    } else if (packet.id) {
      const task = pending.get(packet.id);
      if (!task) return;
      pending.delete(packet.id);
      clearTimeout(task.timer);
      if (packet.error) task.reject(new Error(packet.error));
      else task.resolve(packet.result);
    }
  });
  input.on('close', () => {
    connected = false;
    onError('disconnected');
    for (const task of pending.values()) {
      clearTimeout(task.timer);
      task.reject(new Error('Desket host disconnected'));
    }
    pending.clear();
    onDisconnect();
  });

  return { send, call };
}
