// Raw bodies are held only by a short-lived, explicitly enabled local inspector.
// The system log receives a separate, fixed set of transport measurements.
const { randomUUID } = require('node:crypto');
const CAPTURE_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const MAX_BODY_BYTES = 512 * 1024; // Per direction, before UTF-8 decoding.
const ERROR_READ_MS = 1500; // Bound extra work when a server rejects a request.
const ERROR_JSON_BYTES = 16 * 1024; // Only classify small, complete Gemini error envelopes.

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

function redact(bytes, key) {
  let value = bytes.toString('utf8');
  if (key) value = value.split(key).join('[redacted]');
  return value.replace(/("(?:authorization|api[_-]?key|x-goog-api-key|cookie|set-cookie|password|token|(?:access|refresh|continuation)_token|client_secret|signature)"\s*:\s*")(?:\\.|[^"\\])*/gi, '$1[redacted]')
    .replace(/Bearer\s+[^\s"'<>]+/gi, 'Bearer [redacted]');
}

function createModelCapture() {
  const entries = new Map();
  let until = 0, timer;
  function clear() {
    clearTimeout(timer);
    until = 0;
    entries.clear();
  }
  function active() {
    if (until && Date.now() >= until) clear();
    return until;
  }
  function set(enabled) {
    clear();
    if (enabled) {
      until = Date.now() + CAPTURE_MS;
      timer = setTimeout(clear, CAPTURE_MS);
      timer.unref?.();
    }
    return { until };
  }
  function start(requestId, attempt, method, route, body, key) {
    if (!active()) return;
    const id = randomUUID();
    if (entries.size >= MAX_ATTEMPTS) entries.delete(entries.keys().next().value);
    const bytes = Buffer.from(typeof body === 'string' ? body.slice(0, MAX_BODY_BYTES + 1) : body ?? '');
    const record = { requestId, attempt, method, route, request: redact(bytes.subarray(0, MAX_BODY_BYTES), key),
      requestTruncated: bytes.length > MAX_BODY_BYTES, response: '', responseTruncated: false, complete: false };
    entries.set(id, { record, buffer: Buffer.alloc(MAX_BODY_BYTES), size: 0 });
    return {
      chunk(value) {
        const entry = entries.get(id);
        if (!entry || entry.record.complete) return;
        const part = value.subarray(0, MAX_BODY_BYTES - entry.size);
        if (part.length) entry.buffer.set(part, entry.size);
        entry.size += part.length;
        if (part.length < value.length) entry.record.responseTruncated = true;
      },
      finish(status, complete) {
        const entry = entries.get(id);
        if (!entry || entry.record.complete) return;
        entry.record.status = status;
        entry.record.response = redact(entry.buffer.subarray(0, entry.size), key);
        entry.record.responseTruncated ||= !complete;
        entry.record.complete = true;
        entry.buffer = null;
      },
    };
  }
  function read(requestId) {
    const expires = active();
    const attempts = Array.from(entries.values(), item => item.record)
      .filter(item => item.requestId === requestId && item.complete);
    return { until: expires, attempts: structuredClone(attempts) };
  }
  return { start, read, set, active, clear };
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
    const capture = diagnostics?.captureModel?.(requestId, attempt, init.method, endpoint, init.body, key);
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
