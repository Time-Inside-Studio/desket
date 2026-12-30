const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Companion } = require('./fixtures/companion.cts');
const { BotRuntime } = require('../dist/runtime/bot-runtime.cjs');
const { QQPairing } = require('../dist/runtime/qq-pairing.cjs');
const { OneBotV11Adapter } = require('../dist/runtime/onebot-v11-adapter.cjs');
const { WebSocketServer } = require('ws');
const http = require('node:http');
const { listenLoopback } = require('../tools/loopback-port.cts');

async function until(check) {
  for (let i = 0; i < 250; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('gateway did not settle');
}
async function fixture(t, official) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-gateway-'));
  const received = [],
    sent = [],
    identifies = [],
    auth = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    res.setHeader('Connection', 'close');
    const reply = (data) => res.end(JSON.stringify(data));
    if (req.url === '/app/getAppAccessToken' && body.appId === '123' && body.clientSecret === 'fixture')
      return reply({ access_token: 'fake', expires_in: 7200 });
    if (official && req.headers.authorization !== 'QQBot fake') return res.writeHead(401).end('{}');
    if (req.url === '/gateway') return reply({ url: wsUrl });
    sent.push({ path: req.url, body });
    reply(official ? { id: 'out-' + sent.length } : { status: 'ok', retcode: 0, data: { message_id: 123 } });
  });
  await listenLoopback(server);
  const base = 'http://127.0.0.1:' + server.address().port,
    wsUrl = base.replace('http', 'ws') + '/';
  const ws = new WebSocketServer({ server });
  let peer;
  const send = (data) => peer.send(JSON.stringify(data));
  ws.on('connection', (socket, request) => {
    peer = socket;
    auth.push(request.headers.authorization);
    if (official) send({ op: 10, d: { heartbeat_interval: 30000 } });
    socket.on('message', (raw) => {
      const frame = JSON.parse(raw.toString());
      if (!official) {
        if (frame.action !== 'get_login_info') sent.push({ path: frame.action, body: frame.params });
        const data =
          frame.action === 'get_login_info' ? { user_id: 654321, nickname: 'test' } : { message_id: sent.length };
        socket.send(JSON.stringify({ echo: frame.echo, status: 'ok', retcode: 0, data }));
      } else if (frame.op === 1) send({ op: 11 });
      else if (frame.op === 2) {
        identifies.push(frame.d);
        send({ op: 0, t: 'READY', s: 1, d: { session_id: 'fixture', user: { id: '123', bot: true }, shard: [0, 1] } });
      }
    });
  });
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s).reverse(),
    decryptString: (b) => Buffer.from(b).reverse().toString(),
  };
  const c = new Companion({ root, safe });
  const q = (c.qq = new BotRuntime(c, {
    chat: async (text) => {
      received.push(text);
      return { ok: true, text: 'reply', id: 'reply-' + received.length };
    },
  }));
  const original = globalThis.fetch;
  if (official)
    globalThis.fetch = Object.assign((url, init) => {
      const u = new URL(String(url));
      assert.ok(['https://api.sgroup.qq.com', 'https://bots.qq.com'].includes(u.origin));
      return original(new URL(u.pathname, base), init);
    }, original);
  t.after(async () => {
    await q.stop();
    await q.drain();
    globalThis.fetch = original;
    for (const socket of ws.clients) socket.terminate();
    ws.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    q,
    c,
    received,
    sent,
    send,
    base,
    wsUrl,
    identifies,
    auth,
    clients: ws.clients,
    disconnect: () => peer.terminate(),
  };
}
async function bind(q) {
  const { self } = await q.command('qq:test');
  await q.command('qq:bind', { confirmed: true, self });
  await until(() => q.connected);
}
for (const group of [false, true]) {
  const kind = group ? 'group' : 'private';
  test('real Tencent SDK discovers, binds, replies and initiates ' + kind, async (t) => {
    const { q, c, send, sent, received, identifies } = await fixture(t, true);
    const config = { adapter: 'qq-official', appId: '123', appSecret: 'fixture', targetKind: kind, targetId: '' };
    await q.command('qq:save', config);
    assert.equal(q.workingState(true), 'unbound');
    const session = await q.command('qq:discover');
    assert.equal(q.workingState(true), 'identifying');
    let code;
    await until(async () => (code = (await q.command('qq:discover-status', session)).code));
    const emit = (s, content) =>
      send({
        op: 0,
        t: group ? 'GROUP_AT_MESSAGE_CREATE' : 'C2C_MESSAGE_CREATE',
        s,
        d: {
          id: 'in',
          content,
          timestamp: new Date().toISOString(),
          ...(group
            ? { author: { member_openid: 'member' }, group_openid: 'target' }
            : { author: { user_openid: 'target' } }),
        },
      });
    emit(2, 'ignored');
    emit(3, code);
    let targetId;
    await until(async () => (targetId = (await q.command('qq:discover-status', session)).targetId));
    assert.equal(targetId, 'target');
    assert.equal(c.store.data.qqInbox.length, 0);
    assert.equal(q.bound(), false);
    await q.command('qq:save', { ...config, targetId });
    await bind(q);
    assert.equal(q.workingState(true), 'online');
    q.paused = true;
    assert.equal(q.workingState(true), 'paused');
    q.paused = false;
    assert.equal(identifies.length, 2);
    assert.ok(identifies.every((d) => d.intents === 1 << 25 && d.token === 'QQBot fake'));
    emit(2, 'hello');
    emit(3, 'hello');
    await until(() => c.store.data.outbox[0]?.status === 'sent');
    assert.deepEqual(received, ['hello']);
    assert.deepEqual(sent[0].body, { content: 'reply', msg_type: 0, msg_id: 'in', msg_seq: 1 });
    q.enqueue({ kind: 'event', text: 'reminder' });
    await until(() => c.store.data.outbox[1]?.status === 'sent');
    assert.deepEqual(sent[1].body, { content: 'reminder', msg_type: 0 });
    assert.ok(sent.every((row) => row.path === (group ? '/v2/groups/target/messages' : '/v2/users/target/messages')));
  });
  test('OneBot forward WebSocket routes only bound ' + kind + ' and reconnects', async (t) => {
    const { q, c, send, sent, received, wsUrl, auth, disconnect } = await fixture(t, false);
    await q.command('qq:save', {
      adapter: 'onebot-v11',
      baseUrl: wsUrl,
      token: 'fixture',
      targetKind: kind,
      player: group ? '' : '123456',
      targetId: '123456',
    });
    await bind(q);
    const event = {
      time: Math.floor(Date.now() / 1000),
      post_type: 'message',
      message_type: kind,
      self_id: 654321,
      user_id: 123456,
      group_id: 123456,
      message_id: 1,
      message: 'hello',
    };
    if (group) {
      send({ ...event, message_id: 3 });
      event.message = '[CQ:at,qq=654321] hello';
    }
    send({ ...event, message_id: 2, group_id: 111111, user_id: 111111 });
    send(event);
    send(event);
    await until(() => c.store.data.outbox[0]?.status === 'sent');
    assert.deepEqual(received, ['hello']);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].path, group ? 'send_group_msg' : 'send_private_msg');
    assert.equal(sent[0].body[group ? 'group_id' : 'user_id'], 123456);
    disconnect();
    await until(() => !q.connected);
    await q.health(Date.now() + 60000);
    assert.equal(q.connected, true);
    assert.ok(auth.every((value) => value === 'Bearer fixture'));
  });
}
test('OneBot HTTP groups require an at segment and send to group_id', async (t) => {
  const { base, sent } = await fixture(t, false);
  const adapter = new OneBotV11Adapter();
  const config = adapter.config({ baseUrl: base, targetKind: 'group', targetId: '123456' }, { self: '654321' });
  const event = {
    time: Math.floor(Date.now() / 1000),
    post_type: 'message',
    message_type: 'group',
    self_id: 654321,
    user_id: 111111,
    group_id: 123456,
    message_id: 1,
    message: [
      { type: 'at', data: { qq: '654321' } },
      { type: 'text', data: { text: 'hello' } },
    ],
  };
  assert.equal(adapter.normalize(event, config).text, 'hello');
  assert.equal(adapter.normalize({ ...event, user_id: 654321 }, config), null);
  await adapter.send(config, { get: () => '' }, {}, { text: 'ok' });
  assert.equal(sent[0].path, '/send_group_msg');
  assert.equal(sent[0].body.group_id, 123456);
});
test('title bar exposes only configured bots and live role state', () => {
  const { SettingsRepository } = require('../dist/runtime/platform/settings-repository.cjs');
  const repo = new SettingsRepository(os.tmpdir());
  const data = {
    connections: [
      { id: 'api', type: 'chat', name: 'unrelated' },
      { id: 'qq', type: 'qq', name: 'Official', adapter: 'qq-official', appId: '123' },
      { id: 'ws', type: 'qq', name: 'Socket', baseUrl: 'ws://example.invalid' },
    ],
  };
  repo.core = () => ({ data });
  const unregister = repo.registerLive('i', {
    characterId: 'example',
    version: '1',
    botStatus: () => ({ connectionId: 'ws', state: 'online', targetId: 'hidden' }),
  });
  assert.deepEqual(repo.botSummary(), [
    { id: 'qq', name: 'Official', missingKey: true, roles: [] },
    { id: 'ws', name: 'Socket', missingKey: false, roles: [{ characterId: 'example', version: '1', state: 'online' }] },
  ]);
  unregister();
  assert.deepEqual(repo.botSummary()[1].roles, []);
  data.connections = [];
  assert.deepEqual(repo.botSummary(), []);
});

