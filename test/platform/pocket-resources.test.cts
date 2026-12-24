const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const factory = require('../../dist/runtime/platform/pocket-resources.cjs').createPocketResources;
function createPocketResources(options) {
  const resource = factory(options);
  return {...resource, handle:(route, input, enabled) => resource.handle(route, {categories:enabled, ...input}, enabled)};
}

test('resource inventory is scoped and plugins cannot be uploaded', async () => {
  const registry = {state:{records:[
    {manifest:{packageType:'character',packageId:'test.role',version:'1.0.0'},contentHash:'a'.repeat(64)},
    {manifest:{packageType:'function-plugin',packageId:'test.plugin',version:'1.0.0'},contentHash:'b'.repeat(64)},
  ]},load(){}};
  const resource = createPocketResources({packageService:{registry}});
  try {
    assert.equal((await resource.handle('resources',{op:'list',offset:0},['characters'])).item.id, 'test.role');
    const {revision}=await resource.handle('resources',{op:'list',offset:0},['characters']);
    const check={op:'list',offset:0,knownRevision:revision};
    assert.deepEqual(await resource.handle('resources',check,['characters']),{categories:['characters'],revision,unchanged:true});
    registry.state.records[0].contentHash='c'.repeat(64);
    assert.notEqual((await resource.handle('resources',check,['characters'])).revision,revision);
    assert.equal((await resource.handle('resources',{op:'list',offset:1},['characters'])).item, null);
    assert.equal((await resource.handle('resources',{op:'list',offset:0},['collections'])).item, null);
    assert.equal((await resource.handle('resources',{op:'list',offset:0,categories:['collections']},['characters','collections'])).item, null);
    await assert.rejects(resource.handle('resources',{op:'begin',type:'function-plugin',size:1},['characters','collections']));
    await assert.rejects(resource.handle('resources',{op:'begin',type:'character',size:513*1024*1024},['characters']));
    await assert.rejects(resource.handle('resources',{op:'begin',type:'character',size:1},['collections']));
  } finally { resource.stop(); }
});

