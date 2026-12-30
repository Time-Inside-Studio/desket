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
