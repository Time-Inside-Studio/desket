const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const { listenLoopback } = require('../tools/loopback-port.cts');
const { createSystemLogger } = require('../dist/runtime/platform/system-logger.cjs');
const { prepareExport } = require('../dist/runtime/platform/diagnostic-export.cjs');
const { createModelCapture } = require('../dist/runtime/model-http.cjs');
const Log = require('../dist/runtime/model-log.cjs');
const Probe = require('../dist/runtime/ai-diagnostics.cjs');
const { streamChatRequest, chatRequest } = require('../dist/runtime/model-transport.cjs');

async function fixture(t, reply) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desket-inspector-'));
  const diagnostics = createSystemLogger({ root });
  const logger = Log.createLogger({ store: null, diagnostics });
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push({ raw, headers: req.headers, path: req.url });
    reply(calls.length, res);
  });
  await listenLoopback(server);
  t.after(async () => {
    await diagnostics.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1beta';
  const options = { baseUrl, provider: 'interactions', model: 'fixture', key: 'fixture-secret', logger };
  const finished = async () => (await diagnostics.query({ code: 'model.request.finished' })).events;
  return { options, calls, diagnostics, finished, root };
}

test('settings probes expose actual JSON and rejected bodies only in an opted-in session', async t => {
  const upstream = '{ "status":"completed", "steps":[{"type":"model_output","content":[{"type":"text","text":"private-output"}]}] }';
  const { options, calls, diagnostics, finished, root } = await fixture(t, (n, res) => {
    res.writeHead(n === 3 ? 400 : 200, { 'Content-Type': 'application/json', 'Set-Cookie': 'not-for-display' });
    res.end(n === 1 ? '{"models":[{"name":"models/fixture"}]}' : n === 3 ? '{"error":{"message":"private-error fixture-secret","apiKey":"another-secret"}}' : upstream);
  });
  assert.deepEqual((await Probe.listModels(options)).models, ['fixture']);
  assert.equal(calls[0].headers['api-revision'], undefined);
  assert.equal(calls[0].headers['x-goog-api-key'], options.key);
  assert.equal(diagnostics.readCapture((await finished())[0].details.requestId).attempts.length, 0);
  diagnostics.setCapture(true);
  await Probe.testConnection(options);
  const success = (await finished())[0];
  assert.equal(success.details.httpStatus, 200);
  const [body] = diagnostics.readCapture(success.details.requestId).attempts;
  assert.equal(body.request, calls[1].raw);
  assert.equal(body.route, calls[1].path);
  assert.equal(JSON.parse(body.request).stream, false);
  assert.equal(JSON.parse(body.request).input[0].type, 'user_input');
  assert.equal(body.response, upstream);
  assert.equal(body.responseTruncated, false);
  await assert.rejects(Probe.listModels(options), /400/);
  const failed = (await finished())[0];
  const error = diagnostics.readCapture(failed.details.requestId);
  assert.equal(error.attempts[0].status, 400);
  assert.match(error.attempts[0].response, /private-error/);
  assert.doesNotMatch(JSON.stringify([body, error]), /fixture-secret|another-secret|not-for-display/);
  assert.doesNotMatch(JSON.stringify(await prepareExport(diagnostics)), /private-output|private-error|fixture-secret|Reply with OK/);
  for (const file of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (file.isFile()) assert.doesNotMatch(fs.readFileSync(path.join(file.parentPath, file.name), 'utf8'), /private-output|private-error|fixture-secret|Reply with OK/);
  }
  diagnostics.setCapture(false);
  assert.deepEqual(diagnostics.readCapture(failed.details.requestId).attempts, []);
});

test('dialogue retains original SSE for initial-only Gemini output, error events and incomplete streams', async t => {
  const start = 'event: step.start\r\ndata: {"event_type":"step.start","index":0,"step":{"type":"model_output","content":[{"type":"text","text":"你好"}]}}\r\n\r\n';
  const done = 'data: {"event_type":"interaction.completed","interaction":{"status":"completed"}}\n\n';
  const error = 'data: {"event_type":"error","error":{"message":"private-rejection"}}\n\n';
  const { options, calls, diagnostics, finished, root } = await fixture(t, (n, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const data = Buffer.from(n === 1 ? start + done : n === 2 ? error : start);
    const cut = Math.max(1, data.indexOf('你') + 1);
    res.write(data.subarray(0, cut));
    res.end(data.subarray(cut));
  });
  const store = new Log.Store(path.join(root, 'model-logs.json'), { diagnostics: diagnostics.child({}) });
  t.after(() => store.dispose());
  diagnostics.setCapture(true);
  const logger = Log.createLogger({ store });
  const body = { model: 'fixture', messages: [{ role: 'user', content: 'private-input' }] };
  const send = () => logger.track('dialogue', {}, [], trace => streamChatRequest(options.baseUrl, { ...options, trace, body }));
  assert.equal((await send()).choices[0].message.content, '你好');
  await assert.rejects(send(), { code: 'stream-error' });
  await assert.rejects(send(), { code: 'stream-error' });
  const events = await finished();
  assert.equal(events.length, 3);
  for (const [index, row] of store.rows.entries()) {
    const event = events.find(event => event.details.requestId === row.id);
    assert.equal(event.details.kind, 'sse');
    const [attempt] = diagnostics.readCapture(row.id).attempts;
    assert.equal(attempt.request, calls[index].raw);
    assert.equal(attempt.response, [start + done, error, start][index]);
  }
  assert.doesNotMatch(JSON.stringify([store.rows, events]), /private-input|private-rejection|你好/);
  store.dispose();
});

test('SDK request capture matches bytes on the wire and preserves attempts', async t => {
  const { diagnostics, options, calls, finished } = await fixture(t, (_, res) => res.end('{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}'));
  diagnostics.setCapture(true);
  const body = { model: 'fixture', messages: [{ role: 'user', content: 'hello' }] };
  await options.logger.track('dialogue', {}, [], async trace => {
    for (let i = 0; i < 2; i++) await chatRequest(options.baseUrl, { body, trace });
  });
  const { attempts } = diagnostics.readCapture((await finished())[0].details.requestId);
  assert.deepEqual(attempts.map(item => item.request), calls.map(call => call.raw));
  assert.deepEqual(attempts.map(item => item.attempt), [1, 2]);
});

test('capture caps and eviction isolate concurrent attempts and discard callbacks after stop', () => {
  const capture = createModelCapture();
  capture.set(true);
  const append = i => capture.start('fixture', i, 'POST', '/messages', 'example', 'fixture-key');
  const old = append(0);
  for (let i = 1; i <= 8; i++) {
    const entry = append(i);
    entry.chunk(Buffer.from('fixture-'));
    entry.chunk(Buffer.from('key' + 'a'.repeat(520 * 1024)));
    entry.finish(200, true);
  }
  old.finish(200, true);
  const { attempts } = capture.read('fixture');
  assert.equal(attempts.length, 8);
  assert.equal(attempts[0].attempt, 1);
  assert.equal(attempts[0].responseTruncated, true);
  assert.doesNotMatch(attempts[0].response, /fixture-key/);
  const late = append(9);
  capture.set(false);
  capture.set(true);
  late.chunk(Buffer.from('late'));
  late.finish(200, true);
  assert.equal(capture.read('fixture').attempts.length, 0);
  capture.clear();
});

test('a 200 with zero output is a failed probe and its original response is inspectable', async t => {
  const raw = '{"status":"completed","steps":[],"usage":{"total_input_tokens":10,"total_output_tokens":0,"total_tokens":15}}';
  const { options, diagnostics, finished } = await fixture(t, (_, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(raw);
  });
  diagnostics.setCapture(true);
  await assert.rejects(Probe.testConnection(options), { code: 'empty' });
  const [event] = await finished();
  assert.equal(event.status, 'failed');
  assert.equal(event.details.httpStatus, 200);
  assert.equal(event.details.stage, 'content');
  assert.equal(event.details.outputChars, 0);
  assert.equal(event.details.outputTokens, 0);
  assert.equal(event.error.code, 'empty');
  assert.equal(diagnostics.readCapture(event.details.requestId).attempts[0].response, raw);
  await diagnostics.close();
  assert.equal(diagnostics.readCapture(event.details.requestId).attempts.length, 0);
});

test('Google incomplete terminal event exposes the spent thinking budget and masks continuation tokens', async t => {
  const response = 'event: interaction.completed\ndata: {"event_type":"interaction.completed","interaction":{"status":"incomplete","continuation_token":"private-token","usage":{"total_input_tokens":16,"total_output_tokens":0,"total_thought_tokens":8,"total_tokens":24}}}\n\n';
  const { options, diagnostics, finished } = await fixture(t, (_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(response);
  });
  diagnostics.setCapture(true);
  await assert.rejects(Probe.testConnection({...options, maxOutputTokens:8}), { code: 'truncated' });
  const [event] = await finished();
  assert.equal(event.details.finish, 'length');
  assert.equal(event.details.thinkingTokens, 8);
  assert.equal(event.details.outputTokens, 0);
  const [body] = diagnostics.readCapture(event.details.requestId).attempts;
  assert.match(body.response, /incomplete/);
  assert.doesNotMatch(body.response, /private-token/);
});

test('Responses probes handle SSE despite stream false and diagnose a reasoning-only cutoff', async t => {
  const { options, calls, diagnostics, finished } = await fixture(t, (n, res) => {
    const response = n === 1
      ? { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }] }
      : { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [],
          usage: { input_tokens: 10, output_tokens: 4096, output_tokens_details: { reasoning_tokens: 4096 } } };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ type: 'response.' + response.status, response }) + '\n\n');
  });
  const probe = { ...options, provider: 'responses', maxOutputTokens: 4096, reasoningEffort: 'low' };
  diagnostics.setCapture(true);
  await Probe.testConnection(probe);
  const [first] = await finished();
  const [attempt] = diagnostics.readCapture(first.details.requestId).attempts;
  assert.equal(attempt.request, calls[0].raw);
  const body = JSON.parse(attempt.request);
  assert.equal(body.stream, false);
  assert.deepEqual(body.reasoning, { effort: 'low' });
  assert.equal(body.max_output_tokens, 4096);
  assert.equal(first.details.proxy, 'direct');
  assert.equal(first.details.reasoningEffort, 'low');
  assert.equal(first.details.outputBudget, 4096);
  await assert.rejects(Probe.testConnection(probe), { code: 'truncated' });
  const [last] = await finished();
  assert.equal(last.details.finish, 'length');
  assert.equal(last.details.thinkingTokens, 4096);
  assert.equal(last.details.outputChars, 0);
});

