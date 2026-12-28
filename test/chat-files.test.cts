const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SessionStore } = require('../dist/runtime/session-store.cjs');
const { ProfileDatabase } = require('../dist/runtime/platform/profile-database.cjs');
const { createChatFiles } = require('../dist/runtime/platform/chat-files.cjs');

test('chat files preserve SQLite order, reject stale writes and restore isolated copies atomically', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-chat-'));
  const userData = path.join(root, 'data');
  fs.mkdirSync(userData);
  const database = new ProfileDatabase(path.join(userData, 'desket.db'));
  try {
    const manifest = { profileId: 'example', characterId: 'example.test', name: '测试' };
    const store = new SessionStore(database, manifest);
    const id = store.active().id;
    const rows = Array.from({ length: 502 }, (_, n) => ({
      id: 'm' + n,
      role: n % 2 ? 'assistant' : 'user',
      time: 900 - n,
      text: '测试🙂' + n,
      debug: 'private',
    }));
    store.append(id, [
      ...rows,
      ...[{ incomplete: true }, { localMemory: true }, { kind: 'event' }, { channel: 'qq' }].map((extra, n) => ({
        ...rows[0],
        ...extra,
        id: 'omit' + n,
        text: 'private',
      })),
    ]);
    const file = path.join(root, 'desket-chat.json');
    let response = 0,
      revision = 0;
    const dialog = {
      showOpenDialog: async (_, options) => ({ filePaths: [options.properties.includes('openFile') ? file : root] }),
      showSaveDialog: async (_, options) => ({ filePath: path.join(root, options.defaultPath) }),
      showMessageBox: async () => ({ response }),
    };
    const files = createChatFiles({
      dialog,
      userData,
      manifest,
      store: () => store,
      text: () => '我',
      revision: () => revision,
      changed: () => ++revision,
    });
    const parent = {};
    const send = (action, token = '') => files(parent, { id, action, token }, () => true);
    await send('txt');
    const txt = fs.readFileSync(path.join(root, 'desket-chat.txt'), 'utf8');
    assert.ok(txt.includes('测试🙂0\n') && txt.includes('测试🙂501\n') && !txt.includes('private'));
    const page = await send('png');
    assert.equal(page.rows.length, 128);
    assert.equal((await send('read', page.token)).rows[0].text, '测试🙂128');
    revision++;
    await assert.rejects(send('read', page.token));
    await send('json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(
      data.sessions[0].messages,
      rows.map(({ role, text, time }) => ({ role, text, time })),
    );
    assert.equal((await send('import')).cancelled, true);
    response = 1;
    await send('import');
    assert.equal(store.active().id, id);
    const copy = store.list().sessions.find((item) => item.id !== id);
    assert.equal(copy.memoryPolicy, 'isolated');
    assert.equal(copy.messageCount, 502);
    assert.notEqual(store.readMessages(copy.id, { limit: 0 })[0].id, 'm0');
    // Share a non-active session as TXT and export only selected sessions as JSON.
    await files(parent, { id: copy.id, action: 'txt' }, () => true);
    const copyTxt = fs.readFileSync(path.join(root, 'desket-chat.txt'), 'utf8');
    assert.ok(copyTxt.includes('测试🙂0\n'));
    await files(parent, { id, action: 'json', sessionIds: [copy.id] }, () => true);
    const filtered = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(filtered.sessions.length, 1);
    assert.equal(filtered.sessions[0].messages.length, 502);
    await assert.rejects(files(parent, { id, action: 'json', sessionIds: [] }, () => true));
    fs.writeFileSync(file, JSON.stringify({ ...data, characterId: 'wrong' }));
    await assert.rejects(send('import'));
    data.sessions.push({ title: 'bad', messages: [{ role: 'system', text: 'private', time: 0 }] });
    fs.writeFileSync(file, JSON.stringify(data));
    await assert.rejects(send('import'));
    assert.equal(store.list().sessions.length, 2);
  } finally {
    database.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
