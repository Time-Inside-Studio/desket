const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../../tools/manage-packages.cts');
const Files = require('../../dist/runtime/platform/package-files.cjs');
const image = path.resolve(__dirname, '../../docs/package-examples/character/payload/body.png');

function workspace(context) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desket-package-cli-'));
  context.after(() => Files.removeOwned(path.dirname(root), root));
  return root;
}

test('author CLI creates, packs, verifies and reopens a static character with an independent collection', async context => {
  const root = workspace(context);
  const directory = path.join(root, '角色 工程');
  const args = ['init-character', `--directory=${directory}`, '--name=米拉', '--id=example.mira',
    '--publisher-id=example.studio', '--collection=example.harbor', `--image=${image}`];
  const draft = await run(args);
  await assert.rejects(run(args), { code: 'pkg-output-exists' });
  const project = `--project=${draft.project}`;
  const checked = await run(['check', project]);
  assert.equal(checked.content.collectionId, 'example.harbor');
  assert.ok(checked.content.states[0].optionalMissing.includes('eyes-blink'));
  const output = path.join(root, 'mira.petpkg');
  const published = await run(['pack', project, `--output=${output}`]);
  await assert.rejects(run(['pack', project, `--output=${output}`]), { code: 'pkg-output-exists' });
  const archive = `--archive=${output}`;
  const verified = await run(['verify', archive]);
  assert.equal(published.archiveHash, verified.archiveHash);
  assert.equal(published.contentHash, verified.contentHash);
  assert.equal(verified.manifest.publisherId, 'example.studio');
  assert.equal(fs.readFileSync(output + '.sha256', 'utf8'), verified.archiveHash + '  mira.petpkg\n');
  const reopened = await run(['unpack', archive, `--directory=${path.join(root, 'edit')}`]);
  const author = JSON.parse(fs.readFileSync(reopened.project, 'utf8'));
  assert.equal(author.manifest.fileIndex, undefined);
  author.manifest.version = '1.0.1';
  fs.writeFileSync(reopened.project, JSON.stringify(author), 'utf8');
  const revised = `--project=${reopened.project}`;
  await assert.rejects(run(['check', revised]), { code: 'pkg-content-identity' });
  const next = path.join(root, 'next.petpkg');
  await assert.rejects(run(['pack', revised, `--output=${next}`]), { code: 'pkg-content-identity' });
  assert.equal(fs.existsSync(next), false);
  const inside = path.join(root, 'edit/payload/character-pack.json');
  const role = JSON.parse(fs.readFileSync(inside, 'utf8'));
  role.packageVersion = author.manifest.version;
  fs.writeFileSync(inside, JSON.stringify(role), 'utf8');
  assert.equal((await run(['pack', revised, `--output=${next}`])).version, '1.0.1');
});

test('author CLI signs with an encrypted PKCS#8 key and a separate unlock file', async context => {
  const root = workspace(context);
  const directory = path.join(root, '加密签名工程');
  const draft = await run(['init-character', `--directory=${directory}`, '--name=加密示例', '--id=example.encrypted',
    '--publisher-id=example.encrypted', `--image=${image}`]);
  const pair = require('node:crypto').generateKeyPairSync('ed25519');
  const passphrase = require('node:crypto').randomBytes(32).toString('base64');
  const privateFile = path.join(root, 'publisher.encrypted.pem');
  const unlockFile = path.join(root, 'publisher.unlock');
  const publicFile = path.join(root, 'publisher.json');
  fs.writeFileSync(privateFile, pair.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }));
  fs.writeFileSync(unlockFile, passphrase, 'ascii');
  fs.writeFileSync(publicFile, JSON.stringify({ publisherId: 'example.encrypted', keyId: 'example.encrypted.2026',
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }));
  const output = path.join(root, 'encrypted.petpkg');
  const pack = ['pack', '--project=' + draft.project, '--key=' + privateFile, '--key-id=example.encrypted.2026'];
  const result = await run([...pack, '--output=' + output, '--key-unlock=' + unlockFile]);
  const verified = await run(['verify', '--archive=' + output, '--publisher=' + publicFile]);
  assert.equal(result.archiveHash, verified.archiveHash);
  assert.equal(verified.trust.status, 'trusted');
  const rejected = path.join(root, 'rejected.petpkg');
  const attempt = [...pack, '--output=' + rejected];
  await assert.rejects(run(attempt), { code: 'pkg-signing' });
  await assert.rejects(run([...attempt, '--key-unlock=' + path.join(root, 'missing.unlock')]), { code: 'pkg-signing' });
  fs.writeFileSync(unlockFile, 'wrong', 'ascii');
  await assert.rejects(run([...attempt, '--key-unlock=' + unlockFile]), { code: 'pkg-signing' });
  const inside = path.join(directory, 'payload', 'secret.bin');
  fs.writeFileSync(inside, passphrase, 'ascii');
  await assert.rejects(run([...attempt, '--key-unlock=' + inside]), { code: 'pkg-signing-inside-payload' });
  await assert.rejects(run(['pack', '--project=' + draft.project, '--output=' + rejected,
    '--key-unlock=' + unlockFile]), { code: 'pkg-cli-arguments' });
  assert.equal(fs.existsSync(rejected), false);
  assert.equal(fs.existsSync(rejected + '.sha256'), false);
});

