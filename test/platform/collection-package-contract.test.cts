// @ts-nocheck
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const Collection = require('../../dist/runtime/platform/collection-package.cjs');
const { RelationshipGraph } = require('../../dist/runtime/platform/relationship-graph.cjs');
const { createApplicationData } = require('../../dist/runtime/platform/application-data.cjs');
const { pack } = require('../../dist/runtime/platform/package-author.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-collection-contract-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'payload'), { recursive: true });
  return root;
}

function writeCollection(root, patch = {}) {
  fs.mkdirSync(path.join(root, 'payload'), { recursive: true });
  const collection = {
    format: Collection.FORMAT,
    version: Collection.VERSION,
    collectionId: 'example.collection',
    name: '示例集合',
    members: [{ characterId: 'example.character', entityId: 'example.entity' }],
    entrypoints: {
      relations: 'payload/relations.json',
      worldbook: 'payload/lore.json',
      timeline: 'payload/timeline.json',
      theme: 'payload/theme.json',
      ui: 'payload/ui.json',
    },
    ...patch,
  };
  fs.writeFileSync(path.join(root, 'payload/collection.json'), JSON.stringify(collection), 'utf8');
  for (const name of ['relations', 'lore', 'timeline', 'theme', 'ui']) {
    fs.writeFileSync(path.join(root, `payload/${name}.json`), JSON.stringify({
      collectionId: collection.collectionId,
      ...(name === 'theme' ? { scope: { collectionId: collection.collectionId } } : {}),
    }), 'utf8');
  }
}

test('validates and loads a collection package with scoped documents', (t) => {
  const root = fixture(t);
  writeCollection(root);
  const result = Collection.load(root);
  assert.equal(result.manifest.collectionId, 'example.collection');
  assert.equal(result.documents.theme.scope.collectionId, 'example.collection');
  assert.equal(result.manifest.members[0].characterId, 'example.character');
});

test('rejects duplicate members and an invalid collection identifier', () => {
  assert.throws(() => Collection.validate({
    format: Collection.FORMAT,
    version: Collection.VERSION,
    collectionId: 'Example.Collection',
    name: '示例集合',
    members: [{ characterId: 'example.character' }],
    entrypoints: { relations: 'payload/relations.json' },
  }), /pkg-collection-contract/);
  assert.throws(() => Collection.validate({
    format: Collection.FORMAT,
    version: Collection.VERSION,
    collectionId: 'example.collection',
    name: '示例集合',
    members: [{ characterId: 'example.character' }, { characterId: 'example.character' }],
    entrypoints: { relations: 'payload/relations.json' },
  }), /pkg-collection-contract/);
});

test('rejects a scoped theme belonging to another collection', (t) => {
  const root = fixture(t);
  writeCollection(root);
  fs.writeFileSync(path.join(root, 'payload/theme.json'), JSON.stringify({
    collectionId: 'example.collection',
    scope: { collectionId: 'other.collection' },
  }), 'utf8');
  assert.throws(() => Collection.load(root), /pkg-collection-contract/);
});

