const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRequire}=require('node:module');

test('release bundles preserve shared chat and the model transport without node_modules',async context=>{
  const root=path.resolve(__dirname,'..'),temporaryRoot=fs.realpathSync(os.tmpdir());
  const stage=fs.mkdtempSync(path.join(temporaryRoot,'desket-bundle-test-'));
  const previous=Reflect.get(globalThis,Symbol.for('desket.host'));
  context.after(()=>{
    if(previous===undefined)Reflect.deleteProperty(globalThis,Symbol.for('desket.host'));
    else Reflect.set(globalThis,Symbol.for('desket.host'),previous);
    const resolved=fs.realpathSync(stage);
    assert.equal(path.dirname(resolved),temporaryRoot);
    assert.ok(path.basename(resolved).startsWith('desket-bundle-test-'));
    fs.rmSync(resolved,{recursive:true,force:true});
  });
  require('../tools/build-host.cts').build(stage);
  const privacy=require('../tools/package-privacy.cts');
  privacy.sanitizeStage(stage,root,{engineOnly:true,currentRuntime:true,roleFree:true});
  fs.mkdirSync(path.join(stage,'src/desktop'),{recursive:true});
  fs.copyFileSync(path.join(root,'src/desktop/renderer-pages.json'),path.join(stage,'src/desktop/renderer-pages.json'));
  fs.copyFileSync(path.join(root,'src/desktop/platform-window.json'),path.join(stage,'src/desktop/platform-window.json'));
  fs.copyFileSync(path.join(root,'package.json'),path.join(stage,'package.json'));
  const shim=path.join(stage,'shim.cjs');
  fs.writeFileSync(shim,"module.exports=globalThis[Symbol.for('desket.host')];\n",'utf8');
  const {bundleDependencies}=await import('../tools/bundle-mygo-dependencies.ts');
  await bundleDependencies(stage,root,shim);
  privacy.scanDirectory(stage);
  await context.test('macOS checks the entire bundle using app-relative vendor paths',()=>{
    const delivery=path.join(stage,'delivery');
    const app=path.join(delivery,'Desket.app/Contents/MacOS');
    const formatter='dist/vendor/selfsigned.cjs';
    fs.mkdirSync(path.join(app,'dist/vendor'),{recursive:true});
    fs.writeFileSync(path.join(app,'desket'),'host');
    fs.copyFileSync(path.join(stage,formatter),path.join(app,formatter));
    privacy.scanDirectory(delivery,app);
    assert.equal(privacy.isPrivate('Desket/profile-v5/settings.json'),true);
    const copy=path.join(app,'../copy.cjs');
    fs.copyFileSync(path.join(app,formatter),copy);
    assert.throws(()=>privacy.scanDirectory(delivery,app),/private-key/);
    fs.unlinkSync(copy);
    fs.appendFileSync(path.join(app,formatter),'// modified');
    assert.throws(()=>privacy.scanDirectory(delivery,app),/private-key/);
  });
  assert.equal(fs.existsSync(path.join(stage,'node_modules')),false);
  assert.equal(fs.existsSync(path.join(stage,'tools')),false);
  assert.equal(fs.existsSync(path.join(stage,'dist/vendor/qrcode.react.cjs')),false);
  assert.equal(fs.existsSync(path.join(stage,'dist/runtime/platform/package-privacy.cjs')),true);
  for(const file of ['context','desktop','directory','memory','service','stage-faces','store']){
    assert.equal(fs.existsSync(path.join(stage,'dist/runtime/shared-chat',file+'.cjs')),false);
  }
  Reflect.set(globalThis,Symbol.for('desket.host'),{dialog:{},powerMonitor:{}});
  const load=createRequire(path.join(stage,'package.json'));
  await context.test('packaged QQ authorization exposes a callable connector without node_modules', async () => {
    const { QQPairing } = load('./dist/runtime/qq-pairing.cjs');
    const { startQrConnect } = load('./dist/vendor/tencent-connect-qqbot-connector.cjs');
    assert.equal(typeof startQrConnect, 'function');
    const { QQOfficialAdapter } = load('./dist/runtime/qq-official-adapter.cjs');
    const client = await new QQOfficialAdapter().client({appId:'123',targetKind:'private'}, {get:()=> 'fixture'});
    assert.equal(typeof client.start, 'function');
    client.stop();
    const pairing = new QQPairing();
    assert.equal(pairing.connect, startQrConnect);
    // An already cancelled signal exercises the real SDK without creating a live invitation.
    await new Promise<void>((resolve, reject) => {
      const stop = startQrConnect({ onFailure: () => resolve(), onSuccess: () => reject(Error('Unexpected authorization')) },
        { displayQrCodeToConsole: false, signal: AbortSignal.abort() });
      assert.equal(typeof stop, 'function');
    });
  });
  assert.equal(load('./dist/runtime/platform/package-privacy.cjs').isPrivate('assets/ui/.DS_Store'),true);
  const native=load('./dist/vendor/@koromix/koffi-'+process.platform+'-'+process.arch+'/index.js');
  assert.equal(load('./dist/vendor/koffi/src/koffi/index.cjs').default,native);
  if(process.platform==='darwin'||process.platform==='win32'){
    const {createSafeStorage}=await import('../sidecar/safe-storage.ts');
    assert.equal(createSafeStorage(stage,true).isEncryptionAvailable(),true);
  }
  assert.equal(typeof load('./dist/runtime/shared-chat/host.cjs').attach,'function');
  let calls=0;
  const originalFetch=globalThis.fetch;
  let diagnostic;
  try{
    globalThis.fetch=async()=>{
      calls++;
      return new Response(JSON.stringify({id:'test',model:'test',choices:[{index:0,message:{role:'assistant',content:'ok'},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}}),{headers:{'content-type':'application/json'}});
    };
    const transport=load('./dist/runtime/model-transport.cjs');
    const result=await transport.chatRequest('https://example.invalid/v1',{body:{model:'test',messages:[{role:'user',content:'hi'}]},onDiagnostic:value=>{diagnostic=value;}});
    assert.equal(result.choices[0].message.content,'ok');
    assert.deepEqual(diagnostic,{backend:'sdk',compatibility:false,attempts:1});
  }finally{globalThis.fetch=originalFetch;}
  assert.equal(calls,1);
});

test('shared chat files stay independent when another runtime module imports one',async context=>{
  const temporaryRoot=fs.realpathSync(os.tmpdir()),stage=fs.mkdtempSync(path.join(temporaryRoot,'desket-bundle-boundary-'));
  context.after(()=>{
    const resolved=fs.realpathSync(stage);
    assert.equal(path.dirname(resolved),temporaryRoot);
    assert.ok(path.basename(resolved).startsWith('desket-bundle-boundary-'));
    fs.rmSync(resolved,{recursive:true,force:true});
  });
  const directory=path.join(stage,'dist/runtime/shared-chat');
  fs.mkdirSync(directory,{recursive:true});
  fs.writeFileSync(path.join(directory,'host.cjs'),"module.exports=require('./store.cjs');",'utf8');
  for(const name of ['context','desktop','directory','memory','service','stage-faces','store'])fs.writeFileSync(path.join(directory,name+'.cjs'),'module.exports={};','utf8');
  fs.writeFileSync(path.join(stage,'dist/runtime/consumer.cjs'),"module.exports=require('./shared-chat/store.cjs');",'utf8');
  const {bundleSharedChat}=await import('../tools/bundle-mygo-dependencies.ts');
  await bundleSharedChat(stage);
  assert.equal(fs.existsSync(path.join(directory,'store.cjs')),true);
  fs.writeFileSync(path.join(stage,'dist/runtime/consumer.cjs'),"const path=require('node:path');module.exports=require(path.join(__dirname,'shared-chat','store.cjs'));",'utf8');
  await bundleSharedChat(stage);
  assert.equal(fs.existsSync(path.join(directory,'store.cjs')),true);
});
