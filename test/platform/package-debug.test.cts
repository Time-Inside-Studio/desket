const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { PackageDebugSession } = require('../../dist/runtime/platform/package-debug.cjs');
const { startBridge, bridgeClient } = require('../../dist/runtime/platform/package-debug-mcp.cjs');

test('development session reloads validated author resources and retains the last valid revision', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-debug-test-'));
  const example = path.resolve('docs/package-examples/character');
  fs.cpSync(path.join(example, 'payload'), path.join(root, 'payload'), { recursive: true });
  const character = path.join(root, 'project.json');
  fs.writeFileSync(character, JSON.stringify({ format: 'pet-package-manager-project', version: 1, source: 'payload', manifest: JSON.parse(fs.readFileSync(path.join(example, 'manifest.json'), 'utf8')) }));
  const server = http.createServer(async (request, response) => {
    for await (const _chunk of request) { /* drain the request */ }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content: '测试问候。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 4 } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const session = new PackageDebugSession({ baseUrl: 'http://127.0.0.1:' + server.address().port, model: 'fixture-model', key: '', provider: 'chat' });
  let bridge;
  try {
    const initial = await session.call('open_project', { character });
    assert.equal(initial.opened, true);
    const context = await session.call('inspect_context', { text: '你好' });
    assert.equal(context.revision, initial.revision);
    assert.ok(context.prompt.messages.some(row => row.role === 'user' && row.content === '你好'));
    const actual = await session.call('send_message', { text: '你好' });
    assert.match(actual.reply.text, /测试问候/);
    assert.equal((await session.call('get_status')).history.length, 2);
    assert.ok((await session.call('trigger_interaction', { action: 'hello' })).reply.text);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'payload/character-pack.json'), 'utf8'));
    const personaPath = path.join(root, 'payload', manifest.entrypoints.persona);
    const persona = JSON.parse(fs.readFileSync(personaPath, 'utf8'));
    persona.roleInstruction += '\nFixture revised persona.';
    fs.writeFileSync(personaPath, JSON.stringify(persona));
    const next = await session.call('reload_project');
    assert.notEqual(next.revision, initial.revision);
    const revised = await session.call('inspect_context', { text: '你好' });
    assert.match(JSON.stringify(revised.prompt), /Fixture revised persona/);
    fs.writeFileSync(personaPath, '{');
    await assert.rejects(session.call('reload_project'));
    assert.equal((await session.call('get_status')).revision, next.revision);
    const preview = await session.call('get_preview');
    assert.ok(preview.layers.length > 0);
    bridge = await startBridge(session.call.bind(session));
    const call = bridgeClient(bridge.endpoint, bridge.token);
    assert.equal((await call('get_status', {})).revision, next.revision);
    await assert.rejects(call('open_project', { character }));
    const unauthorized = await fetch(bridge.endpoint, { method: 'POST', body: '{}' });
    assert.equal(unauthorized.status, 403);
  } finally {
    bridge?.close(); await session.close(); server.close(); server.closeAllConnections(); fs.rmSync(root, { recursive: true, force: true });
  }
});