test('Gemini list and generation failures report a safe reason without enabling raw capture', async t => {
  const native = require('../dist/runtime/platform/native-dialog-i18n.cjs');
  const cases = [
    [400, { status: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' }, 'gemini-region', /网络出口/],
    [400, { details: [{ reason: 'API_KEY_INVALID' }] }, 'gemini-key', /密钥/],
    [400, { code: 'invalid_request', message: 'Invalid thinking_level' }, 'gemini-thinking', /思考强度/],
    [400, { message: 'Invalid max_output_tokens' }, 'gemini-output-limit', /输出上限/],
    [400, { status: 'INVALID_ARGUMENT' }, 'gemini-argument', /请求参数/],
    [429, { message: 'Rate limit exceeded (limit: 20 requests per day on Free Tier).', code: 'too_many_requests' }, 'gemini-daily-quota', /每日请求/],
    [503, { message: 'Model is currently experiencing high demand.' }, 'gemini-busy', /负载/],
    [400, { code: 'private-code' }, undefined, /400/],
  ] as const;
  const { options, calls, finished, diagnostics } = await fixture(t, (n, res) => {
    const [status, error] = cases[n-1];
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { ...error, message: (error['message'] || '') + ' private-content fixture-secret' } }));
  });
  for (const [index, [status, , reason, hint]] of cases.entries()) {
    await assert.rejects(index < 2 ? Probe.listModels(options) : Probe.testConnection(options), error => {
      assert.equal(error.code, 'http-' + status);
      assert.match(error.message, hint);
      assert.doesNotMatch(error.message, /private-|fixture-secret/);
      if (reason) assert.notEqual(native.translateKnownMessage(error.message, selector => native.text('en', selector)), error.message);
      return true;
    });
    const [event] = await finished();
    assert.equal(event.details.reason, reason);
    assert.ok(event.details.bytes > 0);
    assert.equal(event.details.httpStatus, status);
    assert.equal(event.error.code, 'http-' + status);
    assert.doesNotMatch(JSON.stringify(event), /private-|fixture-secret/);
    assert.deepEqual(diagnostics.readCapture(event.details.requestId).attempts, []);
  }
  assert.equal(calls.length, cases.length);
});

