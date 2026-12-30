const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs'), crypto = require('node:crypto');
const C = require('../../dist/runtime/platform/package-contract.cjs');
const Author = require('../../dist/runtime/platform/package-author.cjs');
const Archive = require('../../dist/runtime/platform/package-archive.cjs');
const {solve} = require('../../dist/runtime/platform/package-dependencies.cjs');
function fixture(t) { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-package-test-')); t.after(() => { const resolved = path.resolve(root); assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep)); fs.rmSync(resolved, {recursive: true, force: true}); }); return root; }
function manifest(id = 'test.role', version = '1.0.0', dependencies = []) { return {packageType: 'character', packageId: id, publisherId: 'test.author', version, name: '测试角色', host: '>=0.3.0-0 <0.4.0', license: 'MIT', contentKind: 'character', contentManifest: 'payload/character-pack.json', dependencies}; }
function candidate(m, hash = 'a'.repeat(64)) { return {manifest: m, contentHash: hash}; }
test('Desket development and 0.2.x versions accept their own range and the preceding package host contract', () => {
  const legacy = manifest();
  for (const hostVersion of ['0.1.0-dev', '0.1.4-dev-1234abc', '0.2.0-beta', '0.2.0-beta-1234abc', '0.2.0']) {
    assert.doesNotThrow(() => C.compatible(legacy, { hostVersion }));
    assert.doesNotThrow(() => C.compatible({ ...legacy, host: hostVersion }, { hostVersion }));
    assert.throws(() => C.compatible({ ...legacy, host: '>=1.0.0' }, { hostVersion }), /pkg-host-incompatible/);
  }
  assert.throws(() => C.compatible(legacy, { hostVersion: '0.1.0' }), /pkg-host-incompatible/);
});
test('indexed copies complete short writes and reject stalled or denied output without losing the source',async t=>{
 const root=fixture(t),P=require('../../dist/runtime/platform/package-files.cjs'),source=path.join(root,'source'),bytes=Buffer.alloc(257,123);fs.mkdirSync(source);fs.writeFileSync(path.join(source,'file.bin'),bytes);const index=await P.inventory(source),dest=path.join(root,'short');
 await P.copyIndexed(source,dest,index,{write:(fd,b,offset,length)=>fs.writeSync(fd,b,offset,Math.min(3,length))});assert.deepEqual(fs.readFileSync(path.join(dest,'file.bin')),bytes);
 await assert.rejects(P.copyIndexed(source,path.join(root,'stalled'),index,{write:()=>0}),/pkg-io-write/);await assert.rejects(P.copyIndexed(source,path.join(root,'denied'),index,{write:()=>{throw Object.assign(Error('owned write denial'),{code:'EACCES'});}}),/owned write denial/);assert.deepEqual(fs.readFileSync(path.join(source,'file.bin')),bytes);
});
const dep = (id, range = '*', optional = false) => ({packageType: 'character', packageId: id, range, optional});
test('rejects pre-v4 archives at the archive metadata boundary', () => {
  for (const version of [2, 3]) {
    const manifest = C.bytes({packageFormatVersion: version});
    assert.throws(() => Archive.decode({'manifest.json': manifest}), /pkg-format-unsupported/);
  }
});
test('atomic metadata write cleans its own failed temporary file and preserves the previous value',t=>{
 const root=fixture(t),P=require('../../dist/runtime/platform/package-files.cjs'),file=path.join(root,'grants.json');fs.writeFileSync(file,'previous');
 const io=P.fs,write=io.writeFileSync,sync=io.fsyncSync,random=crypto.randomUUID;
 try{
  io.writeFileSync=(target,...args)=>{if(typeof target==='number'){write.call(io,target,'partial');throw Error('injected write failure');}return write.call(io,target,...args);};
  assert.throws(()=>P.atomic(file,'replacement'),/injected write failure/);io.writeFileSync=write;assert.equal(fs.readFileSync(file,'utf8'),'previous');assert.deepEqual(fs.readdirSync(root),['grants.json']);
  io.fsyncSync=()=>{throw Error('injected sync failure');};assert.throws(()=>P.atomic(file,'replacement'),/injected sync failure/);io.fsyncSync=sync;assert.equal(fs.readFileSync(file,'utf8'),'previous');assert.deepEqual(fs.readdirSync(root),['grants.json']);
  const collision=file+'.tmp-owned-collision';fs.writeFileSync(collision,'other writer');crypto.randomUUID=()=> 'owned-collision';assert.throws(()=>P.atomic(file,'replacement'));assert.equal(fs.readFileSync(collision,'utf8'),'other writer');assert.equal(fs.readFileSync(file,'utf8'),'previous');
 }finally{io.writeFileSync=write;io.fsyncSync=sync;crypto.randomUUID=random;}
 P.atomic(file,'replacement');assert.equal(fs.readFileSync(file,'utf8'),'replacement');
});
test('paths, strict JSON, type contracts and index reject ambiguous input', () => {
  for (const file of ['payload/../x', 'payload/CON.txt', 'payload/ok:stream', 'payload/x\\y', 'payload/a. ', '/etc/file', 'payload/\u0065\u0301.png']) assert.throws(() => C.relative(file));
  assert.equal(C.relative('payload/中文 空格.png'), 'payload/中文 空格.png');
  assert.throws(() => C.parse(Buffer.from('{"x":1,"\\u0078":2}')), /pkg-invalid-json/);
  assert.throws(() => C.index([{path:'payload/A',bytes:1,sha256:'a'.repeat(64)},{path:'payload/a',bytes:1,sha256:'a'.repeat(64)}], 'character'), /pkg-duplicate/);
  assert.throws(() => C.index([{path:'payload/a',bytes:1,sha256:'a'.repeat(64)},{path:'payload/a/b',bytes:1,sha256:'a'.repeat(64)}], 'character'), /pkg-path-conflict/);
});
test('real ZIP roundtrip is reproducible, independently checked and extractable', async t => {
  const root = fixture(t), source = path.join(root, 'source'); fs.mkdirSync(source); fs.writeFileSync(path.join(source, 'character-pack.json'), '{"name":"离线样包"}');
  const a = path.join(root, 'a.petpkg'), b = path.join(root, 'b.petpkg');
  const first = await Author.pack({source, manifest: manifest(), output: a});
  await Author.pack({source, manifest: manifest(), output: b}); assert.deepEqual(fs.readFileSync(a), fs.readFileSync(b));
  const checked = await Archive.verify(a); assert.equal(checked.archiveHash, first.archiveHash); assert.equal(checked.trust.status, 'local-unsigned');
  assert.equal(checked.manifest.packageFormatVersion, 4);
  const dest = path.join(root, 'unpacked'); await Archive.extract(a, dest); assert.equal(fs.readFileSync(path.join(dest, 'payload/character-pack.json'), 'utf8'), '{"name":"离线样包"}');
  await assert.rejects(Archive.extract(a, dest), /pkg-stage-exists/);
  await assert.rejects(Author.pack({source, manifest: manifest(), output: a}), /pkg-output-exists/);
});
test('signed plugin verifies trusted publisher and rejects unknown keys and tampering', async t => {
  const root = fixture(t), source = path.join(root, 'plugin'); fs.mkdirSync(source); fs.writeFileSync(path.join(source, 'main.js'), 'export const value = 1;');
  const pair = crypto.generateKeyPairSync('ed25519'), m = {packageType:'function-plugin',packageId:'test.plugin',publisherId:'test.author',version:'1.0.0',name:'离线插件',license:'MIT',host:'*',sdk:'^0.1.0',contentKind:'plugin',entrypoint:'payload/main.js',permissions:[],dependencies:[],data:{readMin:1,readMax:1,write:1}};
  await assert.rejects(Author.pack({source,manifest:m,output:path.join(root,'unsigned.petpkg')}),/pkg-plugin-signature-required/);
  const output = path.join(root,'plugin.petpkg'); await Author.pack({source,manifest:m,output,signing:{keyId:'test.key',privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})}});
  await assert.rejects(Archive.verify(output),/pkg-untrusted-publisher/);
  const trustedKeys = new Map([['test.key',{publisherId:'test.author',publicKey:pair.publicKey}]]), v = await Archive.verify(output,{trustedKeys});
  assert.equal(v.trust.status,'trusted'); v.raw['files.json'] = Buffer.from('[]'); assert.throws(()=>C.metadata(v.raw,{trustedKeys}));
  await assert.rejects(Archive.verify(output,{trustedKeys,revokedKeyIds:new Set(['test.key'])}),/pkg-untrusted-publisher/);
});
test('signed previews verify the actual key and require approval before persisting trust', async t => {
  const root = fixture(t);
  const source = path.join(root, 'source');
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'character-pack.json'), '{}');
  const pair = crypto.generateKeyPairSync('ed25519');
  const output = path.join(root, 'signed.petpkg');
  const keyId = 'test.signer';
  const signing = {keyId, privateKey: pair.privateKey.export({format:'pem', type:'pkcs8'})};
  await Author.pack({source, manifest: manifest(), output, signing});
  const {PackageRegistry} = require('../../dist/runtime/platform/package-registry.cjs');
  const {PackagePluginHost} = require('../../dist/runtime/platform/package-plugin-host.cjs');
  const registry = new PackageRegistry(root, {hostVersion: '0.3.0-preview.8'});
  const host = new PackagePluginHost(registry);
  t.after(() => host.close());
  const plan = await registry.preview([output], new Map());
  const {trust} = plan.packages[0];
  assert.equal(trust.status, 'signed');
  assert.equal(trust.fingerprint, C.digest(pair.publicKey.export({type:'spki', format:'der'})));
  assert.equal(registry.options.trustedKeys.size, 0);
  await assert.rejects(registry.install(plan.token), /pkg-review-required/);
  const {token} = await registry.preview([output], new Map());
  const {approval} = registry.requestApproval(token);
  await registry.install(token, approval, keys => host.acceptPublishers(keys));
  await registry.verifyObject(registry.state.records[0]);
  const verified = await Archive.verify(output, registry.options);
  assert.equal(verified.trust.status, 'trusted');
  const sig = C.parse(verified.raw['signature.json']);
  delete sig.publicKey;
  verified.raw['signature.json'] = C.bytes(sig);
  assert.equal(C.metadata(verified.raw, {reviewKeys:new Map()}).trust.status, 'missing-key');
  assert.equal(C.metadata(verified.raw, registry.options).trust.status, 'trusted');
  sig.signature = Buffer.alloc(64).toString('base64');
  verified.raw['signature.json'] = C.bytes(sig);
  assert.throws(() => C.metadata(verified.raw, registry.options), /pkg-signature/);
  await host.revokePublisher(keyId);
  await assert.rejects(registry.preview([output], new Map()), /pkg-untrusted-publisher/);
});

