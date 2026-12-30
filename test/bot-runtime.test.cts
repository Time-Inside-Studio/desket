// @ts-nocheck — Synthetic gateway fixtures exercise the real SDK event dispatcher.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { QQOfficialAdapter } = require('../dist/runtime/qq-official-adapter.cjs');
const { OneBotV11Adapter } = require('../dist/runtime/onebot-v11-adapter.cjs');
const { BotRuntime } = require('../dist/runtime/bot-runtime.cjs');
const { Store, defaults } = require('../dist/runtime/companion-store.cjs');
const { fingerprint } = require('../dist/runtime/onebot.cjs');

const secrets = { get: () => ['fixture', 'credential'].join('-') };
const now = Date.now();
const scopes = {
  private: ['C2C_MESSAGE_CREATE', { user_openid: 'fixture-user' }, {}, 'fixture-user', 'c2c', 60],
  group: [
    'GROUP_AT_MESSAGE_CREATE',
    { member_openid: 'fixture-member' },
    { group_openid: 'fixture-group' },
    'fixture-group',
    'group',
    60,
  ],
  guild: ['AT_MESSAGE_CREATE', { id: 'fixture-member' }, { channel_id: '31', guild_id: '32' }, '31', 'channel', 5],
  dm: ['DIRECT_MESSAGE_CREATE', { id: 'fixture-member' }, { guild_id: '33' }, '33', 'dm', 5],
};

function fixture(kind = 'private') {
  const calls = [],
    handlers = {};
  const record =
    (name) =>
    async (...args) => {
      calls.push([name, ...args]);
      return { id: 'fixture-delivery' };
    };
  const client = {
    connectionState: 'idle',
    on(event, handler) {
      handlers[event] = handler;
    },
    start() {
      this.connectionState = 'connected';
      handlers.connection?.('connected');
    },
    stop() {
      this.connectionState = 'disconnected';
    },
    getCredentials() {
      return { appId: '123', clientSecret: secrets.get() };
    },
    messageApi: {
      getGatewayUrl: record('gateway'),
      sendRaw: async (scope, ...args) => record(scope)(...args),
      sendChannelMessageRaw: record('channel'),
      sendDmMessageRaw: record('dm'),
    },
    mediaApi: {
      uploadMedia: async (...args) => {
        calls.push(['upload', ...args]);
        return { file_info: 'fixture-media' };
      },
    },
  };
  const adapter = new QQOfficialAdapter({
    createClient: (options) => {
      calls.push(['client', options.intents]);
      return client;
    },
  });
  const q = adapter.config({ appId: '123', targetKind: kind, targetId: scopes[kind][3], enabled: true });
  q.self = q.appId;
  q.binding = adapter.binding(q, secrets);
  return { calls, handlers, client, adapter, q };
}

async function event(kind, patch = {}) {
  const { dispatchEvent } = await import('@tencent-connect/qqbot-nodejs/protocol');
  const [type, author, routing] = scopes[kind];
  return dispatchEvent(type, {
    id: 'fixture-original',
    event_id: 'fixture-event',
    author,
    ...routing,
    content: '<@!123> 你好',
    timestamp: new Date(now).toISOString(),
    ...patch,
  }).msg;
}

