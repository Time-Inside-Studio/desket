// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { createRsbuild } = require('@rsbuild/core');

const root = path.resolve(__dirname, '..');
const groups = {
  main: ['platform', 'relationshipGraph', 'mainWindows'],
  workshop: ['sceneSurfaces', 'workshopWindows'],
};

function hash(file) {
  return require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function packageLicenses(modules, { allowMetadataFallback = false } = {}) {
  const packages = new Map();
  function inspect(items) {
    for (const item of items) {
      const name = String(item.identifier || item.name || '').replaceAll('\\', '/');
      const match = name.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)(?:\/|$)/);
      if (match && !packages.has(match[1])) {
        const folder = path.join(root, 'node_modules', match[1]);
        const metadataPath = path.join(folder, 'package.json');
        if (fs.existsSync(metadataPath)) {
          const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
          const files = fs.readdirSync(folder).filter((file) => /^(?:licen[cs]e|notice)(?:[.-].*)?$/i.test(file) && fs.statSync(path.join(folder, file)).isFile());
          const fallback = path.join(root, 'tools/ui-licenses', metadata.name.replaceAll('/', '-') + '-' + metadata.version + '.LICENSE');
          let text;
          if (files.length) text = files.map((file) => fs.readFileSync(path.join(folder, file), 'utf8')).join('\n');
          else if (fs.existsSync(fallback)) text = fs.readFileSync(fallback, 'utf8');
          else if (allowMetadataFallback && metadata.license === 'MIT') text = `${metadata.name} ${metadata.version}\nSPDX license declared by this package: MIT\nAuthor: ${typeof metadata.author === 'string' ? metadata.author : JSON.stringify(metadata.author || 'not specified')}\nRepository: ${typeof metadata.repository === 'string' ? metadata.repository : metadata.repository?.url || 'not specified'}\nThe pinned npm distribution does not contain a separate license text. Bundled source legal comments are retained separately.`;
          else throw Error('Missing frontend dependency license: ' + metadata.name);
          packages.set(match[1], { name: metadata.name, version: metadata.version, license: metadata.license, text });
        }
      }
      if (Array.isArray(item.modules)) inspect(item.modules);
    }
  }
  inspect(modules);
  return [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function writeNotices(file, packages) {
  fs.writeFileSync(file, packages.map((item) => item.name + ' ' + item.version + '\n' + item.text).join('\n\n----------------\n\n'));
}

async function buildTarget(name, appRoot, distribution) {
  const configUrl = pathToFileURL(path.join(root, 'rsbuild.config.ts')).href;
  const { createFrontendConfig } = await import(configUrl);
  const config = createFrontendConfig(name, appRoot, distribution);
  const rsbuild = await createRsbuild({
    cwd: root,
    config,
  });
  const { stats } = await rsbuild.build();
  return stats?.toJson({ all: false, modules: true, nestedModules: true }).modules ?? [];
}

function buildCss(source, output) {
  const result = spawnSync(process.execPath, [
    path.join(root, 'node_modules/@tailwindcss/cli/dist/index.mjs'),
    '-i',
    source,
    '-o',
    output,
    '--minify',
  ], { cwd: root, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw Error('UI style compilation failed: ' + (result.stderr || result.error?.message || 'unknown error'));
}

function bundleFiles(base) {
  const files = [];
  function walk(relative = '') {
    for (const entry of fs.readdirSync(path.join(base, relative), { withFileTypes: true })) {
      const file = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(file);
      else if (/\.(?:js|mjs|map|txt|css)$/.test(file)) files.push(file);
    }
  }
  walk();
  return Object.fromEntries(files.sort().map((file) => [file, hash(path.join(base, file))]));
}

function writeManifest(folder, name, manifest) {
  fs.writeFileSync(path.join(folder, name), JSON.stringify(manifest, null, 2) + '\n');
}

async function build(group = 'all', appRoot = root, distribution = 'development') {
  if (group !== 'all' && !Object.hasOwn(groups, group)) throw Error('Unknown frontend build group: ' + group);
  require('./build-electron.cts').buildRuntime(appRoot);
  const renderer = path.join(appRoot, 'dist/renderer');
  const platformFolder = path.join(renderer, 'platform');
  const graphFolder = path.join(renderer, 'relationship-graph');
  const sceneFolder = path.join(renderer, 'scene-ui');
  const includeMain = group === 'all' || group === 'main';
  const includeWorkshop = group === 'all' || group === 'workshop';
  // Build the engine before its consumers so a workshop-only build has the
  // same independent engine artifact as the full build.
  const targets = group === 'all'
    ? [...groups.main, ...groups.workshop]
    : groups[group];
  const modules = {};
  for (const target of targets) modules[target] = await buildTarget(target, appRoot, distribution);
  if (includeMain) buildCss('src/renderer/main/platform/styles.css', path.join(platformFolder, 'platform-ui.css'));
  buildCss('src/renderer/main/window-ui.css', path.join(platformFolder, 'window-ui.css'));
  if (includeWorkshop) {
    buildCss('src/renderer/workshop/workshop-ui.css', path.join(sceneFolder, 'workshop-ui.css'));
  }
  const platformPackages = includeMain ? packageLicenses(modules.platform) : [];
  const graphPackages = includeMain ? packageLicenses(modules.relationshipGraph, { allowMetadataFallback: true }) : [];
  if ((includeMain && (!platformPackages.some((item) => item.name === 'react') || graphPackages.filter((item) => item.name === 'three').length !== 1))) throw Error('Frontend dependency inventory is incomplete');
  if (includeMain) {
    writeNotices(path.join(platformFolder, 'platform-ui-NOTICES.txt'), platformPackages);
    writeNotices(path.join(graphFolder, 'relationship-graph-NOTICES.txt'), graphPackages);
  }
  if (includeWorkshop) {
    writeNotices(path.join(sceneFolder, 'NOTICES.txt'), packageLicenses(modules.sceneSurfaces));
    writeManifest(sceneFolder, 'manifest.json', { formatVersion: 1, files: bundleFiles(sceneFolder) });
  }
  if (includeMain) writeManifest(platformFolder, 'platform-ui-manifest.json', {
    formatVersion: 1,
    source: 'shadcn/ui new-york-v4; React; Tailwind CSS',
    packages: platformPackages.map(({ text, ...item }) => item),
    sha256: hash(path.join(platformFolder, 'platform-ui.js')),
    cssSha256: hash(path.join(platformFolder, 'platform-ui.css')),
    files: bundleFiles(platformFolder),
  });
  if (includeMain) writeManifest(graphFolder, 'relationship-graph-manifest.json', {
    formatVersion: 1,
    packages: graphPackages.map(({ text, ...item }) => item),
    sha256: hash(path.join(graphFolder, 'relationship-graph.js')),
    files: bundleFiles(graphFolder),
  });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const group = args.find(arg => arg.startsWith('--group='))?.slice(8) ?? 'all';
  const appRoot = args.find(arg => arg.startsWith('--app-root='))?.slice(11);
  const distribution = args.find(arg => arg.startsWith('--distribution='))?.slice(15) ?? 'development';
  if (!['development', 'mygo', 'electron-release'].includes(distribution) ||
      args.some(arg => !arg.startsWith('--group=') && !arg.startsWith('--app-root=') && !arg.startsWith('--distribution='))) {
    throw Error('Unknown frontend build option');
  }
  build(group, appRoot ? path.resolve(root, appRoot) : root, distribution).catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
}
module.exports = { build };