test('installs and activates a v4 collection package with a single-segment collection ID', async (t) => {
  const collectionId = 'example';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-collection-install-'));
  const source = path.join(root, 'source');
  const fixtureRoot = path.join(root, 'fixture');
  fs.mkdirSync(fixtureRoot, { recursive: true });
  writeCollection(fixtureRoot, { collectionId });
  const relation = {
    collectionId,
    nodes: [{ id: 'host', name: '主人', entityId: 'example.entity' }, { id: 'guest', name: '来客' }],
    edges: [{ id: 'friends', source: 'host', target: 'guest', label: '朋友', sourceIds: ['intro'] },
      { id: 'twist', source: 'guest', target: 'host', label: '过往', spoiler: true }],
    sources: { intro: { title: '介绍', text: '两人在码头相识。' } },
  };
  fs.writeFileSync(path.join(fixtureRoot, 'payload', 'relations.json'), JSON.stringify(relation), 'utf8');
  fs.writeFileSync(path.join(fixtureRoot, 'payload', 'lore.json'), JSON.stringify({
    collectionId,
    entries: [{ id: 'harbor', title: '码头', content: '角色在码头工作。', keywords: ['码头'], sourceIds: ['intro'] }],
    sources: { intro: { title: '介绍', text: '角色在码头工作。' } },
  }), 'utf8');
  assert.throws(() => Collection.validateRelations({ ...relation, edges: [{ ...relation.edges[0], target: 'foreign' }] }, collectionId), /pkg-collection-contract/);
  const scenes = {
    format: 'desket-collection-scenes', version: 1, collectionId,
    scenes: [{id: 'break', group: '共享场景', name: '休息室', opening: '在休息室坐下。', scenery: {background: 'payload/room.jpg'}}],
  };
  fs.writeFileSync(path.join(fixtureRoot, 'payload', 'scenes.json'), JSON.stringify(scenes), 'utf8');
  fs.writeFileSync(path.join(fixtureRoot, 'payload', 'room.jpg'), Buffer.from('room-art'));
  const manifest = JSON.parse(fs.readFileSync(path.join(fixtureRoot, 'payload', 'collection.json'), 'utf8'));
  manifest.entrypoints.scenes = 'payload/scenes.json';
  fs.writeFileSync(path.join(fixtureRoot, 'payload', 'collection.json'), JSON.stringify(manifest), 'utf8');
  fs.mkdirSync(source, { recursive: true });
  for (const file of fs.readdirSync(path.join(fixtureRoot, 'payload'))) {
    fs.copyFileSync(path.join(fixtureRoot, 'payload', file), path.join(source, file));
  }
  const archive = path.join(root, 'example.collection.petpkg');
  await pack({
    source,
    output: archive,
    manifest: {
      packageFormatVersion: 4,
      packageType: 'collection',
      packageId: 'example.collection',
      publisherId: 'example.author',
      version: '1.0.0',
      name: '示例集合',
      license: 'MIT',
      host: '*',
      contentKind: 'collection',
      contentManifest: 'payload/collection.json',
      dependencies: [],
    },
  });

  const applicationData = createApplicationData({
    root: path.join(root, 'profile'),
    hostVersion: '0.4.0',
    empty: true,
    settings: { root: path.join(root, 'profile'), core: () => ({ data: { groups: [], assets: [] } }) },
  });
  const service = applicationData.packageService;
  t.after(async () => {
    await service.close();
    applicationData.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const preview = await service.preview([archive]);
  await service.install(preview.token);
  const record = service.registry.state.records.find((row) => row.manifest.packageId === 'example.collection');
  assert.equal(record.manifest.packageFormatVersion, 4);
  assert.equal(record.manifest.packageType, 'collection');
  assert.equal(service.library.collections()[0].collectionId, collectionId);
  assert.ok(service.content.groups().groups.some((group) => group.id === collectionId));
  assert.equal(service.database.db.query('SELECT COUNT(*) AS count FROM package_records').get().count, 1);
  assert.equal(service.database.db.query('SELECT COUNT(*) AS count FROM package_activation').get().count, 0);
  const graph = new RelationshipGraph({ library: service.library, content: service.content });
  assert.equal(graph.snapshot(collectionId).graph.edges.length, 0);
  await service.activate(record.contentHash, service.registry.state.generation);
  const worldbook = service.library.collectionWorldbook(collectionId);
  assert.equal(worldbook.document.entries[0].content, '角色在码头工作。');
  assert.equal(worldbook.contentHash, record.contentHash);
  const { SettingsRepository } = require('../../dist/runtime/platform/settings-repository.cjs');
  const settings = new SettingsRepository(path.join(root, 'profile'), { library: service.library, safeStorage: {} });
  settings.database = service.database;
  const book = settings.collectionBook(collectionId);
  const personal = require('../../dist/runtime/worldbook.cjs').empty('example.character');
  assert.match(require('../../dist/runtime/collection-worldbook.cjs').select(book.snapshot(collectionId), personal, '码头').text, /角色在码头工作/);
  const installedLore = path.join(service.registry.objectRoot(record.contentHash), 'payload', 'lore.json');
  const originalLore = fs.readFileSync(installedLore);
  fs.writeFileSync(installedLore, '{}');
  assert.throws(() => settings.collectionBook(collectionId));
  fs.writeFileSync(installedLore, originalLore);
  const snapshot = graph.snapshot(collectionId);
  assert.equal(snapshot.graph.nodes.length, 2);
  assert.equal(snapshot.graph.edges[0].label, '朋友');
  assert.equal(snapshot.evidence(snapshot.graph.edges[0].sources[0]).text, '两人在码头相识。');
  assert.equal(graph.snapshot(collectionId, { spoilers: true }).graph.edges[0].claims.length, 2);
  const cached = graph.snapshot(collectionId);
  assert.equal(cached.graph.edges, snapshot.graph.edges);
  await service.deactivate(record.contentHash, service.registry.state.generation);
  assert.equal(graph.snapshot(collectionId).graph.edges.length, 0);
  assert.equal(service.library.collectionWorldbook(collectionId), null);
  await service.activate(record.contentHash, service.registry.state.generation);
  const [scene] = service.library.collectionScenes(collectionId);
  assert.equal(scene.id, 'break');
  assert.match(scene.scenery.background, /^file:/);
  assert.equal(service.database.db.query('SELECT COUNT(*) AS count FROM package_activation').get().count, 1);
});
