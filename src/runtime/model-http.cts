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
const SENSITIVE_FIELD_NAME_RE = /^(?:authorization|api[_-]?key|x-goog-api-key|cookie|set-cookie|password|token|(?:access|refresh|continuation)_token|client_secret|signature)$/i;
const BEARER_RE = /Bearer\s+[^\s"'<>]+/gi;
const SIMPLE_JSON_ESCAPES: Record<number, string> = {
  0x22: '"',
  0x5c: '\\',
  0x2f: '/',
  0x62: '\b',
  0x66: '\f',
  0x6e: '\n',
  0x72: '\r',
  0x74: '\t',
};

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

function decodedTargets(key) {
  if (typeof key !== 'string' || !key) return [];
  const candidates = new Set<string>([key]);
  try { candidates.add(encodeURIComponent(key)); } catch {}
  return [...candidates].filter(Boolean).sort((a, b) => b.length - a.length);
}

function maxOverflowForKey(key) {
  if (typeof key !== 'string' || !key) return 0;
  let maxBytes = 0;
  for (const variant of keyVariants(key)) {
    maxBytes = Math.max(maxBytes, Buffer.byteLength(variant, 'utf8'), variant.length * 6);
  }
  return Math.min(maxBytes, 16384);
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

function hasStraddlingVariant(rawBytes, overflowBytes, variantBuffers, interrupted: boolean) {
  if (!overflowBytes || overflowBytes.length === 0 || variantBuffers.length === 0) return false;
  for (const vBuf of variantBuffers) {
    if (vBuf.length < 2) continue;
    const tail = rawBytes.subarray(Math.max(0, rawBytes.length - (vBuf.length - 1)));
    const head = overflowBytes.subarray(0, vBuf.length - 1);
    const boundary = Buffer.concat([tail, head]);
    if (boundary.includes(vBuf)) return true;
    if (interrupted) {
      // The stream can end inside the credential even after crossing the capture limit.
      // Only a suffix starting in retained bytes can expose a prefix to the reader.
      for (let len = Math.min(boundary.length, vBuf.length - 1); len > head.length; len--) {
        if (boundary.subarray(-len).equals(vBuf.subarray(0, len))) return true;
      }
    }
  }
  return false;
}

function scanStringContent(text: string, contentStart: number) {
  const len = text.length;
  let p = contentStart;
  let hasBackslash = false;
  while (p < len) {
    const ch = text.charCodeAt(p);
    if (ch === 0x22) {
      return { contentStart, contentEnd: p, nextPos: p + 1, closed: true, stoppedAtEof: false, hasBackslash };
    }
    if (ch === 0x0a || ch === 0x0d) {
      return { contentStart, contentEnd: p, nextPos: p, closed: false, stoppedAtEof: false, hasBackslash };
    }
    if (ch === 0x5c) {
      hasBackslash = true;
      if (p + 1 >= len) {
        return { contentStart, contentEnd: p + 1, nextPos: p + 1, closed: false, stoppedAtEof: true, hasBackslash };
      }
      const nextCh = text.charCodeAt(p + 1);
      if (nextCh === 0x0a || nextCh === 0x0d) {
        return { contentStart, contentEnd: p + 1, nextPos: p + 1, closed: false, stoppedAtEof: false, hasBackslash };
      }
      p += 2;
      continue;
    }
    p++;
  }
  return { contentStart, contentEnd: len, nextPos: len, closed: false, stoppedAtEof: true, hasBackslash };
}

function decodeJsonStringContent(text: string, start: number, end: number, stoppedAtEof: boolean) {
  let decoded = '';
  const spanStarts: number[] = [];
  const spanEnds: number[] = [];
  let incompleteKind: 'none' | 'backslash' | 'unicode' = 'none';
  let incompleteEscapeStart = -1;
  let incompleteHexPrefix = '';
  let p = start;
  while (p < end) {
    const ch = text.charCodeAt(p);
    if (ch !== 0x5c) {
      decoded += text[p];
      spanStarts.push(p);
      spanEnds.push(p + 1);
      p++;
      continue;
    }
    if (p + 1 >= end) {
      if (stoppedAtEof) {
        incompleteKind = 'backslash';
        incompleteEscapeStart = p;
      } else {
        decoded += '\\';
        spanStarts.push(p);
        spanEnds.push(p + 1);
      }
      break;
    }
    const esc = text.charCodeAt(p + 1);
    const simple = SIMPLE_JSON_ESCAPES[esc];
    if (simple !== undefined) {
      decoded += simple;
      spanStarts.push(p);
      spanEnds.push(p + 2);
      p += 2;
      continue;
    }
    if (esc === 0x75) {
      const hex = text.slice(p + 2, p + 6);
      if (p + 6 <= end && /^[0-9a-fA-F]{4}$/.test(hex)) {
        decoded += String.fromCharCode(parseInt(hex, 16));
        spanStarts.push(p);
        spanEnds.push(p + 6);
        p += 6;
        continue;
      }
      if (stoppedAtEof && p + 6 > end && /^[0-9a-fA-F]*$/.test(hex)) {
        incompleteKind = 'unicode';
        incompleteEscapeStart = p;
        incompleteHexPrefix = hex;
        break;
      }
    }
    decoded += '\\';
    spanStarts.push(p);
    spanEnds.push(p + 1);
    p++;
  }
  const lastCode = decoded.length > 0 ? decoded.charCodeAt(decoded.length - 1) : 0;
  const loneHighSurrogateAtEnd = stoppedAtEof && incompleteKind === 'none' && lastCode >= 0xd800 && lastCode <= 0xdbff;
  return { decoded, spanStarts, spanEnds, incompleteKind, incompleteEscapeStart, incompleteHexPrefix, loneHighSurrogateAtEnd };
}

function findSensitiveValueQuote(text: string, pos: number) {
  let p = pos;
  while (p < text.length && (text[p] === ' ' || text[p] === '\t' || text[p] === '\r' || text[p] === '\n')) p++;
  if (p >= text.length || text[p] !== ':') return -1;
  p++;
  while (p < text.length && (text[p] === ' ' || text[p] === '\t' || text[p] === '\r' || text[p] === '\n')) p++;
  return p < text.length && text[p] === '"' ? p : -1;
}

function collectDecodedRedactions(
  decoded: string,
  spanStarts: number[] | null,
  spanEnds: number[] | null,
  baseOffset: number,
  targets: string[],
  stoppedAtEof: boolean,
) {
  const hits: Array<{ start: number; end: number; replacement: string; atEof: boolean }> = [];
  for (const target of targets) {
    let idx = decoded.indexOf(target);
    while (idx !== -1) {
      const matchEnd = idx + target.length;
      const origStart = spanStarts ? spanStarts[idx] : baseOffset + idx;
      const origEnd = spanEnds ? spanEnds[matchEnd - 1] : baseOffset + matchEnd;
      hits.push({ start: origStart, end: origEnd, replacement: '[redacted]', atEof: false });
      idx = decoded.indexOf(target, matchEnd);
    }
  }
  BEARER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = BEARER_RE.exec(decoded)) !== null) {
    const matchEnd = match.index + match[0].length;
    const origStart = spanStarts ? spanStarts[match.index] : baseOffset + match.index;
    const origEnd = spanEnds ? spanEnds[matchEnd - 1] : baseOffset + matchEnd;
    hits.push({
      start: origStart,
      end: origEnd,
      replacement: 'Bearer [redacted]',
      atEof: stoppedAtEof && matchEnd === decoded.length,
    });
  }
  if (hits.length === 0) return hits;
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged = [hits[0]];
  for (let i = 1; i < hits.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = hits[i];
    if (cur.start < prev.end) {
      if (cur.end > prev.end) {
        prev.end = cur.end;
        prev.replacement = '[redacted]';
      }
      prev.atEof = prev.atEof || cur.atEof;
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

function redactPlainSegment(segment: string, variants: string[], isFinalTruncatedSegment: boolean) {
  let out = segment;
  let maskedAtEnd = false;
  const len = out.length;
  out = out.replace(BEARER_RE, (match, offset) => {
    if (isFinalTruncatedSegment && offset + match.length === len) maskedAtEnd = true;
    return 'Bearer [redacted]';
  });
  for (const variant of variants) {
    if (out.includes(variant)) out = out.split(variant).join('[redacted]');
  }
  return { text: out, maskedAtEnd };
}

function canIncompleteEscapeMatchTarget(
  decoded: string,
  incompleteKind: 'none' | 'backslash' | 'unicode',
  hexPrefix: string,
  targets: string[],
  minLength = 0,
) {
  if (incompleteKind === 'none') return false;
  const minCode = incompleteKind === 'unicode' ? parseInt(hexPrefix.padEnd(4, '0'), 16) : 0;
  const maxCode = incompleteKind === 'unicode' ? parseInt(hexPrefix.padEnd(4, 'f'), 16) : 0xffff;
  for (const target of targets) {
    const maxP = Math.min(decoded.length, target.length - 1);
    for (let p = minLength; p <= maxP; p++) {
      if (p > 0 && !decoded.endsWith(target.slice(0, p))) continue;
      const nextCode = target.charCodeAt(p);
      if (nextCode >= minCode && nextCode <= maxCode) return true;
    }
  }
  return false;
}

function canLoneHighSurrogateMatchTarget(decoded: string, targets: string[]) {
  if (!decoded) return false;
  const lastCode = decoded.charCodeAt(decoded.length - 1);
  if (lastCode < 0xd800 || lastCode > 0xdbff) return false;
  for (const target of targets) {
    const maxP = Math.min(decoded.length, target.length - 1);
    for (let p = 1; p <= maxP; p++) {
      if (target.charCodeAt(p - 1) === lastCode && decoded.endsWith(target.slice(0, p))) {
        return true;
      }
    }
  }
  return false;
}

function hasTrailingPrefix(text: string, targets: string[], minLength = 4) {
  for (const target of targets) {
    const maxPrefix = Math.min(target.length - 1, text.length);
    for (let len = maxPrefix; len >= minLength; len--) {
      if (text.endsWith(target.slice(0, len))) return true;
    }
  }
  return false;
}

function redactSide(rawBytes, truncated, key, overflowBytes = null, interrupted = false) {
  const safeBytes = trimUtf8Tail(rawBytes, truncated);
  const rawText = safeBytes.toString('utf8');
  const variants = keyVariants(key);
  const targets = decodedTargets(key);
  const maxKeep = targets.length ? Math.max(...targets.map(t => t.length)) + 2 : 0;

  const segments: Array<{ text: string; redacted: boolean }> = [];
  const pushPlain = (text: string) => {
    if (!text) return;
    const last = segments[segments.length - 1];
    if (last && !last.redacted) last.text += text;
    else segments.push({ text, redacted: false });
  };
  const pushRedacted = (text: string) => {
    segments.push({ text, redacted: true });
  };

  let cursor = 0;
  let pos = 0;
  let maskedAtEnd = false;
  let trailingString: {
    decodedTail: string;
    incompleteKind: 'none' | 'backslash' | 'unicode';
    incompleteEscapeStart: number;
    incompleteHexPrefix: string;
    loneHighSurrogateAtEnd: boolean;
  } | null = null;

  while (pos < rawText.length) {
    const q = rawText.indexOf('"', pos);
    if (q === -1) {
      pushPlain(rawText.slice(cursor));
      cursor = rawText.length;
      break;
    }
    const bounds = scanStringContent(rawText, q + 1);
    const decInfo = bounds.hasBackslash
      ? decodeJsonStringContent(rawText, bounds.contentStart, bounds.contentEnd, bounds.stoppedAtEof)
      : {
          decoded: rawText.slice(bounds.contentStart, bounds.contentEnd),
          spanStarts: null as number[] | null,
          spanEnds: null as number[] | null,
          incompleteKind: 'none' as const,
          incompleteEscapeStart: -1,
          incompleteHexPrefix: '',
          loneHighSurrogateAtEnd: false,
        };

    const hits = collectDecodedRedactions(
      decInfo.decoded,
      decInfo.spanStarts,
      decInfo.spanEnds,
      bounds.contentStart,
      targets,
      bounds.stoppedAtEof,
    );
    for (const hit of hits) {
      if (hit.start > cursor) pushPlain(rawText.slice(cursor, hit.start));
      pushRedacted(hit.replacement);
      if (hit.atEof) maskedAtEnd = true;
      cursor = hit.end;
    }

    if (bounds.closed && SENSITIVE_FIELD_NAME_RE.test(decInfo.decoded)) {
      const valQuote = findSensitiveValueQuote(rawText, bounds.nextPos);
      if (valQuote !== -1) {
        const valBounds = scanStringContent(rawText, valQuote + 1);
        if (valBounds.contentStart > cursor) pushPlain(rawText.slice(cursor, valBounds.contentStart));
        pushRedacted('[redacted]');
        if (valBounds.stoppedAtEof) maskedAtEnd = true;
        cursor = valBounds.contentEnd;
        pos = valBounds.nextPos;
        continue;
      }
    }

    if (bounds.stoppedAtEof && !maskedAtEnd) {
      trailingString = {
        decodedTail: maxKeep > 0 ? decInfo.decoded.slice(-maxKeep) : '',
        incompleteKind: decInfo.incompleteKind,
        incompleteEscapeStart: decInfo.incompleteEscapeStart,
        incompleteHexPrefix: decInfo.incompleteHexPrefix,
        loneHighSurrogateAtEnd: decInfo.loneHighSurrogateAtEnd,
      };
    }
    pos = bounds.nextPos;
  }
  if (cursor < rawText.length) pushPlain(rawText.slice(cursor));

  let value = '';
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.redacted) {
      value += seg.text;
      continue;
    }
    const plain = redactPlainSegment(seg.text, variants, truncated && i === segments.length - 1);
    if (plain.maskedAtEnd) maskedAtEnd = true;
    value += plain.text;
  }

  if (truncated && !maskedAtEnd && variants.length) {
    const variantBuffers = variants.map(v => Buffer.from(v, 'utf8'));
    if (hasStraddlingVariant(rawBytes, overflowBytes, variantBuffers, interrupted)) {
      return { text: '', unsafe: true };
    }
    if (trailingString) {
      if (overflowBytes && overflowBytes.length > 0) {
        const incompleteCharStart =
          trailingString.incompleteEscapeStart !== -1 ? trailingString.incompleteEscapeStart : rawText.length;
        const incompleteByteStart = safeBytes.length - (rawText.length - incompleteCharStart);
        const straddleBytes = Buffer.concat([rawBytes.subarray(incompleteByteStart), overflowBytes]);
        const straddleText = trimUtf8Tail(straddleBytes, true).toString('utf8');
        const contBounds = scanStringContent(straddleText, 0);
        const contDec = decodeJsonStringContent(straddleText, 0, contBounds.contentEnd, contBounds.stoppedAtEof);
        const fullTail = trailingString.decodedTail + contDec.decoded;
        const rawBoundaryPrefix = incompleteByteStart < rawBytes.length;
        // A character completed in overflow may have started in the retained escape.
        const minOverlap = interrupted ? contDec.decoded.length + (rawBoundaryPrefix ? 0 : 1) : 0;
        if (
          interrupted && contBounds.stoppedAtEof && contDec.incompleteKind === 'none' &&
          hasTrailingPrefix(fullTail, targets, Math.max(1, minOverlap))
        ) {
          return { text: '', unsafe: true };
        }
        for (const target of targets) {
          const matchIdx = fullTail.indexOf(target);
          if (
            matchIdx !== -1 &&
            (matchIdx < trailingString.decodedTail.length ||
              (rawBoundaryPrefix && matchIdx === trailingString.decodedTail.length))
          ) {
            return { text: '', unsafe: true };
          }
        }
        if (canIncompleteEscapeMatchTarget(fullTail, contDec.incompleteKind, contDec.incompleteHexPrefix, targets, minOverlap)) {
          return { text: '', unsafe: true };
        }
        if (!interrupted && contDec.loneHighSurrogateAtEnd && canLoneHighSurrogateMatchTarget(fullTail, targets)) {
          return { text: '', unsafe: true };
        }
      } else {
        if (
          canIncompleteEscapeMatchTarget(
            trailingString.decodedTail,
            trailingString.incompleteKind,
            trailingString.incompleteHexPrefix,
            targets,
          )
        ) {
          return { text: '', unsafe: true };
        }
        if (trailingString.loneHighSurrogateAtEnd && canLoneHighSurrogateMatchTarget(trailingString.decodedTail, targets)) {
          return { text: '', unsafe: true };
        }
        if (hasTrailingPrefix(trailingString.decodedTail, targets)) {
          return { text: '', unsafe: true };
        }
      }
    }
    if ((!overflowBytes || overflowBytes.length === 0) && hasTrailingPrefix(value, variants)) {
      return { text: '', unsafe: true };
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
    const maxOverflow = maxOverflowForKey(key);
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
            const redaction = redactSide(rawBytes, entry.record.responseTruncated, key, overflow, !complete);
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