test('QR authorization starts a receive-only SDK gateway and hands off before binding', async (t) => {
  const { clients, sent, send, identifies } = await fixture(t, true);
  const pairing = new QQPairing((handlers) => {
    handlers.onSuccess([{ appId: '123', appSecret: 'fixture', userOpenid: 'scanner' }]);
    return () => {};
  });
  t.after(() => pairing.cancel());
  const scan = pairing.start();
  assert.equal(scan.gateway, 'connecting');
  await until(() => pairing.view(scan.id).gateway === 'ready');
  assert.equal(identifies.length, 1);
  assert.doesNotMatch(JSON.stringify(pairing.view(scan.id)), /scanner|fixture/);
  send({
    op: 0,
    s: 2,
    t: 'C2C_MESSAGE_CREATE',
    d: { id: 'in', author: { user_openid: 'scanner' }, content: 'hello', timestamp: new Date().toISOString() },
  });
  const connection = { type: 'qq', adapter: 'qq-official', appId: '123', scanId: scan.id };
  pairing.save(
    {
      saveConnection(_data, _revision, scanner) {
        assert.equal(scanner, 'scanner');
      },
    },
    { connection },
  );
  pairing.cancel(scan.id);
  pairing.releaseGateway('456');
  assert.equal(clients.size, 1);
  pairing.releaseGateway('123');
  await until(() => !clients.size);
  assert.deepEqual(sent, []);
});
test('QR credentials stay in the host, survive failed saves and never cross scans', () => {
  const scans = [];
  const pairing = new QQPairing(
    (handlers, opts) => {
      assert.equal(opts.displayQrCodeToConsole, false);
      scans.push(handlers);
      handlers.onQrDisplayed('https://example.org/fixture');
      return () => handlers.onFailure(Error('cancelled'));
    },
    () => true,
  );
  const old = pairing.start(),
    active = pairing.start();
  scans[0].onSuccess([{ appId: '456', appSecret: 'old' }]);
  assert.ok(pairing.view(old.id).expired);
  scans[1].onSuccess([{ appId: '123', appSecret: 'secret' }]);
  assert.deepEqual(pairing.view(active.id), { id: active.id, appId: '123', url: undefined, gateway: 'occupied' });
  const input = { connection: { type: 'qq', adapter: 'qq-official', appId: '123', scanId: active.id } };
  assert.throws(
    () =>
      pairing.save(
        {
          saveConnection() {
            throw Error('write');
          },
        },
        input,
      ),
    /write/,
  );
  pairing.save(
    {
      saveConnection(c) {
        assert.equal(c.key, 'secret');
      },
    },
    input,
  );
  assert.ok(pairing.view(active.id).expired);
});
