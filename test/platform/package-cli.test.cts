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