for (const kind of Object.keys(scopes)) {
  if (['guild', 'dm'].includes(kind)) {
    test('legacy official ' + kind + ' is disabled without redirecting its target', async () => {
      const {adapter, q} = fixture(kind);
      assert.equal(q.enabled, false);
      assert.equal(q.targetKind, kind);
      assert.equal(adapter.bound(q, secrets), false);
      assert.equal(adapter.normalize(await event(kind), q, now), null);
      await assert.rejects(adapter.getIdentity(q, secrets));
    });
    continue;
  }
  test('official ' + kind + ' maps SDK event fields and replies to the configured target', async (t) => {
    const { adapter, q, calls } = fixture(kind);
    t.after(() => adapter.stop());
    assert.equal(adapter.bound(q, secrets), true);
    assert.equal((await adapter.getIdentity(q, secrets)).id, '123');
    await adapter.start(q, secrets);
    const inbound = await event(kind);
    const row = adapter.normalize(inbound, q, now);
    assert.equal(row.text, '你好');
    assert.deepEqual(row.replyContext, {
      kind,
      targetId: scopes[kind][3],
      messageId: 'fixture-original',
      eventId: 'fixture-event',
      deadline: now + scopes[kind][5] * 60_000,
    });
    assert.equal(adapter.normalize(inbound, { ...q, targetId: 'another' }, now), null);
    assert.equal(adapter.normalize({ ...inbound, rawEventType: 'GROUP_MESSAGE_CREATE' }, q, now), null);
    assert.equal(adapter.normalize({ ...inbound, raw: { author: { bot: true } } }, q, now), null);
    assert.equal(adapter.normalize(inbound, q, row.replyContext.deadline), null);
    assert.deepEqual(await adapter.send(q, secrets, row, { text: '回答' }), { messageId: 'fixture-delivery' });
    const [route, target, , body] = calls.at(-1);
    assert.equal(route, scopes[kind][4]);
    assert.equal(target, q.targetId);
    assert.equal(body.msg_id, 'fixture-original');
    assert.equal(body.content, '回答');
    if (kind === 'private' || kind === 'group') assert.deepEqual([body.msg_type, body.msg_seq], [0, 1]);
  });
}

test('official images and rich media use valid context and safe error codes', async (t) => {
  const { adapter, client, handlers, q, calls } = fixture('group');
  const seen = [];
  t.after(() => adapter.stop());
  await adapter.start(q, secrets, { onMessage: (row) => seen.push(row) });
  const inbound = await event('group', {
    content: '',
    attachments: [
      { content_type: 'image/png', url: '//gchat.qpic.cn/example' },
      { content_type: 'image/png', url: 'https://example.com/example' },
      { content_type: 'video/mp4', url: 'https://gchat.qpic.cn/video' },
    ],
  });
  await handlers.message(null, inbound);
  const [row] = seen;
  assert.deepEqual(row.media, [{ url: 'https://gchat.qpic.cn/example', summary: '', file: '' }]);
  assert.equal(row.omitted, 2);
  const media = { type: 1, bytes: Buffer.from('fixture-bytes'), filename: 'example.png' };
  await adapter.send(q, secrets, { ...row, mediaPayload: media }, { text: '' });
  assert.deepEqual(calls.at(-2).slice(0, 3), ['upload', 'group', q.targetId]);
  assert.deepEqual(calls.at(-2)[5], { buffer: media.bytes, fileName: media.filename, srvSendMsg: false });
  assert.deepEqual(calls.at(-1)[3], {
    content: ' ',
    msg_id: 'fixture-original',
    media: { file_info: 'fixture-media' },
    msg_type: 7,
    msg_seq: 2,
  });
  client.messageApi.sendRaw = async () => {
    throw Object.assign(Error(secrets.get()), { httpStatus: 400, bizCode: '304082' });
  };
  await assert.rejects(
    adapter.send(q, secrets, row, { text: '回答' }),
    (error) => error.definitive && error.code === '304082' && !error.message.includes(secrets.get()),
  );
  client.mediaApi.uploadMedia = async () => {
    row.replyContext.deadline = Date.now();
    return { file_info: 'fixture-media' };
  };
  await assert.rejects(adapter.send(q, secrets, { ...row, mediaPayload: media }, { text: '' }), { expired: true });
  await adapter.stop();
  await handlers.message(null, inbound);
  assert.equal(seen.length, 1);
});