test('CAP-01 capture lifecycle, batchId, clock expiry, eviction, and late callbacks', () => {
  let now = 1_000_000;
  const capture = createModelCapture({ now: () => now });
  assert.deepEqual(capture.status(), {
    active: false, batchId: null, until: 0, capacity: 8, count: 0, inProgressCount: 0, items: [], evicted: [],
  });
  assert.equal(capture.readAttempt({ batchId: 'missing', requestId: 'r1', entryId: 'e1' }).reason, 'inactive');

  const first = capture.set(true);
  assert.equal(first.active, true);
  assert.ok(first.batchId);
  assert.equal(first.until, now + 10 * 60 * 1000);

  const h0 = capture.start('req-0', 1, 'POST', '/v1/messages', '{"hello":"world"}', 'k0', {
    operation: 'dialogue', characterId: 'char.alpha', routeCategory: 'messages',
  });
  assert.ok(h0);

  // Repeated set(true) must not clear, rotate batchId, or extend until
  now += 60_000;
  const repeated = capture.set(true);
  assert.equal(repeated.batchId, first.batchId);
  assert.equal(repeated.until, first.until);
  assert.equal(capture.status().count, 1);
  assert.equal(capture.status().inProgressCount, 1);

  // Fill to capacity + overflow eviction (including in-progress h0) and check evicted cap of 8
  const handles = [h0];
  for (let i = 1; i <= 18; i++) {
    const h = capture.start(`req-${i}`, i % 2 === 0 ? 2 : 1, 'POST', '/v1/chat/completions', `body-${i}`, 'k');
    assert.ok(h);
    if (i < 18) h.finish(200, true);
    handles.push(h);
  }
  const st = capture.status();
  assert.equal(st.count, 8);
  assert.equal(st.inProgressCount, 1);
  assert.equal(st.items[0].requestId, 'req-11');
  assert.equal(st.items[7].requestId, 'req-18');
  assert.equal(st.evicted.length, 8);
  assert.equal(st.evicted[0].requestId, 'req-3');
  assert.equal(st.evicted[7].requestId, 'req-10');

  // Late callbacks on evicted in-progress h0 must be ignored
  h0.chunk(Buffer.from('late-evicted'));
  h0.finish(200, true);
  assert.equal(capture.read('req-0').attempts.length, 0);

  // In-progress item returned without attempt/body; completed returns attempt
  const inProgSummary = st.items[7];
  const inProgRead = capture.readAttempt({ batchId: first.batchId, requestId: 'req-18', entryId: inProgSummary.id });
  assert.equal(inProgRead.found, true);
  assert.equal(inProgRead.item.complete, false);
  assert.equal(inProgRead.attempt, undefined);
  assert.equal('request' in inProgRead.item, false);
  assert.equal('response' in inProgRead.item, false);
  assert.equal('route' in inProgRead.item, false);

  // Batch mismatch & ownership check
  assert.equal(capture.readAttempt({ batchId: 'wrong-batch', requestId: 'req-18', entryId: inProgSummary.id }).reason, 'batch-mismatch');
  assert.equal(capture.readAttempt({ batchId: first.batchId, requestId: 'wrong-req', entryId: inProgSummary.id }).reason, 'not-found');
  assert.equal(capture.readAttempt({ batchId: first.batchId, requestId: 'req-10', entryId: st.evicted[7].id }).reason, 'evicted');

  // Multi-attempt partial eviction: req-17 (att 1) & req-18 -> add req-multi att 1, att 2, evict att 1
  const m1 = capture.start('req-multi', 1, 'POST', '/responses', 'm1', 'k', { routeCategory: 'responses' });
  const m2 = capture.start('req-multi', 2, 'POST', '/responses', 'm2', 'k', { routeCategory: 'responses' });
  m1.finish(500, true);
  m2.finish(200, true);
  const m1Id = capture.status().items.find(x => x.requestId === 'req-multi' && x.attempt === 1).id;
  const m2Id = capture.status().items.find(x => x.requestId === 'req-multi' && x.attempt === 2).id;
  for (let i = 0; i < 7; i++) capture.start(`filler-${i}`, 1, 'GET', '/models', undefined, 'k').finish(200, true);
  assert.equal(capture.readAttempt({ batchId: first.batchId, requestId: 'req-multi', entryId: m1Id }).reason, 'evicted');
  const m2Only = capture.readAttempt({ batchId: first.batchId, requestId: 'req-multi', entryId: m2Id });
  assert.equal(m2Only.found, true);
  assert.equal(m2Only.attempt.attempt, 2);
  assert.equal(m2Only.attempt.request, 'm2');

  // Stop & re-open creates new batchId; late callbacks from previous batch never write back
  const stopped = capture.set(false);
  assert.deepEqual(stopped, { until: 0, batchId: null, active: false });
  const second = capture.set(true);
  assert.notEqual(second.batchId, first.batchId);
  handles[18].chunk(Buffer.from('stale-chunk'));
  handles[18].finish(200, true);
  assert.equal(capture.status().count, 0);

  // Expiry via injected clock
  const expHandle = capture.start('req-exp', 1, 'POST', '/messages', 'x', 'k');
  now = second.until;
  assert.equal(capture.status().active, false);
  assert.equal(capture.readAttempt({ batchId: second.batchId, requestId: 'req-exp', entryId: 'any' }).reason, 'inactive');
  expHandle.chunk(Buffer.from('after-expiry'));
  expHandle.finish(200, true);
  assert.equal(capture.read('req-exp').attempts.length, 0);
});

