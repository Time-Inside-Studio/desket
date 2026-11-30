// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs');
const {createMultiRoleController}=require('../../dist/runtime/platform/multi-role-controller.cjs');
test('successful launch history persists across repository instances and deduplicates by role',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ui-history-'));
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(root).startsWith('ui-history-'));fs.rmSync(root,{recursive:true,force:true});});
  const library={resolve:(characterId,version)=>{if(!characterId||!version)throw Error('invalid');return {manifest:{characterId}};}},repo=new SettingsRepository(root,{library});
  assert.deepEqual(repo.launchHistory(),[]);assert.equal(fs.existsSync(path.join(root,'platform-settings.json')),false);
  repo.recordLaunch({characterId:'test.alpha',version:'1.0.0'});repo.recordLaunch({characterId:'test.beta',version:'1.0.0'});repo.recordLaunch({characterId:'test.alpha',version:'2.0.0'});
  const reopened=new SettingsRepository(root,{library}),rows=reopened.launchHistory();assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>[r.characterId,r.version]),[['test.alpha','2.0.0'],['test.beta','1.0.0']]);assert.ok(rows.every(r=>Number.isSafeInteger(r.startedAt)));assert.deepEqual(Object.keys(rows[0]).sort(),['characterId','startedAt','version']);
  for(let i=0;i<30;i++)repo.recordLaunch({characterId:'test.'+i,version:'1.0.0'});assert.equal(repo.launchHistory().length,24);
});
const selection = { characterId: 'test.role', version: '1.0.0' };

function startDeferredRole(onStarted) {
  let resolveReady;
  let phase = 'starting';
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  const controller = createMultiRoleController({
    library: { view: () => ({}), resolve: () => ({ manifest: { characterId: selection.characterId } }), select() {} },
    config: () => ({ maxInstances: 1, roster: [] }),
    saveConfig() {},
    onStarted,
    launch: () => ({
      context: { profile: { profileId: 'test-profile' } },
      ready,
      view: () => ({ phase, writable: phase === 'ready' || phase === 'starting' }),
      stop: () => ({ closed: true, phase: 'stopped' }),
    }),
  });
  const pending = controller.start(selection);
  return {
    controller,
    pending,
    finish(status) { phase = status; resolveReady({ phase }); },
  };
}

test('history is committed only after readiness and never on failure or cancellation', async () => {
  const records = [];
  const start = () => startDeferredRole((entry) => records.push(entry));
  const running = start();
  assert.deepEqual(records, []);
  running.finish('ready');
  assert.equal((await running.pending).ok, true);
  assert.deepEqual(records, [selection]);

  const failed = start();
  failed.finish('failed');
  assert.ok((await failed.pending).error);
  assert.deepEqual(records, [selection]);

  const cancelled = start();
  await cancelled.controller.stop();
  cancelled.finish('ready');
  assert.equal((await cancelled.pending).cancelled, true);
  assert.deepEqual(records, [selection]);
});

test('history write failure never changes a successfully running role into a failed role', async () => {
  const { controller, pending, finish } = startDeferredRole(() => { throw Error('write failed'); });
  finish('ready');
  assert.equal((await pending).ok, true);
  assert.equal(controller.view().runtime.phase, 'running');
  assert.match(controller.view().historyError, /历史未能保存/);
});

test('scene hits visible silhouettes, ignores transparent regions and chooses foreground first', async () => {
  const { hitSceneLayer } = await import('../../src/renderer/main/platform/scene-hit.mts');
  const layers = [{ id: 'back', bits: new Uint8Array(4050) }, { id: 'front', bits: new Uint8Array(4050) }];
  const index = 67 * 240 + 120;
  for (const layer of layers) layer.bits[index >> 3] = 1 << (index & 7);
  const hit = (x, y) => hitSceneLayer(layers, x, y);
  assert.equal(hit(0.1, 0.4), null);
  assert.equal(hit(-1, 0.4), null);
  assert.equal(hit(1, 0.4), null);
  assert.equal(hit(0.5, 0.5).id, 'front');
  assert.equal(hitSceneLayer(layers.slice(0, 1), 0.5, 0.5).id, 'back');
  assert.equal(hit(0.6, 0.5), null);
});