async function characterTransfer(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pocket-resource-test-'));
  const {createApplicationData} = require('../../dist/runtime/platform/application-data.cjs');
  const create = name => {
    const data = path.join(root, name);
    return createApplicationData({root:data, hostVersion:'0.3.0-preview.8', empty:true,
      settings:{root:data,core:()=>({data:{groups:[],assets:[]},revision:'test'})}});
  };
  const first = create('first'), second = create('second');
  const sender = createPocketResources({packageService:first.packageService}), receiver = createPocketResources({packageService:second.packageService});
  t.after(async () => { sender.stop(); receiver.stop(); await first.packageService.close(); await second.packageService.close(); first.close(); second.close(); fs.rmSync(root,{recursive:true,force:true}); });
  const image = path.join(root,'image.png');
  fs.writeFileSync(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
  const source = path.join(root,'role');
  require('../../tools/create-character-pack.cts').createStaticPack({root:source,image,characterId:'test.companion',name:'测试伙伴'});
  await first.packageService.install((await first.packageService.preview([{folder:source}])).token);
  const enabled = ['characters'];
  const item = (await sender.handle('resources',{op:'list',offset:0},enabled)).item;
  return {sender, receiver, second, enabled, item};
}

test('object sync verifies v4 metadata, imports exact bytes and reuses installed blobs', async t => {
  const {sender, receiver, second, enabled, item} = await characterTransfer(t);
  const plan = await sender.handle('resources',{op:'plan',hash:item.hash},enabled);
  const prepare = hash => receiver.handle('resources',{...plan,op:'missing',hash},enabled);
  const localKey = require('node:crypto').createHash('sha256')
    .update(Buffer.from(plan.manifest,'base64')).update(Buffer.from(plan.files,'base64')).digest('hex');
  await assert.rejects(prepare(localKey), /资源包清单摘要不匹配/);
  const {id,missing} = await prepare(item.hash);
  const commit = id => receiver.handle('resources',{op:'commit-objects',id},enabled);
  assert.ok(missing.length > 0);
  await assert.rejects(commit(id), /仍有未完成/);
  for (const sha of missing) {
    const get = new Request('https://example.test/resources/object?hash='+item.hash+'&sha='+sha);
    const response = await sender.handleObject(get,enabled);
    assert.equal(response.status,200);
    const put = new Request('https://example.test/resources/object?id='+id+'&sha='+sha,{method:'PUT',body:response.body});
    assert.equal((await receiver.handleObject(put,enabled)).status,200);
  }
  assert.deepEqual(await commit(id),{added:1,pending:0});
  assert.equal(second.packageService.registry.state.records[0].contentHash,item.hash);
  assert.equal(second.packageService.library.view().items[0].characterId,'test.companion');
  const again = await prepare(item.hash);
  assert.deepEqual(again.missing,[]);
  assert.equal((await commit(again.id)).added,0);
});

test('a real installed character exports and imports through bounded chunks', async t => {
  const {sender, receiver, second, enabled, item} = await characterTransfer(t);
  const download = await sender.handle('resources',{op:'download',hash:item.hash},enabled);
  const upload = await receiver.handle('resources',{op:'begin',type:'character',size:download.size},enabled);
  for (let offset=0; offset<download.size; offset+=512*1024) {
    const {data} = await sender.handle('resources',{op:'read',id:download.id,offset},enabled);
    await receiver.handle('resources',{op:'write',id:upload.id,offset,data},enabled);
  }
  await sender.handle('resources',{op:'release',id:download.id},enabled);
  await receiver.handle('resources',{op:'finish',id:upload.id},enabled);
  const result = await receiver.handle('resources',{op:'commit'},enabled);
  assert.equal(result.added, 1);
  assert.equal(result.pending, 0);
  assert.equal(second.packageService.registry.state.records.length, 1);
  assert.equal(second.packageService.registry.state.records[0].contentHash,item.hash);
  assert.equal(second.packageService.library.view().items[0].characterId,'test.companion');
});

test('uploads enforce sequential bounded blocks and enabled categories', async () => {
  const resource = createPocketResources({packageService:{registry:{state:{records:[]},load(){}}}});
  try {
    const {id} = await resource.handle('resources',{op:'begin',type:'character',size:2},['characters']);
    await assert.rejects(resource.handle('resources',{op:'write',id,offset:1,data:'YQ=='},['characters']));
    await assert.rejects(resource.handle('resources',{op:'write',id,offset:0,data:'YQ=='},['collections']));
    assert.equal((await resource.handle('resources',{op:'write',id,offset:0,data:'YQ=='},['characters'])).written,1);
    await assert.rejects(resource.handle('resources',{op:'finish',id},['characters']));
  } finally { resource.stop(); }
});

test('binary streaming supports HTTP Range download resume and offset-based upload resume', async t => {
  const crypto = require('node:crypto');
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pocket-stream-test-'));
  const {createApplicationData} = require('../../dist/runtime/platform/application-data.cjs');
  const {SettingsRepository} = require('../../dist/runtime/platform/settings-repository.cjs');
  const {createPocketSync} = require('../../dist/runtime/platform/pocket-sync.cjs');
  const create = name => {
    const data = path.join(root, name);
    return createApplicationData({root:data, hostVersion:'0.3.0-preview.8', empty:true,
      settings:{root:data,core:()=>({data:{groups:[],assets:[]},revision:'test'})}});
  };
  const first = create('first'), second = create('second');
  const wrapHook = (pkgService) => {
    let instance;
    return {
      handle(...args) { instance ??= createPocketResources({packageService: pkgService}); return instance.handle(...args); },
      handleObject(...args) { instance ??= createPocketResources({packageService: pkgService}); return instance.handleObject(...args); },
      handleFile(...args) { instance ??= createPocketResources({packageService: pkgService}); return instance.handleFile(...args); },
      stop() { instance?.stop(); instance = undefined; },
    };
  };
  const senderHook = wrapHook(first.packageService);
  const receiverHook = wrapHook(second.packageService);
  const syncRoot = path.join(root, 'sync');
  fs.mkdirSync(syncRoot, {recursive:true});
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: v => Buffer.from('sealed:' + v),
    decryptString: v => v.toString().slice(7),
  };
  const repo = new SettingsRepository(syncRoot, {library:{view:()=>({items:[]})}, safeStorage});
  const syncSender = createPocketSync(repo, () => {}, {addresses:()=>['127.0.0.1'], local:ip=>ip.startsWith('127.0.0.'), port:0}, {resources:senderHook});
  const syncRoot2 = path.join(root, 'sync2');
  fs.mkdirSync(syncRoot2, {recursive:true});
  const repo2 = new SettingsRepository(syncRoot2, {library:{view:()=>({items:[]})}, safeStorage});
  const syncReceiver = createPocketSync(repo2, () => {}, {addresses:()=>['127.0.0.1'], local:ip=>ip.startsWith('127.0.0.'), port:0}, {resources:receiverHook});

  t.after(async () => {
    await syncSender.command('pocket-stop', {});
    await syncReceiver.command('pocket-stop', {});
    senderHook.stop(); receiverHook.stop();
    await first.packageService.close(); await second.packageService.close();
    first.close(); second.close();
    fs.rmSync(root, {recursive:true, force:true});
  });

  const image = path.join(root, 'image.png');
  fs.writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64'));
  const source = path.join(root, 'role');
  require('../../tools/create-character-pack.cts').createStaticPack({root:source, image, characterId:'test.stream', name:'流式伙伴'});
  await first.packageService.install((await first.packageService.preview([{folder:source}])).token);

  const insecureFetch = (url, init) => fetch(url, { ...init, tls: { rejectUnauthorized: false } } as RequestInit);

  async function pairSync(sync) {
    await sync.command('pocket-start', {address:'127.0.0.1'});
    const st = await sync.command('pocket-status', {});
    const code = st.invite.split('#')[1].split('.')[1];
    const r = await insecureFetch(`https://${st.address}:${st.port}/desket/v1/pair`, {
      method:'POST', headers:{authorization:`Bearer ${code}`, 'content-type':'application/json'}, body:'{}',
    });
    const token = (await r.json()).token;
    await sync.command('pocket-options', {scopes:['characters'], automatic:true});
    return {state: await sync.command('pocket-status', {}), token};
  }

  const s1 = await pairSync(syncSender);
  const s2 = await pairSync(syncReceiver);
  const postJson = async (s, body) => {
    const r = await insecureFetch(`https://${s.state.address}:${s.state.port}/desket/v1/resources`, {
      method:'POST', headers:{authorization:`Bearer ${s.token}`, 'content-type':'application/json'},
      body:JSON.stringify({categories:['characters'], ...body}),
    });
    assert.equal(r.status, 200);
    return r.json();
  };

  // 1. Resumable download reuse + HTTP Range 206 + If-Range
  const listed = await postJson(s1, {op:'list', offset:0});
  const dl1 = await postJson(s1, {op:'download', hash:listed.item.hash});
  assert.equal(dl1.stream, true);
  assert.match(dl1.archiveSha256, /^[a-f0-9]{64}$/);
  const dlReuse = await postJson(s1, {op:'download', hash:listed.item.hash});
  assert.equal(dlReuse.id, dl1.id);
  assert.equal(dlReuse.archiveSha256, dl1.archiveSha256);

  const split = Math.floor(dl1.size / 2);
  const part1Resp = await insecureFetch(`https://${s1.state.address}:${s1.state.port}/desket/v1/resources/file?id=${dl1.id}`, {
    method:'GET', headers:{authorization:`Bearer ${s1.token}`, range:`bytes=0-${split - 1}`},
  });
  assert.equal(part1Resp.status, 206);
  assert.equal(part1Resp.headers.get('accept-ranges'), 'bytes');
  assert.equal(part1Resp.headers.get('etag'), `"${dl1.archiveSha256}"`);
  const part1 = Buffer.from(await part1Resp.arrayBuffer());
  assert.equal(part1.length, split);

  const part2Resp = await insecureFetch(`https://${s1.state.address}:${s1.state.port}/desket/v1/resources/file?id=${dl1.id}`, {
    method:'GET', headers:{authorization:`Bearer ${s1.token}`, range:`bytes=${split}-`, 'if-range':`"${dl1.archiveSha256}"`},
  });
  assert.equal(part2Resp.status, 206);
  const part2 = Buffer.from(await part2Resp.arrayBuffer());
  const fullArchive = Buffer.concat([part1, part2]);
  assert.equal(fullArchive.length, dl1.size);
  assert.equal(crypto.createHash('sha256').update(fullArchive).digest('hex'), dl1.archiveSha256);

  // If-Range mismatch falls back to full 200 OK
  const mismatchResp = await insecureFetch(`https://${s1.state.address}:${s1.state.port}/desket/v1/resources/file?id=${dl1.id}`, {
    method:'GET', headers:{authorization:`Bearer ${s1.token}`, range:`bytes=${split}-`, 'if-range':'"0000"'},
  });
  assert.equal(mismatchResp.status, 200);
  assert.equal((await mismatchResp.arrayBuffer()).byteLength, dl1.size);
  await postJson(s1, {op:'release', id:dl1.id});

  // 2. Resumable binary PUT upload with X-Upload-Offset + begin(sha256) resume
  const up1 = await postJson(s2, {op:'begin', type:'character', size:fullArchive.length, sha256:dl1.archiveSha256});
  assert.equal(up1.written, 0);
  assert.equal(up1.stream, true);

  const put1 = await insecureFetch(`https://${s2.state.address}:${s2.state.port}/desket/v1/resources/file?id=${up1.id}`, {
    method:'PUT',
    headers:{authorization:`Bearer ${s2.token}`, 'content-type':'application/octet-stream', 'x-upload-offset':'0'},
    body:fullArchive.subarray(0, split),
  });
  assert.equal(put1.status, 200);
  assert.deepEqual(await put1.json(), {written:split, size:fullArchive.length, complete:false});

  // Re-calling begin with same sha256 returns the existing transfer and exact written offset!
  const upResumed = await postJson(s2, {op:'begin', type:'character', size:fullArchive.length, sha256:dl1.archiveSha256});
  assert.equal(upResumed.id, up1.id);
  assert.equal(upResumed.written, split);

  // Wrong offset returns 409 Conflict with current server written offset
  const badOffset = await insecureFetch(`https://${s2.state.address}:${s2.state.port}/desket/v1/resources/file?id=${up1.id}`, {
    method:'PUT',
    headers:{authorization:`Bearer ${s2.token}`, 'content-type':'application/octet-stream', 'x-upload-offset':'0'},
    body:fullArchive.subarray(0, 10),
  });
  assert.equal(badOffset.status, 409);
  assert.equal((await badOffset.json()).written, split);

  // Resume second half from exact offset
  const put2 = await insecureFetch(`https://${s2.state.address}:${s2.state.port}/desket/v1/resources/file?id=${up1.id}`, {
    method:'PUT',
    headers:{authorization:`Bearer ${s2.token}`, 'content-type':'application/octet-stream', 'x-upload-offset':String(split)},
    body:fullArchive.subarray(split),
  });
  assert.equal(put2.status, 200);
  assert.deepEqual(await put2.json(), {written:fullArchive.length, size:fullArchive.length, complete:true});

  await postJson(s2, {op:'finish', id:up1.id});
  const committed = await postJson(s2, {op:'commit'});
  assert.equal(committed.added, 1);
  assert.equal(committed.pending, 0);
  assert.equal(second.packageService.registry.state.records[0].contentHash, listed.item.hash);

  const extra = path.join(root, 'extra');
  require('../../tools/create-character-pack.cts').createStaticPack({root:extra, image, characterId:'test.extra', name:'另一位伙伴'});
  await first.packageService.install((await first.packageService.preview([{folder:extra}])).token);
  const invite = (await syncSender.command('pocket-invite', {})).invite;
  await syncReceiver.command('pocket-connect', {invite});
  const options = {scopes:['characters'],automatic:true};
  await syncSender.command('pocket-options',options);
  await syncReceiver.command('pocket-options',options);
  for (let i = 0; i < 60 && second.packageService.registry.state.records.length < 2; i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(second.packageService.registry.state.records.length, 2, (await syncReceiver.command('pocket-status',{})).message);
  const back = path.join(root, 'back');
  require('../../tools/create-character-pack.cts').createStaticPack({root:back, image, characterId:'test.back', name:'回传伙伴'});
  await second.packageService.install((await second.packageService.preview([{folder:back}])).token);
  syncReceiver.changed('characters');
  for (let i = 0; i < 60 && first.packageService.registry.state.records.length < 3; i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(first.packageService.registry.state.records.length, 3, (await syncReceiver.command('pocket-status',{})).message);
});