test('CAP-01 turn-ready, off log level, empty GET/200, connection fail, and overflow+interrupt flags', async t => {
  const { options, diagnostics, root } = await fixture(t, (n, res) => {
    if (n === 1) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(''); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}');
  });
  const store = new Log.Store(path.join(root, 'off-log.json'), {
    diagnostics: diagnostics.child({ characterId: 'role.one' }),
    diagnosticScope: { characterId: 'role.one' },
  });
  t.after(() => store.dispose());
  store.setLevel('off');
  const logger = Log.createLogger({ store });
  diagnostics.setCapture(true);

  // turn-ready does not call http and occupies no slot
  logger.note('turn-ready', { response: { chars: 2, finish: 'stop', shape: 'string' } });
  assert.equal(diagnostics.captureStatus().count, 0);

  // Log level off still captures HTTP when capture is enabled (including empty 200 response)
  await assert.rejects(
    logger.track('dialogue', {}, [], trace => chatRequest(options.baseUrl, { body: { model: 'fixture', messages: [{ role: 'user', content: 'hi' }] }, trace })),
    /有效 JSON/,
  );
  const st1 = diagnostics.captureStatus();
  assert.equal(st1.count, 1);
  assert.equal(st1.items[0].operation, 'dialogue');
  assert.equal(st1.items[0].characterId, 'role.one');
  assert.equal(st1.items[0].routeCategory, 'chat/completions');
  assert.equal(st1.items[0].captureFailed, false);
  const full1 = diagnostics.readCaptureAttempt({ batchId: st1.batchId, requestId: st1.items[0].requestId, entryId: st1.items[0].id });
  assert.equal(full1.found, true);
  assert.equal(full1.attempt.response, '');
  assert.equal(full1.item.responseHasContent, false);
  assert.equal(full1.item.responseTruncated, false);
  assert.equal(full1.item.responseExceeded, false);
  assert.equal(full1.item.responseInterrupted, false);

  await logger.track('dialogue', {}, [], trace => chatRequest(options.baseUrl, { body: { model: 'fixture', messages: [{ role: 'user', content: 'hi-2' }] }, trace }));
  assert.equal(diagnostics.captureStatus().count, 2);

  // GET probe without body is not truncated
  const capture = createModelCapture();
  capture.set(true);
  const getH = capture.start('get-req', 1, 'GET', '/v1/models', undefined, 'k', { routeCategory: 'models' });
  getH.finish(200, true);
  const getItem = capture.status().items[0];
  assert.equal(getItem.requestHasContent, false);
  assert.equal(getItem.requestTruncated, false);
  assert.equal(getItem.requestAvailable, false);
  assert.equal(getItem.captureFailed, false);

  // Connection failure keeps request readable, status undefined, responseInterrupted true, captureFailed false
  const connH = capture.start('conn-req', 1, 'POST', '/v1/messages', '{"msg":"keep-me"}', 'secret-key');
  connH.finish(undefined, false);
  const connRec = capture.read('conn-req').attempts[0];
  assert.equal(connRec.status, undefined);
  assert.equal(connRec.requestAvailable, true);
  assert.equal(connRec.request, '{"msg":"keep-me"}');
  assert.equal(connRec.responseHasContent, false);
  assert.equal(connRec.responseInterrupted, true);
  assert.equal(connRec.responseTruncated, true);
  assert.equal(connRec.responseExceeded, false);
  assert.equal(connRec.captureFailed, false);

  // Chunk overflow + finish(200, false) sets both responseExceeded and responseInterrupted
  const ovH = capture.start('ov-req', 1, 'POST', '/v1/messages', 'req', 'k');
  ovH.chunk(Buffer.alloc(513 * 1024, 'a'));
  ovH.finish(200, false);
  const ovRec = capture.read('ov-req').attempts[0];
  assert.equal(ovRec.responseExceeded, true);
  assert.equal(ovRec.responseInterrupted, true);
  assert.equal(ovRec.responseTruncated, true);
  assert.equal(ovRec.captureFailed, false);
  capture.clear();
});