test('optional pose avatarCrop survives packaging and rejects invalid normalized rectangles', async context => {
  const root = workspace(context);
  const directory = path.join(root, 'actor');
  const draft = await run(['init-character', '--id=example.actor', '--name=示例', '--directory=' + directory, '--image=' + image]);
  const project = '--project=' + draft.project;
  const file = path.join(directory, 'payload/appearance.json');
  const art = JSON.parse(fs.readFileSync(file, 'utf8'));
  const crop = { x: 0.25, y: 0.05, width: 0.5, height: 0.25 };
  for (const invalid of [null, [], { ...crop, width: 0 }, { ...crop, height: -1 }, { ...crop, x: 0.6 },
    { ...crop, y: 0.9 }, { ...crop, x: false }, { ...crop, y: '0' }, { ...crop, top: 0 }, { ...crop, y: undefined }]) {
    art.composition.poses.standing.avatarCrop = invalid;
    fs.writeFileSync(file, JSON.stringify(art));
    await assert.rejects(run(['check', project]), /avatarCrop/);
  }
  art.composition.poses.standing.avatarCrop = crop;
  fs.writeFileSync(file, JSON.stringify(art));
  await run(['check', project]);
  const output = path.join(root, 'actor.petpkg');
  await run(['pack', project, '--output=' + output]);
  await run(['verify', '--archive=' + output]);
  await run(['unpack', '--archive=' + output, '--directory=' + path.join(root, 'edit')]);
  const reopened = JSON.parse(fs.readFileSync(path.join(root, 'edit/payload/appearance.json'), 'utf8'));
  assert.deepEqual(reopened.composition.poses.standing.avatarCrop, crop);
});

test('author handoff copies the local guide and CLI prefix supplied by the host', async () => {
  const { createPackageController } = require('../../dist/runtime/platform/package-controller.cjs');
  const guide = await run(['guide']);
  assert.ok(fs.statSync(guide.skill).isFile());
  assert.ok(guide.prompt.includes(guide.skill));
  assert.ok(guide.prompt.includes(JSON.stringify(guide.cli)));
  let clipboard = '';
  const controller = createPackageController({ copyText: value => { clipboard = value; } });
  assert.deepEqual(await controller('copy-author-guide', { text: 'other' }), { ok: true });
  assert.equal(clipboard, guide.prompt);
});