test('BotRuntime suppresses duplicate events and proceeds after ambiguous official delivery', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-queue-'));
  const store = new Store(path.join(folder, 'companion.json'));
  const { adapter, client, q, handlers, calls } = fixture();
  store.change((d) => {
    d.qq = q;
  });
  const companion = {
    store,
    secrets,
    change: (fn) => store.change(fn),
    cancel() {},
    onChange() {},
    noteUser() {},
    proactiveService() {},
  };
  companion.botSession = () => ({ id: 'pinned' });
  let turns = 0;
  const runtime = new BotRuntime(companion, {
    adapter,
    chat: async (_text, options) => {
      assert.equal(options.sessionId, 'pinned');
      return { ok: true, text: '回答', id: 'reply-' + ++turns };
    },
  });
  t.after(async () => {
    companion.stopped = true;
    await runtime.stop();
    await runtime.drain();
    fs.rmSync(folder, { recursive: true, force: true });
  });
  await runtime.start();
  const send = client.messageApi.sendRaw;
  client.messageApi.sendRaw = async () => {
    throw Error('lost acknowledgement');
  };
  const message = await event('private');
  await handlers.message(null, message);
  await handlers.message(null, message);
  await runtime.drain();
  assert.equal(turns, 1);
  assert.equal(store.data.outbox[0].status, 'uncertain');
  await assert.rejects(runtime.command('qq:retry', { id: 'reply-1', confirmed: true }));
  client.messageApi.sendRaw = send;
  await handlers.message(null, await event('private', { id: 'fixture-next' }));
  await runtime.tick(Date.now() + 6000);
  await runtime.drain();
  assert.equal(turns, 2);
  assert.deepEqual(
    store.data.outbox.map((x) => x.status),
    ['uncertain', 'sent'],
  );
  assert.deepEqual(
    calls.filter((x) => x[0] === 'c2c').map((x) => x[3].msg_id),
    ['fixture-next'],
  );
});

test('legacy OneBot identity, credentials and interrupted send migrate', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-migration-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'companion.json');
  const data = defaults();
  const q = { ...data.qq, player: '123456', self: '654321', enabled: true };
  for (const key of ['adapter', 'targetId', 'targetKind', 'appId']) delete q[key];
  q.binding = fingerprint(q, secrets.get(), secrets.get());
  data.qq = q;
  data.outbox.push({
    id: 'legacy',
    text: '旧回复',
    player: q.player,
    binding: q.binding,
    status: 'sending',
    expires: now + 60000,
  });
  fs.writeFileSync(file, JSON.stringify(data), 'utf8');
  const store = new Store(file);
  assert.equal(store.error, '');
  assert.equal(store.data.qq.adapter, 'onebot-v11');
  assert.equal(store.data.qq.targetId, q.player);
  assert.equal(new OneBotV11Adapter().bound(store.data.qq, secrets), true);
  assert.equal(store.data.outbox[0].status, 'uncertain');
});