test('CAP-01 redaction: escaped/URI keys, 512 KiB boundaries, UTF-8 cut, unsafe isolation, and verbatim normal text', () => {
  const capture = createModelCapture();
  capture.set(true);
  const specialKey = 'sk-"q"\\s/a+b=1';
  const jsonEscaped = JSON.stringify(specialKey).slice(1, -1);
  const uriEncoded = encodeURIComponent(specialKey);

  // Literal, JSON-escaped, URI-encoded variants + verbatim non-secret text
  const normalSample = '{"choices":[{"message":{"content":"你好，world! \\"quoted\\" /path?a=1&b=2"}}]}';
  const hNormal = capture.start('norm', 1, 'POST', '/messages', normalSample, specialKey);
  hNormal.chunk(Buffer.from(normalSample));
  hNormal.finish(200, true);
  const recNormal = capture.read('norm').attempts[0];
  assert.equal(recNormal.request, normalSample);
  assert.equal(recNormal.response, normalSample);
  assert.equal(recNormal.requestUnsafe, false);
  assert.equal(recNormal.responseUnsafe, false);

  const hVariants = capture.start('var', 1, 'POST', '/messages', `{"k":"${jsonEscaped}","u":"${uriEncoded}","raw":"${specialKey}"}`, specialKey);
  hVariants.chunk(Buffer.from(`url=https://x.test?k=${uriEncoded}&j=${jsonEscaped}`));
  hVariants.finish(200, true);
  const recVar = capture.read('var').attempts[0];
  for (const s of [specialKey, jsonEscaped, uriEncoded]) {
    assert.equal(recVar.request.includes(s), false);
    assert.equal(recVar.response.includes(s), false);
  }

  // Key straddling 512 KiB cut on response side: unsafe response does not affect request side
  const MAX = 512 * 1024;
  const key2 = 'fixture-boundary-secret-999';
  const padKeyCut = 'x'.repeat(MAX - 8);
  const hKeyCut = capture.start('key-cut', 1, 'POST', '/messages', '{"ok":"safe-request"}', key2);
  hKeyCut.chunk(Buffer.from(padKeyCut + key2 + 'tail'));
  hKeyCut.finish(200, true);
  const recKeyCut = capture.read('key-cut').attempts[0];
  assert.equal(recKeyCut.requestUnsafe, false);
  assert.equal(recKeyCut.requestAvailable, true);
  assert.equal(recKeyCut.request, '{"ok":"safe-request"}');
  assert.equal(recKeyCut.responseUnsafe, true);
  assert.equal(recKeyCut.responseAvailable, false);
  assert.equal(recKeyCut.response, '');
  assert.equal(recKeyCut.response.includes('fixture-'), false);

  // Key straddling 512 KiB cut on request side: unsafe request does not affect response side
  const hReqCut = capture.start('req-key-cut', 1, 'POST', '/messages', padKeyCut + key2 + 'tail', key2);
  hReqCut.chunk(Buffer.from('{"ok":"safe-response"}'));
  hReqCut.finish(200, true);
  const recReqCut = capture.read('req-key-cut').attempts[0];
  assert.equal(recReqCut.requestUnsafe, true);
  assert.equal(recReqCut.requestAvailable, false);
  assert.equal(recReqCut.request, '');
  assert.equal(recReqCut.responseUnsafe, false);
  assert.equal(recReqCut.responseAvailable, true);
  assert.equal(recReqCut.response, '{"ok":"safe-response"}');

  // Escaped & URI-encoded key straddling 512 KiB cut leak zero prefix
  const hEscCut = capture.start('esc-key-cut', 1, 'POST', '/messages', 'x'.repeat(MAX - 5) + jsonEscaped, specialKey);
  hEscCut.finish(200, true);
  const recEscCut = capture.read('esc-key-cut').attempts[0];
  assert.equal(recEscCut.requestUnsafe, true);
  assert.equal(recEscCut.request, '');

  // Internal capture error during chunk sets captureFailed=true without throwing
  const hErr = capture.start('cap-err', 1, 'POST', '/messages', 'ok', 'k');
  hErr.chunk(null);
  hErr.finish(200, true);
  const recErr = capture.read('cap-err').attempts[0];
  assert.equal(recErr.captureFailed, true);
  assert.equal(recErr.responseUnsafe, true);
  assert.equal(recErr.responseAvailable, false);
  assert.equal(recErr.response, '');

  // Sensitive JSON field value cut mid-value at 512 KiB boundary masks cleanly
  const fieldPrefix = '{"a":"' + 'b'.repeat(MAX - 24) + '","apiKey":"super-';
  const hFieldCut = capture.start('field-cut', 1, 'POST', '/messages', fieldPrefix + 'secret-value-cut', 'unrelated');
  hFieldCut.chunk(Buffer.from('ok'));
  hFieldCut.finish(200, true);
  const recFieldCut = capture.read('field-cut').attempts[0];
  assert.equal(recFieldCut.requestTruncated, true);
  assert.equal(recFieldCut.request.includes('super-'), false);
  assert.equal(recFieldCut.request.includes('secret-value'), false);
  assert.ok(recFieldCut.request.endsWith('"apiKey":"[redacted]'));

  // Bearer token cut at 512 KiB boundary masks cleanly
  const bearerPrefix = 'y'.repeat(MAX - 12) + 'Bearer tok12';
  const hBearerCut = capture.start('bearer-cut', 1, 'POST', '/messages', 'req', 'unrelated');
  hBearerCut.chunk(Buffer.from(bearerPrefix + '3456789'));
  hBearerCut.finish(200, true);
  const recBearerCut = capture.read('bearer-cut').attempts[0];
  assert.equal(recBearerCut.responseExceeded, true);
  assert.equal(recBearerCut.response.includes('tok12'), false);
  assert.ok(recBearerCut.response.endsWith('Bearer [redacted]'));

  // Multi-byte UTF-8 boundary cut at 512 KiB produces no U+FFFD
  const utf8Body = Buffer.concat([Buffer.alloc(MAX - 2, 0x61), Buffer.from('你好世界', 'utf8')]);
  const hUtf8 = capture.start('utf8-cut', 1, 'POST', '/messages', utf8Body, 'unrelated');
  hUtf8.chunk(utf8Body);
  hUtf8.finish(200, true);
  const recUtf8 = capture.read('utf8-cut').attempts[0];
  assert.equal(recUtf8.request.includes('\uFFFD'), false);
  assert.equal(recUtf8.response.includes('\uFFFD'), false);
  assert.equal(recUtf8.request.length, MAX - 2);
  assert.equal(recUtf8.response.length, MAX - 2);

  // Meta sanitization & no body/key/route in status()
  const hMeta = capture.start('meta-check', 1, 'POST', '/v1/secret?mode=demo', 'secret-req', 'fixture-meta-key', {
    operation: 'bad op/with spaces', characterId: 'valid.char_1', routeCategory: 'https://evil.test/v1',
  });
  hMeta.finish(200, true);
  const metaItem = capture.status().items.find(x => x.requestId === 'meta-check');
  assert.equal(metaItem.operation, undefined);
  assert.equal(metaItem.characterId, 'valid.char_1');
  assert.equal(metaItem.routeCategory, 'other');
  assert.equal(JSON.stringify(metaItem).includes('secret-req'), false);
  capture.clear();
});