test('author checks character membership and story disclosure against a separate collection project', async context => {
  const root = workspace(context);
  const actor = path.join(root, '角色 工程');
  const group = path.join(root, '集合 工程');
  const character = await run(['init-character', '--id=spring.koharu', '--name=小春', '--collection=spring.album',
    '--image=' + image, '--directory=' + actor]);
  const collection = await run(['init-collection', '--id=spring.album', '--name=春日相册', '--members=spring.koharu', '--directory=' + group]);
  const pair = ['check-pair', '--character=' + character.project, '--collection=' + collection.project];
  const file = path.join(group, 'payload/collection.json');
  const daily = JSON.parse(fs.readFileSync(file, 'utf8'));
  daily.entrypoints.worldbook = 'payload/lore.json';
  fs.writeFileSync(file, JSON.stringify(daily), 'utf8');
  fs.writeFileSync(path.join(group, 'payload/lore.json'), JSON.stringify({ collectionId: daily.collectionId,
    entries: [{ id: 'studio', title: '摄影社', content: '摄影社在南楼。', scope: '共同背景', tier: 'keyword', keywords: ['摄影社'] }],
  }), 'utf8');
  const checked = await run(pair);
  assert.equal(checked.story, false);
  assert.equal(checked.worldbookEntries, 1);
  const examples = path.resolve(__dirname, '../../docs/story-examples/romance-branches');
  const link = (directory, file, entry, resource) => {
    const target = path.join(directory, 'payload', file);
    const data = JSON.parse(fs.readFileSync(target, 'utf8'));
    data.entrypoints[entry] = resource;
    fs.copyFileSync(path.join(examples, path.basename(resource)), path.join(directory, 'payload', path.basename(resource)));
    fs.writeFileSync(target, JSON.stringify(data), 'utf8');
  };
  link(actor, 'character-pack.json', 'storyStates', 'story-states.json');
  await assert.rejects(run(pair), { code: 'pkg-entrypoint-missing' });
  link(group, 'collection.json', 'timeline', 'payload/timeline.json');
  assert.ok((await run(pair)).choices.some(row => row.id === 'rain' && row.related));
  assert.deepEqual((await run([...pair, '--node=rain', '--query=礼物'])).entryIds, ['blue-strap']);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.members[0].entityId = 'spring.other';
  fs.writeFileSync(file, JSON.stringify(manifest), 'utf8');
  await assert.rejects(run(pair), { code: 'pkg-content-identity' });
});

test('artwork presets preserve author files and bind duplicate images before signing', async context => {
  const root = workspace(context);
  const directory = path.join(root, 'original');
  const artwork = path.resolve(__dirname, '../../assets/icon.png');
  const draft = await run(['init-character', `--directory=${directory}`, '--id=example.art', '--name=米拉', `--image=${artwork}`]);
  const project = `--project=${draft.project}`;
  const source = path.join(directory, 'payload');
  const appearance = path.join(source, 'appearance.json');
  const model = JSON.parse(fs.readFileSync(appearance, 'utf8'));
  model.composition.assets.alt = { ...model.composition.assets.body, file: 'copy.png', restricted: true, x: 5, label: 'copy.png' };
  model.composition.assets.eye = { ...model.composition.assets.body, file: 'eye.png', category: 'eyes', width: 1, height: 1 };
  model.motion = { actions: { idle: ['body.png', 'copy.png'] } };
  fs.copyFileSync(artwork, path.join(source, 'copy.png'));
  fs.copyFileSync(image, path.join(source, 'eye.png'));
  fs.writeFileSync(appearance, JSON.stringify(model));
  const before = await Files.inventory(source);
  const keys = require('node:crypto').generateKeyPairSync('ed25519');
  const key = path.join(root, 'key.pem');
  const publisher = path.join(root, 'publisher.json');
  fs.writeFileSync(key, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  fs.writeFileSync(publisher, JSON.stringify({ publisherId: 'local.content', keyId: 'art.key',
    publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }) }));
  for (const preset of ['balanced', 'lossless', 'original']) {
    const output = path.join(root, preset + '.petpkg');
    const args = preset === 'balanced' ? [] : [`--preset=${preset}`];
    const result = await run(['pack', project, `--output=${output}`, ...args, `--key=${key}`, '--key-id=art.key']);
    assert.equal(result.archiveBytes, fs.statSync(output).size);
    const unpacked = path.join(root, preset + '-edit');
    const opened = await run(['unpack', `--archive=${output}`, `--directory=${unpacked}`, `--publisher=${publisher}`]);
    const payload = path.join(unpacked, 'payload');
    if (preset === 'original') {
      assert.deepEqual(await Files.inventory(payload), before);
      continue;
    }
    assert.equal(result.artwork.preset, preset);
    assert.equal(result.artwork.deduplicated, 1);
    assert.equal(result.artwork.encoded, 2);
    const read = name => JSON.parse(fs.readFileSync(path.join(payload, name), 'utf8'));
    const published = read('appearance.json');
    const { body, alt, eye } = published.composition.assets;
    assert.equal(body.file, alt.file);
    assert.deepEqual(alt, { ...model.composition.assets.alt, file: body.file });
    assert.equal(read('character-pack.json').presentation.avatar, body.file);
    assert.deepEqual(published.motion.actions.idle, [body.file, body.file]);
    const codec = asset => fs.readFileSync(path.join(payload, asset.file)).toString('ascii', 12, 16);
    assert.equal(codec(eye), 'VP8L');
    assert.equal(codec(body), preset === 'balanced' ? 'VP8X' : 'VP8L');
    const next = await run(['pack', `--project=${opened.project}`, `--output=${output}.again.petpkg`]);
    assert.equal(next.artwork.encoded, 0);
    assert.equal(next.contentHash, result.contentHash);
  }
  assert.deepEqual(await Files.inventory(source), before);
  await assert.rejects(run(['pack', project, `--output=${root}/bad.petpkg`, '--preset=invalid']), { code: 'pkg-cli-arguments' });
  await assert.rejects(run(['pack', project, `--output=${source}/inside.petpkg`]), { code: 'pkg-output' });
});

