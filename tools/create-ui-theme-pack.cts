// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Local authoring adapter for separately distributed collection and role art.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { CharacterPack } = require('../dist/runtime/character-pack.cjs');
const { exportPack } = require('./export-character-pack.cts');
const { digest } = require('../dist/runtime/platform/package-contract.cjs');
const Themes = require('../dist/runtime/platform/ui-theme.cjs');

const groupId = 'example-work';
const credit = '©2026 UNTENDO / Kajimaru';
const components = { button: 'default', card: 'default', surface: 'default' };

function sceneData() {
  const scope = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'collection-art-source.cts'), 'utf8'), scope);
  return scope.window.CompanionSceneData;
}

function copyImage(source, destination, relative) {
  const bytes = fs.readFileSync(source);
  const target = path.join(destination, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes, { flag: 'wx' });
  return { file: relative, kind: 'image', sha256: digest(bytes) };
}

function writeJson(destination, relative, value, flag = 'wx') {
  fs.writeFileSync(path.join(destination, relative), JSON.stringify(value, null, 2) + '\n', { flag });
}

function collection(art, destination, version) {
  const data = sceneData();
  const payload = path.join(destination, 'payload');
  fs.mkdirSync(destination);
  fs.mkdirSync(payload);
  const assets = Object.fromEntries(['background', 'logo', 'license'].map((id) => {
    const file = 'Title_' + id + '.png';
    return [id, copyImage(path.join(art, file), payload, file)];
  }));
  const theme = {
    format: 'pet-ui-theme', version: 1, hostVersion: 1, id: 'example-work.scene', name: '示例作品',
    credit, scope: { collectionId: groupId }, components, assets,
    scene: {
      width: data.width, height: data.height, background: 'background',
      logo: { asset: 'logo', x: -10, y: 33, width: 964, height: 538 },
      credit: { asset: 'license', x: 117.5, y: 731.5, width: 631, height: 309 },
      layerOrder: data.characters.map((role) => role.id),
    },
  };
  writeJson(payload, 'theme.json', theme);
  Themes.loadCollection({ file: (file) => path.join(payload, file) }, 'theme.json', groupId, { includeData: false });
  return writeProject(destination, 'payload', {
    packageType: 'asset-extension', packageId: 'example-work.scene', version, name: theme.name,
    contentKind: 'theme', contentManifest: 'payload/theme.json', target: { groupId },
  });
}

function role(source, art, destination, version, badge) {
  const original = new CharacterPack(source);
  const item = sceneData().characters.find((entry) => entry.id === original.manifest.characterId);
  if (!item) throw Error('角色缺少集合立绘及点击遮罩');
  const payload = path.join(destination, 'payload');
  fs.mkdirSync(destination);
  exportPack(source, payload, { generic: true, includeTheme: false });
  const manifest = structuredClone(new CharacterPack(payload).manifest);
  manifest.packageVersion = version;
  Object.assign(manifest.presentation, { collectionId: groupId, collectionName: '示例作品', ui: 'collection-theme.json' });
  const assets = { portrait: copyImage(path.join(art, item.image), payload, 'collection-portrait.png') };
  if (badge) {
    const file = 'toolbar-badge' + path.extname(badge).toLowerCase();
    copyImage(badge, payload, file);
    manifest.presentation.badge = file;
  }
  writeJson(payload, 'collection-theme.json', {
    format: 'pet-ui-theme', version: 1, hostVersion: 1, id: item.id + '.scene', name: manifest.name,
    scope: { characterId: item.id, collectionId: groupId }, credit, components, assets,
    runtime: { component: 'Status' }, collectionLayer: { asset: 'portrait', mask: item.mask },
  });
  writeJson(payload, 'character-pack.json', manifest, 'w');
  new CharacterPack(payload).validate();
  return writeProject(destination, 'payload', {
    packageType: 'character', packageId: item.id, version, name: manifest.name,
    contentKind: 'character', contentManifest: 'payload/character-pack.json',
  });
}

function writeProject(destination, source, manifest) {
  writeJson(destination, 'project.json', {
    format: 'pet-package-manager-project', version: 1, source,
    manifest: { publisherId: 'local.content', license: credit, host: '*', dependencies: [], ...manifest },
  });
  return path.join(destination, 'project.json');
}

module.exports = { collection, role };
if (require.main === module) {
  try {
    const [mode, ...args] = process.argv.slice(2);
    if (mode === 'collection' && args.length === 3) console.log(collection(...args));
    else if (mode === 'role' && (args.length === 4 || args.length === 5)) console.log(role(...args));
    else throw Error('用法：collection <集合素材目录> <新工程目录> <版本> | role <角色包目录> <集合人物图目录> <新工程目录> <版本> [徽章文件]');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
