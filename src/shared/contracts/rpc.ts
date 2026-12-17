export type RpcRequest = { id?: number; method: string; params?: unknown };
export type RpcResponse = { id: number; result: unknown; error?: never } | { id: number; error: string; result?: never };
export type RpcPacket = RpcRequest | RpcResponse;

export function isRpcId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function parseRpcPacket(value: unknown): RpcPacket | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const packet = value as Record<string, unknown>;
  const keys = Object.keys(packet);
  if (Object.hasOwn(packet, 'method')) {
    if (keys.some(key => !['id', 'method', 'params'].includes(key)) ||
      typeof packet.method !== 'string' || packet.method.length === 0 || packet.method.length > 128 ||
      Object.hasOwn(packet, 'id') && !isRpcId(packet.id)) return null;
    return packet as RpcRequest;
  }
  if (keys.some(key => !['id', 'result', 'error'].includes(key)) || !isRpcId(packet.id)) return null;
  const result = Object.hasOwn(packet, 'result'), error = Object.hasOwn(packet, 'error');
  if (result === error || error && (typeof packet.error !== 'string' || packet.error.length === 0)) return null;
  return packet as RpcResponse;
}