test('artwork keeps PNGs shared with other documents and existing WebP names', async context => {
  const root = workspace(context);
  const directory = path.join(root, 'author');
  const draft = await run(['init-character', `--directory=${directory}`, '--id=example.art', '--name=米拉', `--image=${image}`]);
  const source = path.join(directory, 'payload');
  const file = path.join(source, 'appearance.json');
  const model = JSON.parse(fs.readFileSync(file, 'utf8'));
  model.composition.assets.another = { ...model.composition.assets.body, file: 'extra.png' };
  fs.writeFileSync(file, JSON.stringify(model));
  fs.writeFileSync(path.join(source, 'theme.json'), JSON.stringify({ background: 'payload/extra.png' }));
  fs.copyFileSync(image, path.join(source, 'extra.png'));
  fs.writeFileSync(path.join(source, 'body.webp'), await new (require('bun').Image)(fs.readFileSync(image)).webp().buffer());
  const result = await run(['pack', `--project=${draft.project}`, `--output=${root}/shared.petpkg`, '--preset=lossless']);
  assert.equal(result.artwork.savedBytes, 0);
  assert.equal(result.artwork.deduplicated, 0);
});

test('collection scenes resolve payload references relative to the selected author source', async context => {
  const root = workspace(context);
  const directory = path.join(root, 'collection');
  const args = ['init-collection', `--directory=${directory}`, '--name=海港', '--id=example.harbor'];
  await assert.rejects(run(args), { code: 'pkg-cli-arguments' });
  await assert.rejects(run([...args, '--members=example.mira,example.mira']), { code: 'pkg-collection-contract' });
  assert.equal(fs.existsSync(directory), false);
  const draft = await run([...args, '--members=example.mira,example.aria']);
  const source = path.join(directory, 'harbor.assets');
  fs.renameSync(path.join(directory, 'payload'), source);
  const author = JSON.parse(fs.readFileSync(draft.project, 'utf8'));
  author.source = 'harbor.assets';
  fs.writeFileSync(draft.project, JSON.stringify(author), 'utf8');
  const manifestPath = path.join(source, 'collection.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.entrypoints.scenes = 'payload/scenes.json';
  fs.writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');
  fs.writeFileSync(path.join(source, 'scenes.json'), JSON.stringify({
    format: 'desket-collection-scenes', version: 1, collectionId: manifest.collectionId,
    scenes: [{ id: 'pier', name: '码头', scenery: { background: 'payload/pier.png' } }],
  }), 'utf8');
  const project = `--project=${draft.project}`;
  await assert.rejects(run(['check', project]), { code: 'pkg-collection-scenes' });
  fs.copyFileSync(image, path.join(source, 'pier.png'));
  const checked = await run(['check', project]);
  assert.deepEqual(checked.content.scenes, ['pier']);
  assert.deepEqual(checked.content.members, ['example.mira', 'example.aria']);
  assert.equal((await run(['pack', project, `--output=${path.join(root, 'harbor.petpkg')}`])).packageType, 'collection');
});