test('CAP-R01 redacts semantically equivalent JSON escapes on both request and response without altering normal escapes', () => {
  const capture = createModelCapture();
  const { batchId } = capture.set(true);
  const key = 'demo/fixture-value';

  // 1. Literal, \/, \u0064, mixed uppercase/lowercase hex escapes in both request and response
  const reqWire = String.raw`{"message":"lit demo/fixture-value | slash demo\/fixture-value | uni \u0064emo/fixture-value | mix \u0064emo\u002Ffixture\u002dvalue"}`;
  const resWire = String.raw`{"message":"res slash demo\/fixture-value | uni \u0064emo\u002ffixture-value"}`;
  const h1 = capture.start('r01-equiv', 1, 'POST', '/messages', reqWire, key);
  h1.chunk(Buffer.from(resWire));
  h1.finish(200, true);

  const recRead = capture.read('r01-equiv').attempts[0];
  const stItem = capture.status().items.find(x => x.requestId === 'r01-equiv');
  const recAttempt = capture.readAttempt({ batchId, requestId: 'r01-equiv', entryId: stItem.id }).attempt;

  for (const rec of [recRead, recAttempt]) {
    assert.equal(rec.requestAvailable, true);
    assert.equal(rec.requestUnsafe, false);
    assert.equal(rec.responseAvailable, true);
    assert.equal(rec.responseUnsafe, false);
    const parsedReq = JSON.parse(rec.request);
    const parsedRes = JSON.parse(rec.response);
    assert.equal(parsedReq.message.includes(key), false);
    assert.equal(parsedRes.message.includes(key), false);
    assert.match(parsedReq.message, /\[redacted\]/);
    assert.match(parsedRes.message, /\[redacted\]/);
  }

  // 2. Uppercase letter escape (\u0044) & surrogate pair secret (\uD83D\uDD11 and lowercase \ud83d\udd11)
  const upperKey = 'Demo/Fixture-Value';
  const hUpper = capture.start('r01-upper', 1, 'POST', '/messages', String.raw`{"m":"\u0044emo\u002F\u0046ixture-Value"}`, upperKey);
  hUpper.chunk(Buffer.from(String.raw`{"m":"\u0044emo\/Fixture-Value"}`));
  hUpper.finish(200, true);
  const recUpper = capture.read('r01-upper').attempts[0];
  assert.equal(JSON.parse(recUpper.request).m.includes(upperKey), false);
  assert.equal(JSON.parse(recUpper.response).m.includes(upperKey), false);

  const emojiKey = 'demo/🔑-val';
  const hEmoji = capture.start('r01-emoji', 1, 'POST', '/messages', String.raw`{"m":"prefix demo\/\uD83D\uDD11-val suffix"}`, emojiKey);
  hEmoji.chunk(Buffer.from(String.raw`{"m":"\u0064emo\/\ud83d\udd11-val"}`));
  hEmoji.finish(200, true);
  const recEmoji = capture.read('r01-emoji').attempts[0];
  assert.equal(JSON.parse(recEmoji.request).m, 'prefix [redacted] suffix');
  assert.equal(JSON.parse(recEmoji.response).m, '[redacted]');

  // 3. Escaped sensitive field names
  const hField = capture.start('r01-field', 1, 'POST', '/messages', String.raw`{"\u0061pi_key":"hidden-val","auth\u006frization":"Bearer abc"}`, 'unrelated');
  hField.chunk(Buffer.from(String.raw`{"\u0061pi_key":"hidden-res","auth\u006frization":"Bearer xyz"}`));
  hField.finish(200, true);
  const recField = capture.read('r01-field').attempts[0];
  assert.deepEqual(JSON.parse(recField.request), { api_key: '[redacted]', authorization: '[redacted]' });
  assert.deepEqual(JSON.parse(recField.response), { api_key: '[redacted]', authorization: '[redacted]' });

  // 4. Normal non-secret JSON with legitimate escapes stays verbatim identical
  const normalEscapes = String.raw`{"path":"a\/b\nc\"d\\e","note":"ok"}`;
  const hNormal = capture.start('r01-normal', 1, 'POST', '/messages', normalEscapes, key);
  hNormal.chunk(Buffer.from(normalEscapes));
  hNormal.finish(200, true);
  const recNormal = capture.read('r01-normal').attempts[0];
  assert.equal(recNormal.requestAvailable, true);
  assert.equal(recNormal.requestUnsafe, false);
  assert.equal(recNormal.responseAvailable, true);
  assert.equal(recNormal.responseUnsafe, false);
  assert.equal(recNormal.request, normalEscapes);
  assert.equal(recNormal.response, normalEscapes);

  // 5. SSE multi-chunk stream with \r\n boundaries, field order, whitespace, and secret split across chunks
  const sseP1 = 'event: message\r\nid: 1\r\ndata: {"order":"first", "msg": "hi \\u0064em';
  const sseP2 = String.raw`o\/fixture-value", "extra":"a\/b\nc"}` + '\r\n\r\n';
  const sseP3 = 'event: done\r\ndata: [DONE]\r\n\r\n';
  const hSse = capture.start('r01-sse', 1, 'POST', '/messages', '{"ok":true}', key);
  hSse.chunk(Buffer.from(sseP1));
  hSse.chunk(Buffer.from(sseP2));
  hSse.chunk(Buffer.from(sseP3));
  hSse.finish(200, true);
  const recSse = capture.read('r01-sse').attempts[0];
  assert.equal(recSse.responseAvailable, true);
  assert.equal(recSse.responseUnsafe, false);
  const expectedSse = 'event: message\r\nid: 1\r\ndata: {"order":"first", "msg": "hi [redacted]", "extra":"a\\/b\\nc"}\r\n\r\nevent: done\r\ndata: [DONE]\r\n\r\n';
  assert.equal(recSse.response, expectedSse);

  capture.clear();
});

