export type RendererInvoke = {
  id: number;
  channel: string;
  kind?: 'invoke' | 'send';
  args?: unknown[] | null;
};

export type ProtocolRequest = {
  id?: number;
  url: string;
  method?: string;
  headers?: Record<string, string>;
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function windowId(value: unknown, allowZero = false): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= (allowZero ? 0 : 1);
}

function channelName(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 256 &&
    ![...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  );
}

export function isRendererInvoke(value: unknown): value is RendererInvoke {
  return (
    record(value) &&
    windowId(value.id) &&
    typeof value.channel === 'string' &&
    channelName(value.channel) &&
    (value.kind === undefined || value.kind === 'invoke' || value.kind === 'send') &&
    (value.args === undefined || value.args === null || (Array.isArray(value.args) && value.args.length <= 64))
  );
}

export function isProtocolRequest(value: unknown): value is ProtocolRequest {
  if (
    !record(value) ||
    (value.id !== undefined && !windowId(value.id, true)) ||
    typeof value.url !== 'string' ||
    value.url.length === 0 ||
    value.url.length > 16384 ||
    value.url.includes('\0') ||
    (value.method !== undefined && (typeof value.method !== 'string' || !/^[A-Z]+$/.test(value.method)))
  )
    return false;
  if (
    value.headers !== undefined &&
    (!record(value.headers) ||
      Object.keys(value.headers).length > 256 ||
      Object.values(value.headers).some((header) => typeof header !== 'string'))
  )
    return false;
  try {
    new URL(value.url);
    return true;
  } catch {
    return false;
  }
}
