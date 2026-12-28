const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs');
const {createMultiRoleController}=require('../../dist/runtime/platform/multi-role-controller.cjs');
const General=require('../../dist/runtime/platform/general-settings.cjs');
test('general preferences persist independently and recent backgrounds follow successful launches',context=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-general-'));
  context.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const items=['alpha','beta'].map(id=>({characterId:`test.${id}`,version:'1',presentation:{collectionId:id}}));
  const library={view:()=>({items}),resolve:()=>({}),collectionTheme:id=>['alpha','beta'].includes(id)?{scene:{background:'sky'},resources:{sky:id}}:null};
  const repo=new SettingsRepository(root,{library});
  assert.equal(General.read(repo).silentMode,'off');assert.equal(General.read(repo).backgroundMode,'recent');assert.equal(General.read(repo).windowBackdrop,General.defaultWindowBackdrop());assert.equal(General.read(repo,undefined,'win32').windowBackdrop,'mica');assert.equal(General.read(repo,undefined,'darwin').windowBackdrop,'frosted');assert.equal(General.read(repo,undefined,'linux').windowBackdrop,'off');assert.equal(General.read(repo).backgroundScope,'home');assert.equal(General.background(repo,library),null);
  const revision=repo.core().revision;
  assert.equal(General.read(repo).hideOnFullscreen,false);
  assert.equal(General.read(repo).showChatDebugInfo,false);
  const general={silentMode:'character',characterId:'test.alpha',backgroundMode:'collection',backgroundScope:'all',collectionId:'beta',windowBackdrop:'frosted',hideOnFullscreen:true,showChatDebugInfo:true};
  assert.throws(()=>General.save(repo,library,{revision,general:{...general,showChatDebugInfo:'false'}}));
  assert.throws(()=>General.save(repo,library,{revision,general:{...general,hideOnFullscreen:'false'}}));
  assert.throws(()=>General.save(repo,library,{revision,general:{...general,characterId:''}}));
  assert.throws(()=>General.save(repo,library,{revision,general:{...general,windowBackdrop:'invalid'}}));
  assert.throws(()=>General.save(repo,library,{revision,general:{...general,backgroundScope:'invalid'}}));
  assert.ok(General.save(repo,library,{revision,general:{...general,collectionId:'unknown'}}).missingBackground);
  General.save(repo,library,{revision,general});
  assert.equal(General.read(new SettingsRepository(root,{library})).hideOnFullscreen,true);
  assert.throws(()=>General.save(repo,library,{revision,general}),/改变/);
  const reopened=new SettingsRepository(root,{library});
  assert.equal(General.read(reopened).showChatDebugInfo,true);
  assert.equal(General.read(reopened).characterId,'test.alpha');assert.equal(General.read(reopened).windowBackdrop,'frosted');assert.equal(General.read(reopened).backgroundScope,'all');assert.equal(General.background(reopened,library),'beta');
  General.save(repo,library,{revision:repo.core().revision,general:{...general,backgroundMode:'recent',backgroundScope:'home',windowBackdrop:'mica'}});
  assert.equal(General.read(repo).windowBackdrop,'mica');assert.equal(General.read(repo).backgroundScope,'home');
  assert.equal(General.background(repo,library),null);
  for(const item of items){repo.recordLaunch(item);assert.equal(General.background(repo,library),item.presentation.collectionId);}
  assert.equal(General.nativeVibrancy('off','win32'),'');
  assert.equal(General.nativeVibrancy('frosted','win32'),'acrylic');
  assert.equal(General.nativeVibrancy('mica','win32'),'mica');
  assert.equal(General.nativeVibrancy('frosted','darwin'),'sidebar');
  assert.equal(General.nativeVibrancy('mica','darwin'),'under-window');
  assert.equal(General.nativeVibrancy('frosted','linux'),'');
});
test('recent background falls back to character portrait when no collection background exists',context=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-solo-bg-'));
  context.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const solo={characterId:'test.solo',version:'1',presentation:{}};
  const portraitBytes=Buffer.from('fake-png-bytes');
  const library={
    view:()=>({items:[solo]}),
    resolve:()=>({}),
    collectionTheme:()=>null,
    portrait:(id,version)=>id==='test.solo'&&version==='1'?{file:'portrait.png',data:portraitBytes}:null,
  };
  const repo=new SettingsRepository(root,{library});
  assert.equal(General.background(repo,library),null);
  repo.recordLaunch(solo);
  assert.equal(General.background(repo,library),'data:image/png;base64,'+portraitBytes.toString('base64'));
});
test('imported backgrounds are stored outside settings and only committed on save',async context=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-image-'));
  context.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const repo=new SettingsRepository(root),source=path.join(root,'source.jpg');
  fs.writeFileSync(source,'original');
  const pending=await General.prepareImage(source,{normalizeForModel:async()=>Buffer.from('normalized')});
  fs.unlinkSync(source);
  const general={silentMode:'off',backgroundMode:'image',imageId:pending.id};
  const revision=repo.core().revision;
  assert.ok(General.save(repo,null,{revision,general}).missingBackground);
  assert.equal(General.background(repo,null),null);
  General.save(repo,null,{revision,general},pending);
  const url=General.background(new SettingsRepository(root),null);
  assert.equal(url,'data:image/jpeg;base64,'+pending.bytes.toString('base64'));
  assert.ok(!JSON.stringify(repo.core().data).includes(pending.bytes.toString('base64')));
  const next={...general,imageId:require('node:crypto').randomUUID()};
  repo.writeCore=()=>{throw Error('write failed');};
  assert.throws(()=>General.save(repo,null,{revision:repo.core().revision,general:next},{...pending,id:next.imageId}),/write failed/);
  assert.equal(General.background(repo,null),url);assert.equal(fs.readdirSync(path.join(root,'platform-assets')).length,1);
});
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
