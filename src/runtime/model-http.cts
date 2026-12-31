// Raw bodies are held only by a short-lived, explicitly enabled local inspector.
// The system log receives a separate, fixed set of transport measurements.
const { randomUUID } = require('node:crypto');
const CAPTURE_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const MAX_BODY_BYTES = 512 * 1024; // Per direction, before UTF-8 decoding.
const ERROR_READ_MS = 1500; // Bound extra work when a server rejects a request.
const ERROR_JSON_BYTES = 16 * 1024; // Only classify small, complete Gemini error envelopes.
const IDENTIFIER = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;
const ROUTE_CATEGORIES = new Set(['models', 'chat/completions', 'responses', 'messages', 'interactions']);
const SENSITIVE_FIELD_RE = /("(?:authorization|api[_-]?key|x-goog-api-key|cookie|set-cookie|password|token|(?:access|refresh|continuation)_token|client_secret|signature)"\s*:\s*")(?:\\[\s\S]|[^"\\]|\\$)*/gi;
const BEARER_RE = /Bearer\s+[^\s"'<>]+/gi;

// ListModels uses Google RPC errors. Interactions can instead return a string code.
// Neither provider messages nor arbitrary error codes may enter ordinary logs or UI.
function geminiReason(status: number, bytes: Buffer) {
  let error;
  try { error = JSON.parse(bytes.toString('utf8'))?.error; } catch { return; }
  if (!error || typeof error !== 'object') return;
  const message = typeof error.message === 'string' ? error.message : '';
  const details = Array.isArray(error.details) ? error.details : [];
  if (status === 400) {
    if (/user location is not supported|not (?:available|supported) in your (?:country|region|location)/i.test(message)) return 'gemini-region';
    if (details.some(d => ['API_KEY_INVALID','API_KEY_EXPIRED'].includes(d?.reason)) || /api key (?:not valid|is invalid|expired)/i.test(message)) return 'gemini-key';
    if (/thinking[_ ]?(?:level|budget)/i.test(message)) return 'gemini-thinking';
    if (/max[_ ]?output[_ ]?tokens/i.test(message)) return 'gemini-output-limit';
    if (error.status === 'INVALID_ARGUMENT' || error.code === 'invalid_request') return 'gemini-argument';
  }
  if (status === 429 && (/requests per day|daily quota|requestsperday/i.test(message) ||
    details.some(d => Array.isArray(d?.violations) && d.violations.some(v => /requestsperday/i.test(v?.quotaId))))) return 'gemini-daily-quota';
  if (status === 503 && /high demand|overloaded/i.test(message)) return 'gemini-busy';
}

function safeIdentifier(value) {
  return typeof value === 'string' && IDENTIFIER.test(value) ? value : undefined;
}

function safeMethod(method) {
  return typeof method === 'string' && /^[A-Za-z]{1,16}$/.test(method) ? method.toUpperCase() : 'OTHER';
}

function safeRouteCategory(routeCategory, method, route) {
  if (typeof routeCategory === 'string') return ROUTE_CATEGORIES.has(routeCategory) ? routeCategory : 'other';
  if (typeof route === 'string') {
    const match = route.match(/(?:^|\/)(interactions|models|chat\/completions|messages|responses)(?:$|\?)/);
    if (match) return match[1];
  }
  if (typeof method === 'string' && method.toUpperCase() === 'GET' && typeof route === 'string' && route.includes('models')) {
    return 'models';
  }
  return 'other';
}

function keyVariants(key) {
  if (typeof key !== 'string' || !key) return [];
  const candidates = new Set<string>();
  candidates.add(key);
  try { candidates.add(JSON.stringify(key).slice(1, -1)); } catch {}
  try { candidates.add(encodeURIComponent(key)); } catch {}
  return [...candidates].filter(Boolean).sort((a, b) => b.length - a.length);
}

function trimUtf8Tail(buf, truncated) {
  if (!truncated || buf.length === 0) return buf;
  let i = buf.length - 1;
  let contCount = 0;
  while (i >= 0 && contCount < 4 && (buf[i] & 0xc0) === 0x80) {
    i--;
    contCount++;
  }
  if (i < 0 || contCount >= 4) return buf;
  const lead = buf[i];
  if (lead < 0x80) return buf;
  const expected = (lead & 0xe0) === 0xc0 ? 2 : (lead & 0xf0) === 0xe0 ? 3 : (lead & 0xf8) === 0xf0 ? 4 : 0;
  if (expected > 0 && 1 + contCount < expected) return buf.subarray(0, i);
  return buf;
}

function hasStraddlingVariant(rawBytes, overflowBytes, variantBuffers) {
  if (!overflowBytes || overflowBytes.length === 0 || variantBuffers.length === 0) return false;
  for (const vBuf of variantBuffers) {
    if (vBuf.length < 2) continue;
    const tail = rawBytes.subarray(Math.max(0, rawBytes.length - (vBuf.length - 1)));
    const head = overflowBytes.subarray(0, vBuf.length - 1);
    if (tail.length && head.length && Buffer.concat([tail, head]).includes(vBuf)) return true;
  }
  return false;
}

function redactSide(rawBytes, truncated, key, overflowBytes = null) {
  const safeBytes = trimUtf8Tail(rawBytes, truncated);
  let value = safeBytes.toString('utf8');
  const variants = keyVariants(key);
  let maskedAtEnd = false;
  const rawLen = value.length;
  value = value.replace(SENSITIVE_FIELD_RE, (match, prefix, offset) => {
    if (truncated && offset + match.length === rawLen) maskedAtEnd = true;
    return prefix + '[redacted]';
  });
  const afterFieldsLen = value.length;
  value = value.replace(BEARER_RE, (match, offset) => {
    if (truncated && offset + match.length === afterFieldsLen) maskedAtEnd = true;
    return 'Bearer [redacted]';
  });
  for (const variant of variants) {
    value = value.split(variant).join('[redacted]');
  }
  if (truncated && !maskedAtEnd && variants.length) {
    const variantBuffers = variants.map(v => Buffer.from(v, 'utf8'));
    if (hasStraddlingVariant(rawBytes, overflowBytes, variantBuffers)) {
      return { text: '', unsafe: true };
    }
    for (const variant of variants) {
      if (variant.length < 4) continue;
      const maxPrefix = Math.min(variant.length - 1, value.length);
      for (let len = maxPrefix; len >= 4; len--) {
        if (value.endsWith(variant.slice(0, len))) return { text: '', unsafe: true };
      }
    }
  }
  return { text: value, unsafe: false };
}

function summaryOf(record) {
  const item: Record<string, unknown> = {
    id: record.id,
    batchId: record.batchId,
    requestId: record.requestId,
    attempt: record.attempt,
    startedAt: record.startedAt,
    method: record.method,
    routeCategory: record.routeCategory,
    complete: record.complete,
    captureFailed: record.captureFailed,
    requestHasContent: record.requestHasContent,
    requestTruncated: record.requestTruncated,
    requestUnsafe: record.requestUnsafe,
    requestAvailable: record.requestAvailable,
    responseHasContent: record.responseHasContent,
    responseTruncated: record.responseTruncated,
    responseExceeded: record.responseExceeded,
    responseInterrupted: record.responseInterrupted,
    responseUnsafe: record.responseUnsafe,
    responseAvailable: record.responseAvailable,
  };
  if (record.operation !== undefined) item.operation = record.operation;
  if (record.characterId !== undefined) item.characterId = record.characterId;
  if (record.status !== undefined) item.status = record.status;
  return item;
}

function createModelCapture(options: { now?: () => number } = {}) {
  const now = typeof options?.now === 'function' ? options.now : Date.now;
  const entries = new Map();
  const evicted = [];
  let until = 0, batchId: string | null = null, timer;
  function clear() {
    clearTimeout(timer);
    timer = undefined;
    until = 0;
    batchId = null;
    entries.clear();
    evicted.length = 0;
  }
  function active() {
    if (until && now() >= until) clear();
    return until;
  }
  function set(enabled) {
    if (enabled) {
      if (active()) return { until, batchId, active: true };
      clear();
      batchId = randomUUID();
      until = now() + CAPTURE_MS;
      timer = setTimeout(clear, CAPTURE_MS);
      timer.unref?.();
      return { until, batchId, active: true };
    }
    clear();
    return { until: 0, batchId: null, active: false };
  }
  function start(requestId, attempt, method, route, body, key, meta?: { operation?: string; characterId?: string; routeCategory?: string }) {
    if (!active()) return;
    const entryBatchId = batchId;
    const id = randomUUID();
    const startedAt = new Date(now()).toISOString();
    if (entries.size >= MAX_ATTEMPTS) {
      const oldestKey = entries.keys().next().value;
      const oldest = entries.get(oldestKey);
      entries.delete(oldestKey);
      if (oldest) {
        evicted.push({
          id: oldest.record.id,
          requestId: oldest.record.requestId,
          attempt: oldest.record.attempt,
          startedAt: oldest.record.startedAt,
        });
        if (evicted.length > MAX_ATTEMPTS) evicted.shift();
      }
    }
    const variants = keyVariants(key);
    const maxOverflow = variants.length ? Math.min(Math.max(...variants.map(v => Buffer.byteLength(v, 'utf8'))), 16384) : 0;
    const operation = safeIdentifier(meta?.operation);
    const characterId = safeIdentifier(meta?.characterId);
    const record: Record<string, unknown> = {
      id,
      batchId: entryBatchId,
      requestId,
      attempt,
      startedAt,
      ...(operation !== undefined ? { operation } : {}),
      ...(characterId !== undefined ? { characterId } : {}),
      method: safeMethod(method),
      routeCategory: safeRouteCategory(meta?.routeCategory, method, route),
      route,
      complete: false,
      captureFailed: false,
      requestHasContent: false,
      requestTruncated: false,
      requestUnsafe: false,
      requestAvailable: false,
      request: '',
      responseHasContent: false,
      responseTruncated: false,
      responseExceeded: false,
      responseInterrupted: false,
      responseUnsafe: false,
      responseAvailable: false,
      response: '',
    };
    try {
      const hasBody = body !== undefined && body !== null && body !== '' &&
        (!ArrayBuffer.isView(body) || body.byteLength > 0);
      if (hasBody) {
        record.requestHasContent = true;
        let fullBuf: Buffer;
        if (typeof body === 'string') {
          const sliceLen = MAX_BODY_BYTES + maxOverflow + 8;
          const sliced = body.length > sliceLen ? body.slice(0, sliceLen) : body;
          fullBuf = Buffer.from(sliced, 'utf8');
        } else if (Buffer.isBuffer(body)) {
          fullBuf = body.subarray(0, MAX_BODY_BYTES + maxOverflow + 1);
        } else if (ArrayBuffer.isView(body)) {
          fullBuf = Buffer.from(body.buffer, body.byteOffset, Math.min(body.byteLength, MAX_BODY_BYTES + maxOverflow + 1));
        } else {
          fullBuf = Buffer.from(String(body).slice(0, MAX_BODY_BYTES + maxOverflow + 8), 'utf8');
        }
        const truncated = fullBuf.length > MAX_BODY_BYTES;
        const rawBytes = truncated ? fullBuf.subarray(0, MAX_BODY_BYTES) : fullBuf;
        const overflowBytes = truncated && maxOverflow > 0 ? fullBuf.subarray(MAX_BODY_BYTES, MAX_BODY_BYTES + maxOverflow) : null;
        const redaction = redactSide(rawBytes, truncated, key, overflowBytes);
        record.requestTruncated = truncated;
        record.requestUnsafe = redaction.unsafe;
        record.requestAvailable = !redaction.unsafe;
        record.request = redaction.text;
      }
    } catch {
      record.captureFailed = true;
      if (record.requestHasContent) {
        record.requestUnsafe = true;
        record.requestAvailable = false;
        record.request = '';
      }
    }
    entries.set(id, {
      record,
      buffer: Buffer.alloc(MAX_BODY_BYTES),
      size: 0,
      overflow: null as Buffer | null,
      overflowSize: 0,
      maxOverflow,
    });
    return {
      chunk(value) {
        if (!active() || batchId !== entryBatchId) return;
        const entry = entries.get(id);
        if (!entry || entry.record.complete) return;
        try {
          const buf = Buffer.isBuffer(value)
            ? value
            : ArrayBuffer.isView(value)
              ? Buffer.from(value.buffer, value.byteOffset, value.byteLength)
              : Buffer.from(value);
          const part = buf.subarray(0, MAX_BODY_BYTES - entry.size);
          if (part.length) {
            entry.buffer.set(part, entry.size);
            entry.size += part.length;
          }
          const extra = buf.subarray(part.length);
          if (extra.length > 0) {
            entry.record.responseExceeded = true;
            if (entry.maxOverflow > 0 && entry.overflowSize < entry.maxOverflow) {
              entry.overflow ||= Buffer.alloc(entry.maxOverflow);
              const copyLen = Math.min(extra.length, entry.maxOverflow - entry.overflowSize);
              extra.subarray(0, copyLen).copy(entry.overflow, entry.overflowSize);
              entry.overflowSize += copyLen;
            }
          }
        } catch {
          entry.record.captureFailed = true;
          entry.record.responseUnsafe = true;
          entry.record.responseAvailable = false;
          entry.record.response = '';
        }
      },
      finish(status, complete) {
        if (!active() || batchId !== entryBatchId) return;
        const entry = entries.get(id);
        if (!entry || entry.record.complete) return;
        try {
          if (typeof status === 'number' && Number.isFinite(status)) entry.record.status = status;
          const hasContent = entry.size > 0;
          entry.record.responseHasContent = hasContent;
          entry.record.responseInterrupted = !complete;
          entry.record.responseTruncated = entry.record.responseExceeded || entry.record.responseInterrupted;
          if (hasContent && !entry.record.captureFailed) {
            const rawBytes = entry.buffer.subarray(0, entry.size);
            const overflow = entry.overflow ? entry.overflow.subarray(0, entry.overflowSize) : null;
            const redaction = redactSide(rawBytes, entry.record.responseTruncated, key, overflow);
            entry.record.response = redaction.text;
            entry.record.responseUnsafe = redaction.unsafe;
            entry.record.responseAvailable = !redaction.unsafe;
          } else if (entry.record.captureFailed && hasContent) {
            entry.record.response = '';
            entry.record.responseUnsafe = true;
            entry.record.responseAvailable = false;
          }
        } catch {
          entry.record.captureFailed = true;
          entry.record.response = '';
          if (entry.size > 0) {
            entry.record.responseHasContent = true;
            entry.record.responseUnsafe = true;
          }
          entry.record.responseAvailable = false;
        } finally {
          entry.record.complete = true;
          entry.buffer = null;
          entry.overflow = null;
        }
      },
    };
  }
  function status() {
    const expires = active();
    if (!expires) {
      return {
        active: false,
        batchId: null,
        until: 0,
        capacity: MAX_ATTEMPTS,
        count: 0,
        inProgressCount: 0,
        items: [],
        evicted: [],
      };
    }
    const items = [];
    let inProgressCount = 0;
    for (const entry of entries.values()) {
      if (!entry.record.complete) inProgressCount++;
      items.push(summaryOf(entry.record));
    }
    return {
      active: true,
      batchId,
      until: expires,
      capacity: MAX_ATTEMPTS,
      count: items.length,
      inProgressCount,
      items,
      evicted: evicted.map(item => ({ ...item })),
    };
  }
  function read(requestId) {
    const expires = active();
    const attempts = Array.from(entries.values(), item => item.record)
      .filter(item => item.requestId === requestId && item.complete);
    return { until: expires, attempts: structuredClone(attempts) };
  }
  function readAttempt(input) {
    const expires = active();
    if (!expires || !batchId) {
      return { active: false, until: 0, batchId: null, found: false, reason: 'inactive' };
    }
    if (input?.batchId !== batchId) {
      return { active: true, until: expires, batchId, found: false, reason: 'batch-mismatch' };
    }
    const entry = typeof input?.entryId === 'string' ? entries.get(input.entryId) : undefined;
    if (entry) {
      if (entry.record.requestId !== input.requestId) {
        return { active: true, until: expires, batchId, found: false, reason: 'not-found' };
      }
      if (!entry.record.complete) {
        return { active: true, until: expires, batchId, found: true, item: summaryOf(entry.record) };
      }
      return { active: true, until: expires, batchId, found: true, item: summaryOf(entry.record), attempt: structuredClone(entry.record) };
    }
    if (evicted.some(item => item.id === input?.entryId && item.requestId === input?.requestId)) {
      return { active: true, until: expires, batchId, found: false, reason: 'evicted' };
    }
    return { active: true, until: expires, batchId, found: false, reason: 'not-found' };
  }
  return { start, read, readAttempt, status, set, active, clear };
}

function requestTrace(diagnostics, scope, operation, requestId = randomUUID()) {
  const started = Date.now();
  const details: Record<string, string | number> = { operation, requestId };
  let attempt = 0, ended = false;
  diagnostics?.event('model.request.started', { module: 'model', category: 'business', status: 'started', scope, details });
  function http(url, init, provider, key) {
    const protocol = ['chat', 'messages', 'responses', 'interactions'].includes(provider) ? provider : 'chat';
    if (protocol !== 'responses' && protocol !== 'interactions') delete details.reasoningEffort;
    const route = init.method === 'GET' ? 'models' : protocol === 'chat' ? 'chat/completions' : protocol;
    const target = new URL(url);
    const service = target.hostname === 'generativelanguage.googleapis.com' ? 'google' : 'custom';
    delete details.reason;
    const measurement: Record<string, string | number> = { attempt: ++attempt, method: init.method, protocol, service, route, bytes: 0, stage: 'connect' };
    const endpoint = target.pathname.match(/\/(v1(?:beta\d*)?\/)?(openai\/)?(interactions|models|chat\/completions|messages|responses)$/)?.[0] || '/' + route;
    const capture = diagnostics?.captureModel?.(requestId, attempt, init.method, endpoint, init.body, key, {
      operation,
      characterId: scope?.characterId,
      routeCategory: route,
    });
    const sent = Date.now();
    return {
      capture,
      proxy(kind: string) { measurement.proxy = kind; },
      rejection(reason: string) { details.reason = reason; },
      headers(response) {
        const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        measurement.kind = type === 'text/event-stream' ? 'sse' : type === 'application/json' ? 'json' : 'other';
        measurement.httpStatus = response.status;
        measurement.headersMs = Date.now() - sent;
        measurement.stage = response.ok ? 'read' : 'http';
      },
      chunk(value) {
        measurement.bytes += value.byteLength;
        capture?.chunk(value);
      },
      finish(complete) {
        capture?.finish(measurement.httpStatus, complete);
        if (complete && measurement.stage === 'read') measurement.stage = 'decode';
        for (const field of ['httpStatus', 'headersMs', 'kind', 'finish', 'outputChars', 'shape', 'inputTokens', 'outputTokens', 'totalTokens', 'thinkingTokens']) delete details[field];
        Object.assign(details, measurement);
      },
    };
  }
  function note(value) {
    if (Number.isSafeInteger(value?.outputBudget?.tokens)) details.outputBudget = value.outputBudget.tokens;
    if (Number.isSafeInteger(value?.maxOutputTokens)) details.outputBudget = value.maxOutputTokens;
    if (value?.reasoningEffort) details.reasoningEffort = value.reasoningEffort;
    const usage = value?.usage;
    const reasoning = usage?.completion_tokens_details?.reasoning_tokens;
    if (Number.isSafeInteger(reasoning)) details.thinkingTokens = reasoning;
    if (Number.isSafeInteger(usage?.prompt_tokens)) details.inputTokens = usage.prompt_tokens;
    if (Number.isSafeInteger(usage?.completion_tokens)) details.outputTokens = usage.completion_tokens;
    if (Number.isSafeInteger(usage?.total_tokens)) details.totalTokens = usage.total_tokens;
    const result = value?.response;
    if (result && Number.isSafeInteger(result.chars)) {
      details.stage = 'content';
      details.outputChars = result.chars;
      if (['stop','length','content_filter','other'].includes(result.finish)) details.finish = result.finish;
      if (['string','text-parts','missing'].includes(result.shape)) details.shape = result.shape;
    }
  }
  function end(status, error) {
    if (ended) return;
    ended = true;
    const failed = status === 'error';
    diagnostics?.event('model.request.finished', { module: 'model', category: failed ? 'error' : 'business',
      level: failed ? 'error' : 'info', status: failed ? 'failed' : status === 'cancelled' ? 'cancelled' : 'succeeded',
      scope, details: { ...details, durationMs: Date.now() - started }, ...(failed ? { error } : {}) });
  }
  return { http, note, end, request() {}, response() {} };
}

// Tap the same reader as the parser. Never clone the stream or replay a request.
async function fetchModel(url, init, trace, provider, key) {
  const exchange = trace?.http?.(url, init, provider, key);
  let response;
  try { response = await require('./system-proxy.cjs').networkFetch(url, init, exchange?.proxy); }
  catch (error) { exchange?.finish(false); throw error; }
  const classify = provider === 'interactions' && [400, 429, 503].includes(response.status);
  if (!exchange && !classify) return response;
  exchange?.headers(response);
  const reader = response.body?.getReader();
  if (!reader) { exchange?.finish(true); return response; }
  let finished = false;
  function finish(complete) {
    if (finished) return;
    finished = true;
    exchange?.finish(complete);
  }
  async function read() {
    try {
      const item = await reader.read();
      if (item.done) finish(true);
      else exchange?.chunk(item.value);
      return item;
    } catch (error) { finish(false); throw error; }
  }
  async function cancel() {
    finish(false);
    await reader.cancel().catch(() => {});
  }
  if (!response.ok) {
    let reason;
    if (exchange?.capture || classify) {
      const timeout = setTimeout(() => void cancel(), ERROR_READ_MS);
      try {
        const limit = exchange?.capture ? MAX_BODY_BYTES : ERROR_JSON_BYTES;
        const chunks = [];
        let size = 0;
        while (size <= limit) {
          const item = await read();
          if (item.done) {
            if (classify && size <= ERROR_JSON_BYTES) reason = geminiReason(response.status, Buffer.concat(chunks));
            break;
          }
          size += item.value.byteLength;
          if (classify && size <= ERROR_JSON_BYTES) chunks.push(item.value);
        }
      } catch { /* Preserve the original HTTP status. */ }
      finally { clearTimeout(timeout); }
    }
    if (!finished) await cancel();
    if (reason) exchange?.rejection?.(reason);
    const errorHint = reason && require('./platform/locales/native-zh-CN.cjs')['native-' + reason];
    return { ok: false, status: response.status, headers: response.headers, body: null, errorHint };
  }
  return { ok: true, status: response.status, headers: response.headers, body: { getReader: () => ({ read, cancel }) } };
}
module.exports = { createModelCapture, requestTrace, fetchModel };
