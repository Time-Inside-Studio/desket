import { createInterface } from 'node:readline';
import { createHostProtocol } from '../src/shared/core/host';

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
  const input = createInterface({ input: streams?.input ?? process.stdin, crlfDelay: Infinity });
  const output = streams?.write ?? process.stdout.write.bind(process.stdout);
  const protocol = createHostProtocol({
    dispatch: receive,
    onError,
    write(packet) {
      if ('method' in packet && contextEligible(packet.method, packet.params)) {
        packet.params = attachContext(packet.method, packet.params, getContext());
      }
      output(JSON.stringify(packet) + '\n');
    },
    scheduleTimeout(method, expire) {
      const timer = setTimeout(expire, /^(?:dialog|credential|menu)\./.test(method) ? 10 * 60_000 : 30_000);
      return () => clearTimeout(timer);
    },
  });

  input.on('line', async (line) => {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (error) {
      onError('invalid-message', undefined, error);
      console.error('Invalid Desket host message:', error);
      return;
    }
    await protocol.receive(value);
  });
  input.on('close', () => {
    protocol.disconnect();
    onError('disconnected');
    onDisconnect();
  });

  return { send: protocol.send, call: protocol.call };
}