test('CAP-R01 truncation and interruption: mid-escape, mid-key, mid-surrogate-pair isolation vs non-secret escapes', () => {
  const capture = createModelCapture();
  capture.set(true);
  const MAX = 512 * 1024;
  const key = 'demo/fixture-value';
  const emojiKey = 'demo/🔑-val';

  // 1. 512 KiB truncation with escaped key straddling cut (response side only)
  const padStraddle = '{"msg":"' + 'x'.repeat(MAX - 16) + String.raw`\u0064em`;
  const hResStraddle = capture.start('r01-res-straddle', 1, 'POST', '/messages', '{"ok":"req-safe"}', key);
  hResStraddle.chunk(Buffer.from(padStraddle + String.raw`o\/fixture-value"}`));
  hResStraddle.finish(200, true);
  const recResStraddle = capture.read('r01-res-straddle').attempts[0];
  assert.equal(recResStraddle.requestAvailable, true);
  assert.equal(recResStraddle.requestUnsafe, false);
  assert.equal(recResStraddle.request, '{"ok":"req-safe"}');
  assert.equal(recResStraddle.responseUnsafe, true);
  assert.equal(recResStraddle.responseAvailable, false);
  assert.equal(recResStraddle.response, '');

  // 2. 512 KiB truncation cutting mid-escape (\u006 at 512 KiB boundary) on request side only
  const padMidEsc = '{"msg":"' + 'x'.repeat(MAX - 13) + String.raw`\u006`;
  const hReqMidEsc = capture.start('r01-req-midesc', 1, 'POST', '/messages', padMidEsc + String.raw`4emo\/fixture-value"}`, key);
  hReqMidEsc.chunk(Buffer.from('{"ok":"res-safe"}'));
  hReqMidEsc.finish(200, true);
  const recReqMidEsc = capture.read('r01-req-midesc').attempts[0];
  assert.equal(recReqMidEsc.requestUnsafe, true);
  assert.equal(recReqMidEsc.requestAvailable, false);
  assert.equal(recReqMidEsc.request, '');
  assert.equal(recReqMidEsc.responseUnsafe, false);
  assert.equal(recReqMidEsc.responseAvailable, true);
  assert.equal(recReqMidEsc.response, '{"ok":"res-safe"}');

  // 3. Early interruption ending mid-escape (\u006) without overflowBytes
  const hIntMidEsc = capture.start('r01-int-midesc', 1, 'POST', '/messages', '{"ok":"req-safe"}', key);
  hIntMidEsc.chunk(Buffer.from(String.raw`{"msg":"hello \u006`));
  hIntMidEsc.finish(200, false);
  const recIntMidEsc = capture.read('r01-int-midesc').attempts[0];
  assert.equal(recIntMidEsc.requestAvailable, true);
  assert.equal(recIntMidEsc.requestUnsafe, false);
  assert.equal(recIntMidEsc.responseInterrupted, true);
  assert.equal(recIntMidEsc.responseUnsafe, true);
  assert.equal(recIntMidEsc.responseAvailable, false);
  assert.equal(recIntMidEsc.response, '');

  // 4. Mid-surrogate-pair at 512 KiB cut and early interruption
  const padSurr = '{"msg":"' + 'x'.repeat(MAX - 19) + String.raw`demo\/\uD83D`;
  const hSurrCut = capture.start('r01-surr-cut', 1, 'POST', '/messages', '{"ok":"req-safe"}', emojiKey);
  hSurrCut.chunk(Buffer.from(padSurr + String.raw`\uDD11-val"}`));
  hSurrCut.finish(200, true);
  const recSurrCut = capture.read('r01-surr-cut').attempts[0];
  assert.equal(recSurrCut.requestAvailable, true);
  assert.equal(recSurrCut.responseUnsafe, true);
  assert.equal(recSurrCut.responseAvailable, false);
  assert.equal(recSurrCut.response, '');

  const hSurrInt = capture.start('r01-surr-int', 1, 'POST', '/messages', '{"ok":"req-safe"}', '🔑-secret');
  hSurrInt.chunk(Buffer.from(String.raw`{"msg":"cut \uD83D`));
  hSurrInt.finish(200, false);
  const recSurrInt = capture.read('r01-surr-int').attempts[0];
  assert.equal(recSurrInt.requestAvailable, true);
  assert.equal(recSurrInt.responseUnsafe, true);
  assert.equal(recSurrInt.responseAvailable, false);
  assert.equal(recSurrInt.response, '');

  // 5. Non-secret truncated and ordinary backslash text must NOT spuriously mark unsafe
  const safeTruncated = String.raw`{"path":"a\/b\nc\"d\\e","pad":"` + 'z'.repeat(MAX) + '"}';
  const hSafeTrunc = capture.start('r01-safe-trunc', 1, 'POST', '/messages', safeTruncated, key);
  hSafeTrunc.chunk(Buffer.from(String.raw`{"msg":"ordinary \\ text \u4e2`));
  hSafeTrunc.finish(200, false);
  const recSafeTrunc = capture.read('r01-safe-trunc').attempts[0];
  assert.equal(recSafeTrunc.requestTruncated, true);
  assert.equal(recSafeTrunc.requestUnsafe, false);
  assert.equal(recSafeTrunc.requestAvailable, true);
  assert.equal(recSafeTrunc.responseInterrupted, true);
  assert.equal(recSafeTrunc.responseUnsafe, false);
  assert.equal(recSafeTrunc.responseAvailable, true);

  capture.clear();
});

