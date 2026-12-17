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
