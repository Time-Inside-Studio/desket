const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ProfileLeases } = require('../../dist/runtime/platform/ownership.cjs');
const { createInstanceRuntime } = require('../../dist/runtime/platform/instance-runtime.cjs');
const { createDesktopPlatform } = require('../../dist/runtime/platform/desktop-adapter.cjs');
const { ProfileDatabase } = require('../../dist/runtime/platform/profile-database.cjs');
const { createRequestBudget, request } = require('../../dist/runtime/platform/request-budget.cjs');

function binding() {
  const pack = { schemaVersion: 1, characterId: 'test.companion', packageVersion: '1.0.0' };
  const profile = { schemaVersion: 1, characterId: pack.characterId, profileId: randomUUID() };
  return { pack, profile, instance: { ...pack, ...profile, instanceId: randomUUID(), worldId: randomUUID() } };
}

test('desktop adapter forwards activity only when the last suspension reason clears', async () => {
  const changes = [];
  let scope;
  const runtime = createInstanceRuntime({
    binding: binding(), leases: new ProfileLeases(),
    create(runtimeScope) {
      scope = runtimeScope;
      return { start() {}, save() {}, activity(paused) { changes.push(paused); } };
    },
  });
  await runtime.ready;
  assert.ok(scope.signal instanceof AbortSignal);
  assert.equal(typeof scope.platform.now(), 'number');
  assert.equal(typeof scope.platform.newId(), 'string');
  assert.equal(typeof scope.platform.monotonicMs(), 'number');
  const cancel = scope.platform.schedule(60_000, () => assert.fail('cancelled timer ran'));
  cancel();
  await Promise.all([scope.activity('sleep', true), scope.activity('sleep', true), scope.activity('lock', true)]);
  await scope.activity('sleep', false);
  assert.equal(runtime.view().suspended, true);
  await scope.activity('lock', false);
  assert.equal(runtime.view().suspended, false);
  assert.deepEqual(changes, [true, false]);
  await runtime.close();
});

test('desktop role ports scope resources, SQLite sessions and model requests to a live instance', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-adapter-'));
  const database = new ProfileDatabase(path.join(root, 'profile.db'));
  const requestBudget = createRequestBudget();
  const identity = binding();
  const leases = new ProfileLeases();
  const pack = { manifest: { ...identity.pack, name: '测试角色' }, read: key => ({ key }) };
  const platform = createDesktopPlatform({ database, pack, requestBudget });
  let scope;
  const open = () => createInstanceRuntime({
    binding: identity, leases, platform,
    create(current) {
      scope = current;
      return { start() {}, save() {} };
    },
  });
  try {
    const runtime = open();
    await runtime.ready;
    pack.manifest.packageVersion = '2.0.0';
    assert.throws(() => scope.platform.readResource('persona'), /identity-mismatch/);
    assert.throws(() => scope.platform.openSessions(), /identity-mismatch/);
    pack.manifest.packageVersion = identity.pack.packageVersion;
    assert.deepEqual(scope.platform.readResource('persona'), { key: 'persona' });
    assert.throws(() => scope.platform.readResource('private'), /invalid-character-resource/);
    const store = scope.platform.openSessions();
    assert.equal(scope.platform.openSessions(), store);
    const session = store.create();
    const turn = [{ id: 'user', role: 'user', text: '你好', time: 42 }, { id: 'reply', role: 'assistant', text: '早', time: 43 }];
    store.append(session.id, turn);
    const entered = Promise.withResolvers<void>();
    const task = scope.task(() => request(signal => new Promise<void>(resolve => {
      signal.addEventListener('abort', () => resolve(), { once: true });
      entered.resolve();
    })));
    await entered.promise;
    assert.deepEqual(requestBudget.view().owners, [identity.instance.instanceId]);
    assert.equal((await runtime.close()).phase, 'stopped');
    await task;
    assert.equal(requestBudget.view().active, 0);
    const reopened = open();
    await reopened.ready;
    assert.throws(() => store.clearAllMessages(), { code: 'scope-stopped' });
    assert.deepEqual(scope.platform.openSessions().readMessages(), turn);
    await reopened.close();
  } finally {
    database.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('chat window and inbox export through the scoped Core port and clipboard', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-export-'));
  const userData = path.join(root, 'app');
  fs.mkdirSync(userData);
  const database = new ProfileDatabase(path.join(userData, 'profile.db'));
  const identity = binding();
  const manifest = {...identity.pack, name: '示例'};
  const platform = createDesktopPlatform({database,pack:{manifest},requestBudget:createRequestBudget()});
  let lifecycle;
  const runtime = createInstanceRuntime({binding:identity, platform, leases:new ProfileLeases(),create(scope){
    lifecycle = scope;
    return { start(){}, save(){} };
  }});
  try {
    await runtime.ready;
    const store = lifecycle.platform.openSessions();
    const id = store.active().id;
    store.append(id,[{id:'first',role:'user',time:100,text:'导出测试'}]);
    const parent = {isDestroyed:()=>false,webContents:{}};
    const live = {longChat:parent,chatRevision:0};
    const copies = [];
    const dialog = {
      showSaveDialog: async (_,options)=>({filePath:path.join(root,options.defaultPath)}),
      showOpenDialog: async ()=>({filePaths:[path.join(root,'desket-chat.json')]}),
      showMessageBox: async ()=>({response:1}),
    };
    const chat = require('../../dist/runtime/role-chat.cjs').createChat({manifest,dialog,userData,lifecycle,live,
      clipboard:{copyText:value=>copies.push(value),writeImage:value=>copies.push(value)},nativeUi:()=> '我',broadcast(){}});
    const handlers = new Map();
    chat.registerSessions((key,handler)=>handlers.set(key,handler),()=>parent.webContents);
    const send = (action,options={})=>handlers.get('session:files')({sender:parent.webContents},{id,action,...options});
    const direct = (action,options={})=>chat.inbox.command('session:files',{id,action,...options},parent,()=>true);
    await send('txt');
    assert.match(fs.readFileSync(path.join(root,'desket-chat.txt'),'utf8'),/导出测试/);
    await direct('txt',{destination:'clipboard'});
    assert.match(copies[0],/导出测试/);
    const page = await direct('png',{destination:'clipboard'});
    assert.equal(page.rows[0].text,'导出测试');
    await direct('write',{token:page.token,png:'iVBORw0KGgo='});
    assert.equal(copies.length,2);
    await direct('finish',{token:page.token});
    await direct('json');
    await send('import');
    assert.equal(store.list().sessions.length,2);
    await runtime.close();
    assert.throws(()=>store.exportBatch(id,0),{code:'scope-stopped'});
  } finally {
    await runtime.close(); database.close();fs.rmSync(root,{recursive:true,force:true});
  }
});
