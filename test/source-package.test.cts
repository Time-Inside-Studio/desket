const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const policy=require('../tools/source-package-policy.cts');
test('source delivery preserves reviewed test inputs but refuses modified bytes and live credentials',()=>{
  const file='test/package-privacy.test.cts',bytes=fs.readFileSync(path.join(__dirname,'..',file));
  assert.doesNotThrow(()=>policy.assertClean(file,bytes));
  assert.throws(()=>policy.assertClean(file,Buffer.concat([bytes,Buffer.from('\n// changed') ])),/fixture changed/);
  const code='const apiKey = '+JSON.stringify('unreviewed-live-value')+';';
  assert.throws(()=>policy.assertClean('src/runtime/platform/settings-repository.cts',Buffer.from(code)),/credential-literal/);
  for(const file of ['.git/config','output/state.json','secrets/key.pem','test/credentials.json','node_modules/a.js','docs/new-session-handoff.md'])assert.equal(policy.included(file),false,file);
});
test('source paths named after backup and multi-chat retain full content scanning',()=>{
  const backup='src/renderer/shared/locales/backup/en.ts',chat='test/platform/multi-chat.test.cts';
  for(const file of [backup,chat]){
    assert.equal(policy.included(file),true,file);
    assert.doesNotThrow(()=>policy.assertClean(file,fs.readFileSync(path.join(__dirname,'..',file))));
    assert.throws(()=>policy.assertClean(file,Buffer.from('const apiKey = '+JSON.stringify('unreviewed-live-value')+';')),/credential-literal/);
  }
  for(const file of ['src/renderer/shared/locales/backup/private.json','test/platform/multi-chat-workspace.json'])assert.equal(policy.included(file),false,file);
});
test('source ZIP verification rejects unlisted private files before publication',async t=>{
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'source-zip-test-'));
  t.after(()=>{const resolved=fs.realpathSync(temporary);assert.equal(path.dirname(resolved).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());fs.rmSync(resolved,{recursive:true,force:true});});
  const file=path.join(temporary,'private.zip'),zip=new(require('yazl').ZipFile)();
  zip.addBuffer(Buffer.from('{}'),'source/output/personal.json');zip.end();
  await new Promise((resolve,reject)=>{const stream=fs.createWriteStream(file);stream.on('finish',resolve);stream.on('error',reject);zip.outputStream.on('error',reject);zip.outputStream.pipe(stream);});
  await assert.rejects(require('../tools/package-source.cts').verify(file),/Non-public source path/);
});
test('source ZIP verifies with a complete manifest and excludes the local artwork', async (t) => {
  const { createHash } = require('node:crypto');
  const { verify } = require('../tools/package-source.cts');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'source-artwork-'));
  t.after(() => {
    const resolved = fs.realpathSync(temporary);
    assert.equal(path.dirname(resolved).toLowerCase(), fs.realpathSync(os.tmpdir()).toLowerCase());
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const required = [
    'package.json', 'bun.lock', 'tsconfig.sidecar.json', 'tsconfig.shared.json', 'tsconfig.runtime.json', 'src/runtime/desktop.cts',
    'tools/runtime-sources.json', 'tools/build-mygo.ts', 'docs/contributing/README.md',
  ];
  async function archive(name, paths) {
    const file = path.join(temporary, name);
    const zip = new (require('yazl').ZipFile)();
    const files = {};
    for (const entry of paths) {
      const bytes = entry === 'test/package-privacy.test.cts' ? fs.readFileSync(path.join(__dirname, 'package-privacy.test.cts')) : Buffer.from('{}');
      zip.addBuffer(bytes, 'source/' + entry);
      files[entry] = { sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
    }
    const manifest = Buffer.from(JSON.stringify({ format: 'desktop-pet-public-source-v1', files }));
    zip.addBuffer(manifest, 'source/SOURCE-MANIFEST.json');
    zip.end();
    await require('node:stream/promises').pipeline(zip.outputStream, fs.createWriteStream(file));
    return file;
  }
  assert.equal((await verify(await archive('source.zip', required))).ok, true);
  const legacy = [...required.slice(0, -1), 'docs/source-sharing.md', 'docs/mygo-release.md'];
  assert.equal((await verify(await archive('legacy.zip', legacy))).ok, true);
  await assert.rejects(verify(await archive('missing-guide.zip', required.slice(0, -1))), /Missing source entry/);
  assert.equal((await verify(await archive('reviewed.zip', [...required, 'test/package-privacy.test.cts']))).reviewedSyntheticFixtures, 1);
  await assert.rejects(verify(await archive('with-artwork.zip', [...required, '示例角色图包/fixture.png'])),
    /Non-public source path/);
});
test('runtime CommonJS is generated for the app and TypeScript is delivered with source',()=>{
  const app=require('../tools/package-privacy.cts'),modules=require('../tools/runtime-sources.json');
  for(const [output,input] of Object.entries(modules)){
    assert.match(output,/^dist\/runtime\//);
    const legacy='src/'+output.slice('dist/runtime/'.length);
    assert.equal(policy.included(input),true,input);
    assert.equal(policy.included(output),false,output);
    assert.equal(policy.included(legacy),false,legacy);
    assert.equal(app.included(input),false,input);
    assert.equal(app.included(output,{currentRuntime:true}),true,output);
    assert.equal(app.included(legacy,{currentRuntime:true}),false,legacy);
    assert.equal(app.included(legacy),true,legacy);
  }
  assert.equal(app.included('src/unreviewed-runtime.cjs',{currentRuntime:true}),false);
  assert.equal(app.included('dist/runtime/unreviewed-runtime.cjs'),false);
  assert.equal(app.included('src/shared-chat/preload.cjs'),true);
});