test('a signed publisher directory checks root, revision and expiration', () => {
  const {publisherDirectory} = require('../../dist/runtime/platform/package-publishers.cjs');
  const pair = crypto.generateKeyPairSync('ed25519');
  const publicKey = pair.publicKey.export({type:'spki', format:'pem'});
  const data = {format:'desket-publisher-directory', version:1, revision:2, expiresAt:Date.now()+60000,
    keys:[{publisherId:'test.author', keyId:'test.key', publicKey, scopes:['content']}], revoked:['test.old']};
  const payload = C.bytes(data);
  const signature = crypto.sign(null, payload, pair.privateKey).toString('base64');
  const source = {roots:new Map([['test.root', publicKey]]), minimumRevision:2, read:() => ({keyId:'test.root', payload, signature})};
  const result = publisherDirectory(source);
  assert.deepEqual(result.trustedKeys.get('test.key').scopes, ['content']);
  assert.ok(result.revokedKeyIds.has('test.old'));
  assert.throws(() => publisherDirectory({...source, minimumRevision:3}));
  assert.throws(() => publisherDirectory({...source, roots:new Map()}));
  payload[0] ^= 1;
  assert.throws(() => publisherDirectory(source));
});

test('author rejects private user data and executable content in pure content packs', async t => {
  const root=fixture(t),source=path.join(root,'source');fs.mkdirSync(source);fs.writeFileSync(path.join(source,'character-pack.json'),'{}');fs.writeFileSync(path.join(source,'state.json'),'{}');
  await assert.rejects(Author.plan({source,manifest:manifest()}),/pkg-private-file/);fs.unlinkSync(path.join(source,'state.json'));fs.writeFileSync(path.join(source,'main.js'),'void 0;');
  await assert.rejects(Author.plan({source,manifest:manifest()}),/pkg-content-code/);
});
test('dependency solver backtracks across diamonds and is independent of candidate order',()=>{
  const candidates=[candidate(manifest('test.a','1.0.0',[dep('test.c','<2')])),candidate(manifest('test.b','1.0.0',[dep('test.c','>=1')])),candidate(manifest('test.c','2.0.0')),candidate(manifest('test.c','1.0.0'))];
  const input={roots:[dep('test.a'),dep('test.b')],candidates,hostVersion:'0.3.0-preview.8'},one=solve(input),two=solve({...input,candidates:[...candidates].reverse()});
  assert.deepEqual(one.locks,two.locks);assert.equal(one.locks.find(r=>r.packageId==='test.c').version,'1.0.0');
});
test('dependency solver reports missing, conflicting, cyclic, incompatible and prerelease-only solutions',()=>{
  const run=(roots,candidates)=>solve({roots,candidates,hostVersion:'0.3.0-preview.8'});
  assert.throws(()=>run([dep('test.missing')],[]),/pkg-dependency-missing/);
  assert.throws(()=>run([dep('test.a')],[candidate(manifest('test.a','1.0.0',[dep('test.b')])),candidate(manifest('test.b','1.0.0',[dep('test.a')]))]),/pkg-dependency-cycle/);
  assert.throws(()=>run([dep('test.a','<1')],[candidate(manifest('test.a'))]),/pkg-dependency-conflict/);
  assert.throws(()=>run([dep('test.a')],[candidate({...manifest('test.a'),host:'>=1.0.0'})]),/pkg-dependency-incompatible/);
  assert.throws(()=>run([dep('test.a')],[candidate(manifest('test.a','1.0.0-beta.1'))]));
  assert.equal(run([{...dep('test.a'),allowPrerelease:true}],[candidate(manifest('test.a','1.0.0-beta.1'))]).locks.length,1);
  assert.deepEqual(run([dep('test.optional','*',true)],[]).omitted,['character:test.optional']);
});
module.exports={fixture,manifest,candidate,dep};
test('optional omissions do not hide a later mandatory dependency',()=>{
 const a=candidate(manifest('test.a','1.0.0',[dep('test.b','*',true),dep('test.z')]));
 const z=candidate(manifest('test.z','1.0.0',[dep('test.b')]));
 assert.throws(()=>solve({roots:[dep('test.a')],candidates:[a,z],hostVersion:'0.3.0-preview.8'}),/pkg-dependency-missing/);
});
