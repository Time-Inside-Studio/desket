// @ts-nocheck — Existing JavaScript contracts need explicit types.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../../dist/runtime/platform/package-contract.cjs');
const { createApplicationData } = require('../../dist/runtime/platform/application-data.cjs');
const { pack } = require('../../dist/runtime/platform/package-author.cjs');
const { resolveCollection } = require('../../dist/runtime/platform/ui-theme.cjs');

test('one optional collection package supplies the shared scene for separately installed characters', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-collection-'));
  const data = path.join(root, 'data');
  const applicationData = createApplicationData({
    root: data, hostVersion: '0.3.0-preview.8', empty: true,
    settings: { root: data, core: () => ({ data: { groups: [], assets: [] } }) },
  });
  const service = applicationData.packageService;
  t.after(async () => {
    await service.close();
    applicationData.close();
    assert.equal(path.dirname(fs.realpathSync(root)), fs.realpathSync(os.tmpdir()));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
  const image = path.join(root, 'image.png');
  fs.writeFileSync(image, png);
  const groupId = 'sample.collection';
  const front = { characterId: 'sample.front', version: '1.0.0' };
  const back = { characterId: 'sample.back', version: '1.0.0' };
  const view = (roles) => resolveCollection(service.library, service.content, { groupId, roles });
  const install = async (request) => service.install((await service.preview([request])).token);
  const theme = (scope) => ({
    format: 'pet-ui-theme', version: 1, hostVersion: 1, id: 'sample.theme', name: '集合试验',
    credit: 'Synthetic artwork', scope, assets: { art: { file: 'art.png', kind: 'image', sha256: C.digest(png) } },
    components: { button: 'default', card: 'default', surface: 'default' },
  });
  const createRole = ({ characterId }) => {
    const source = path.join(root, characterId);
    require('../../tools/create-character-pack.cts').createStaticPack({ root: source, image, characterId, name: characterId });
    const manifestFile = path.join(source, 'character-pack.json');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    Object.assign(manifest.presentation, { collectionId: groupId, collectionName: '测试集合', ui: 'theme.json', badge: 'art.png' });
    fs.writeFileSync(manifestFile, JSON.stringify(manifest));
    fs.writeFileSync(path.join(source, 'art.png'), png);
    fs.writeFileSync(path.join(source, 'theme.json'), JSON.stringify({
      ...theme({ characterId, collectionId: groupId }), runtime: { component: 'Status' },
      collectionLayer: { asset: 'art', mask: Buffer.alloc(4050, 1).toString('base64') },
    }));
    return source;
  };
  const sharedSource = path.join(root, 'shared');
  fs.mkdirSync(sharedSource);
  fs.writeFileSync(path.join(sharedSource, 'art.png'), png);
  fs.writeFileSync(path.join(sharedSource, 'theme.json'), JSON.stringify({
    ...theme({ collectionId: groupId }),
    scene: { width: 1920, height: 1080, background: 'art', layerOrder: [back.characterId, front.characterId] },
  }));
  const archive = path.join(root, 'collection.petpkg');
  const sharedManifest = {
    packageType: 'asset-extension', packageId: 'sample.shared', publisherId: 'local.content',
    version: '1.0.0', name: '集合场景', license: 'CC0-1.0', host: '*', dependencies: [],
    contentKind: 'theme', contentManifest: 'payload/theme.json', target: { groupId },
  };
  await pack({ source: sharedSource, output: archive, manifest: sharedManifest });
  assert.equal(view([]).theme, null);
  await install(archive);
  const shared = service.registry.state.records.find((row) => row.manifest.packageId === 'sample.shared');
  await service.activate(shared.contentHash, service.registry.state.generation);
  assert.equal(view([]).theme.contentHash, shared.contentHash);
  assert.deepEqual(view([]).layers, []);
  await install({ folder: createRole(front) });
  assert.equal(service.content.decorate(service.library.view()).items[0].groupName, '测试集合');
  assert.deepEqual(view([front]).layers.map((layer) => layer.characterId), [front.characterId]);
  await install({ folder: createRole(back) });
  const both = view([front, back, front]);
  assert.deepEqual(both.layers.map((layer) => layer.characterId), [back.characterId, front.characterId]);
  assert.match(both.theme.resources.art, /^data:image\/png;base64,/);
  assert.equal(service.registry.state.records.filter((row) => row.manifest.packageId === 'sample.shared').length, 1);
  const installedArt = path.join(service.registry.objectRoot(shared.contentHash), 'payload/art.png');
  fs.writeFileSync(installedArt, Buffer.from('damaged'));
  assert.equal(view([front, back]).theme, null);
  fs.writeFileSync(installedArt, png);
  await service.deactivate(shared.contentHash, service.registry.state.generation);
  await service.uninstall(shared.contentHash, service.registry.state.generation);
  assert.deepEqual(view([front, back]), { theme: null, layers: [], warning: null });
  for (const role of [front, back]) assert.doesNotThrow(() => service.library.resolve(role.characterId, role.version).validate());
});
