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
  const hMeta = capture.start('meta-check', 1, 'POST', '/v1/secret?api_key=k', 'secret-req', 'k', {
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