for (const [name, head, tail, extra, unsafe] of [
  ['json', '{"message":"', 'demo/fixture-va', 'l', true],
  ['plain', '', 'demo/fixture-va', 'l', true],
  ['uri', '', 'demo%2Ffixture-', 'va', true],
  ['escaped', '{"message":"', String.raw`\u0064emo\/fixture-v`, 'al', true],
  ['split escape', '{"message":"', String.raw`demo\u00`, '2Ffi', true],
  ['mismatch', '{"message":"', 'demo/fixture-va', 'z', false],
  ['overflow only', '{"message":"', 'ordinary', 'demo/fi', false],
  ['unfinished escape in overflow only', '{"message":"', 'ordinary', String.raw`demo\u002`, false],
  ['escaped mismatch', '{"message":"', String.raw`demo\/fi`, String.raw`\u004`, false],
  ['escaped partial', '{"message":"', String.raw`demo\/fi`, String.raw`\u007`, true],
  ['closed string', '{"message":"', String.raw`demo\/fix`, '"}', false],
] as const) {
  test('interrupted response beyond capture limit: ' + name, () => {
    const capture = createModelCapture();
    const { batchId } = capture.set(true);
    const requestId = 'overflow';
    const h = capture.start(requestId, 1, 'POST', '/messages', 'public request', 'demo/fixture-value');
    const retained = head + 'x'.repeat(512 * 1024 - Buffer.byteLength(head + tail)) + tail;
    h.chunk(Buffer.from(retained));
    for (const byte of Buffer.from(extra)) h.chunk(Buffer.from([byte]));
    h.finish(200, false);

    const item = capture.status().items[0];
    const single = capture.readAttempt({ batchId, requestId, entryId: item.id }).attempt;
    const legacy = capture.read(requestId).attempts[0];
    for (const row of [item, single, legacy]) {
      assert.equal(row.responseExceeded, true);
      assert.equal(row.responseInterrupted, true);
      assert.equal(row.responseUnsafe, unsafe);
      assert.equal(row.responseAvailable, !unsafe);
      assert.equal(row.requestAvailable, true);
    }
    for (const row of [single, legacy]) {
      assert.equal(row.response, unsafe ? '' : retained);
      assert.equal(row.request, 'public request');
    }
    capture.clear();
  });
}
