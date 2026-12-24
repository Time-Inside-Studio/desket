const { randomUUID } = require('node:crypto');

// Direct, transient events. The authenticated link supplies the peer identity.
const maxEventBytes = 2048;
const maxLifetimeMs = 10_000;
const replayWindow = 256;
type DeviceEvent = {
  type: 'event'; v: 1; stream: string; seq: number;
  topic: string; body: string; sentAt: number; ttlMs: number;
};

function valid(event: DeviceEvent, now: number) {
  return event?.type === 'event' && event.v === 1 &&
    typeof event.stream === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(event.stream) &&
    Number.isSafeInteger(event.seq) && event.seq > 0 &&
    typeof event.topic === 'string' && /^[a-z][a-z0-9.]{0,63}$/.test(event.topic) &&
    typeof event.body === 'string' && Number.isSafeInteger(event.sentAt) &&
    Number.isSafeInteger(event.ttlMs) && event.ttlMs > 0 && event.ttlMs <= maxLifetimeMs &&
    event.sentAt <= now + maxLifetimeMs && now - event.sentAt < event.ttlMs &&
    Buffer.byteLength(JSON.stringify(event)) <= maxEventBytes;
}

function createDeviceEvents() {
  const stream = randomUUID();
  let sequence = 0;
  const seen = new Map<string, Set<string>>();
  return {
    frame(topic: string, body: string, ttlMs: number) {
      const event: DeviceEvent = { type: 'event', v: 1, stream, seq: ++sequence, topic, body, sentAt: Date.now(), ttlMs };
      return valid(event, event.sentAt) ? event : undefined;
    },
    accept(peer: string, event: DeviceEvent) {
      if (!valid(event, Date.now())) return false;
      const ids = seen.get(peer) ?? new Set<string>();
      const key = event.stream + ':' + event.seq;
      if (ids.has(key)) return false;
      ids.add(key);
      if (ids.size > replayWindow) ids.delete(ids.values().next().value!);
      seen.set(peer, ids);
      return true;
    },
    forget(peer: string) { seen.delete(peer); },
    clear() { seen.clear(); },
  };
}

module.exports = { createDeviceEvents };