test('platform settings persist the selected adapter and encrypted credential before binding', (t) => {
  const { SettingsRepository } = require('../dist/runtime/platform/settings-repository.cjs');
  const { CharacterPack } = require('../dist/runtime/character-pack.cjs');
  const pack = new CharacterPack(path.resolve(__dirname, '../docs/package-examples/character/payload'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-settings-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const characterId = pack.manifest.characterId,
    version = pack.manifest.packageVersion;
  const library = {
    resolve: () => pack,
    view: () => ({ items: [{ characterId, version, name: pack.manifest.name }] }),
  };
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(value).reverse(),
    decryptString: (value) => Buffer.from(value).reverse().toString(),
  };
  let repo = new SettingsRepository(root, { library, safeStorage });
  const legacy = repo.role(characterId, version);
  assert.equal(legacy.meta.qq.adapter, 'onebot-v11');
  repo.saveConnection(
    { type: 'qq', adapter: 'qq-official', name: '合成测试', appId: '123', key: secrets.get() },
    repo.core().revision, 'fixture-scanner',
  );
  const {
    connections: [connection],
  } = repo.platform();
  assert.equal(connection.hasKey, true);
  assert.equal(JSON.stringify(connection).includes(secrets.get()), false);
  repo = new SettingsRepository(root, { library, safeStorage });
  const scan = repo.role(characterId, version, 'models');
  assert.equal(JSON.stringify(scan.connections).includes('fixture-scanner'),false);
  const result = repo.saveRole({ ...scan, section:'models', patch:{
    useScanner:true, models:{ qq:{ ...scan.meta.models.qq, connectionId:connection.id, enabled:true } },
    qq:{ targetKind:'private', targetId:'' },
  }});
  assert.equal(result.meta.qq.targetId,'fixture-scanner');
  assert.equal(result.meta.qq.enabled,true);
  assert.ok(repo.boundBotRoles().has(characterId));
  assert.ok(require('../dist/runtime/bot-adapters.cjs').create('qq-official').bound(result.meta.qq, secrets));
  repo.saveRole({ ...repo.role(characterId, version, 'models'), section:'models', patch:{
    useScanner:false, models:{ qq:result.meta.models.qq }, qq:{ targetKind:'private', targetId:'' },
  }});
  repo = new SettingsRepository(root, { library, safeStorage });
  const cleared = repo.role(characterId, version, 'models');
  assert.equal(cleared.meta.qq.manualTarget, true);
  assert.equal(cleared.meta.qq.targetId, '');
  assert.equal(cleared.meta.qq.enabled, false);
  assert.equal(repo.boundBotRoles().has(characterId), false);
  const view = repo.role(characterId, version);
  const saved = repo.saveRole({
    ...view,
    section: 'models',
    patch: {
      models: { qq: { ...view.meta.models.qq, connectionId: connection.id, enabled: true } },
      qq: { targetKind: 'group', targetId: 'fixture-group' },
    },
  });
  assert.equal(saved.meta.qq.adapter, 'qq-official');
  assert.equal(saved.meta.qq.enabled, false);
  assert.equal(saved.meta.qq.targetId, 'fixture-group');
  repo = new SettingsRepository(root, { library, safeStorage });
  assert.equal(repo.resolve(characterId, version).connections.qq.key, secrets.get());
  assert.equal(repo.role(characterId, version).meta.qq.targetKind, 'group');
});

test('oversized attachment batches preserve the text and fit the persisted inbox schema', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-bot-inbox-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { adapter, q } = fixture();
  const store = new Store(path.join(root, 'companion.json'));
  const row = adapter.normalize(
    await event('private', {
      attachments: Array.from({ length: 126 }, () => ({ content_type: 'video/mp4' })),
    }),
    q,
    now,
  );

  store.change((data) => {
    data.qq = q;
    data.qqInbox.push({ ...row, status: 'pending', binding: q.binding });
  });

  assert.equal(store.data.qqInbox[0].text, '你好');
  assert.equal(store.data.qqInbox[0].omitted, 100);
});

test('character backup restore clears official reply contexts and preserves delivery history', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-bot-backup-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const backup = require('../dist/runtime/data-backup.cjs');
  const { adapter, q } = fixture();
  const file = path.join(root, 'companion.json');
  const store = new Store(file);
  const row = adapter.normalize(
    await event('private', { attachments: [{ content_type: 'image/png', url: 'https://gchat.qpic.cn/example' }] }),
    q,
    now,
  );

  store.change((data) => {
    data.qq = q;
    data.qqInbox.push({ ...row, status: 'pending', binding: q.binding });
    data.outbox.push(
      {
        id: 'pending',
        text: '待回复',
        status: 'pending',
        adapter: q.adapter,
        expires: row.replyContext.deadline,
        replyContext: row.replyContext,
      },
      {
        id: 'sent',
        text: '已回复',
        status: 'sent',
        adapter: q.adapter,
        expires: row.replyContext.deadline,
        replyContext: row.replyContext,
      },
    );
  });

  const archive = backup.inspect(backup.create(root, ['companion']));
  backup.stage(root, archive, ['companion']);
  backup.applyPending(root);

  const restored = new Store(file);
  assert.equal(restored.fatal, false);
  assert.deepEqual(
    restored.data.outbox.map(({ status }) => status),
    ['expired', 'sent'],
  );
  assert.equal(restored.data.qqInbox[0].status, 'expired');
  assert.deepEqual(restored.data.qqInbox[0].media, []);
  for (const entry of [...restored.data.qqInbox, ...restored.data.outbox]) {
    assert.equal(entry.replyContext, undefined);
  }
});
