import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { verifyRuntime } from './verify-mygo-runtime';
import { bundleDependencies } from './bundle-mygo-dependencies';
import { nativeLicenseNotices } from './native-license-notices';
import { bunLicenseNotices } from './bun-license-notices';

const require = createRequire(import.meta.url);
const { buildVersion } = require('./build-version.cts');
const { verifyDocuments } = require('./distribution-documents.cts');
const root = resolve(import.meta.dirname, '..');
const version = buildVersion(root, require('../package.json').version);
const suffix = process.platform === 'win32' ? '.exe' : '';
const platformSlug = process.platform === 'win32' ? 'windows' : process.platform;
const rawArgs = process.argv.slice(2);
const forceFlag = rawArgs.includes('--force') || rawArgs.includes('-f');
const dmg = rawArgs.includes('--dmg');
const debug = rawArgs.includes('--debug');
const appName = debug ? 'Desket Debug' : 'Desket';
const bundleID = debug ? 'app.desket.desktop.debug' : 'app.desket.desktop';
const positionalArgs = rawArgs.filter(arg => arg !== '--force' && arg !== '-f' && arg !== '--dmg' && arg !== '--debug');
const defaultOutput = join(root, 'dist', 'mygo-release', `${platformSlug}-${process.arch}${debug ? '-debug' : ''}`);
const usingDefaultTarget = !positionalArgs[0];
const target = resolve(positionalArgs[0] || defaultOutput);
const allowOverwrite = usingDefaultTarget || forceFlag;
const mac = process.platform === 'darwin';
if (debug && !mac) throw Error('The separate debug app is only supported on macOS.');
if (dmg && !mac) throw Error('Build the Desket disk image on macOS.');

async function run(args: string[], cwd: string, env = process.env) {
  const child = spawn(args[0], args.slice(1), { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] });
  const status = await new Promise<number | null>((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
  if (status !== 0) throw Error(`${args[1]} failed with status ${status}`);
}

function copyPublic(privacy: any, sourceRoot: string, stage: string, relative: string) {
  if (!privacy.included(relative, { engineOnly: true, currentRuntime: true, roleFree: true })) return;
  const source = join(sourceRoot, relative);
  const dest = join(stage, relative);
  const stat = lstatSync(source, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isDirectory()) {
    for (const entry of readdirSync(source)) copyPublic(privacy, sourceRoot, stage, relative + '/' + entry);
  } else if (stat.isFile()) {
    const bytes = privacy.sanitize(relative, readFileSync(source), root);
    privacy.assertClean(relative, bytes);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bytes);
  } else {
    throw Error(`Unexpected package entry: ${relative}`);
  }
}

if (existsSync(target) && !allowOverwrite) {
  throw Error(`Delivery already exists: ${target}. Supply a new destination or pass --force.`);
}
mkdirSync(dirname(target), { recursive: true });
const temp = mkdtempSync(join(dirname(target), '.desket-stage-'));
try {
  const binaries = join(temp, 'build');
  const dependencies = join(temp, 'dependencies');
  const delivery = join(temp, 'delivery');
  const app = join(delivery, appName + '.app');
  const stage = mac ? join(app, 'Contents', 'MacOS') : delivery;
  await run([process.execPath, 'tools/build-mygo.ts', ...(debug ? ['--debug'] : [])], root, { ...process.env, DESKET_BUILD_DIR: binaries });
  const privacy = require('./package-privacy.cts');
  mkdirSync(stage, { recursive: true });
  for (const name of ['assets', 'docs', 'src', 'tools', 'README.md', 'README.en.md']) {
    copyPublic(privacy, root, stage, name);
  }
  copyPublic(privacy, binaries, stage, 'package.json');
  const packageMetadata = join(stage, 'package.json');
  const metadata = JSON.parse(readFileSync(packageMetadata, 'utf8'));
  delete metadata.scripts?.['migrate:sqlite'];
  delete metadata.scripts?.['generate:profile-migration'];
  delete metadata.scripts?.['build:mygo:installer'];
  delete metadata.scripts?.['build:mygo:dmg'];
  delete metadata.scripts?.['build:mygo:release'];
  writeFileSync(packageMetadata, JSON.stringify(metadata, null, 2) + '\n', 'utf8');
  const releaseFile = join(stage, 'assets/release.json');
  const release = JSON.parse(readFileSync(releaseFile, 'utf8'));
  writeFileSync(releaseFile, JSON.stringify({ ...release, version }, null, 2) + '\n', 'utf8');
  for (const name of ['dist/runtime', 'dist/host', 'dist/renderer']) {
    copyPublic(privacy, binaries, stage, name);
  }
  const rendererPages = 'src/desktop/renderer-pages.json';
  mkdirSync(join(stage, 'src/desktop'), { recursive: true });
  cpSync(join(root, rendererPages), join(stage, rendererPages));
  cpSync(join(root, 'src/desktop/platform-window.json'), join(stage, 'src/desktop/platform-window.json'));
  mkdirSync(dependencies);
  cpSync(join(root, 'package.json'), join(dependencies, 'package.json'));
  cpSync(join(root, 'bun.lock'), join(dependencies, 'bun.lock'));
  await run([process.execPath, 'install', '--production', '--frozen-lockfile', '--ignore-scripts', '--linker=hoisted'], dependencies);
  privacy.sanitizeStage(stage, root, { engineOnly: true, currentRuntime: true, roleFree: true });
  await bundleDependencies(stage, dependencies, join(binaries, 'dist/node_modules/desket-host/index.cjs'));
  for (const name of ['desket', 'runtime']) {
    cpSync(join(binaries, name + suffix), join(stage, name + suffix));
  }
  const nativeNotices = nativeLicenseNotices(join(stage, 'desket' + suffix), root);
  writeFileSync(join(stage, 'dist/vendor/native-notices.json'), JSON.stringify(nativeNotices, null, 2) + '\n', 'utf8');
  const bunRevision = (process as NodeJS.Process & { revision?: string }).revision || '';
  const bunNotices = await bunLicenseNotices(process.versions.bun || '', bunRevision);
  writeFileSync(join(stage, 'dist/vendor/bun-license.md'), bunNotices.notice);
  writeFileSync(join(stage, 'dist/vendor/bun-runtime.json'), JSON.stringify(bunNotices.metadata, null, 2) + '\n', 'utf8');
  writeFileSync(join(stage, 'dist/vendor/bun-static-components.json'), JSON.stringify(bunNotices.staticLibraries, null, 2) + '\n', 'utf8');
  writeFileSync(join(stage, 'desket-portable.json'), JSON.stringify({ version, arch: process.arch, openPetpkg: true }) + '\n', 'utf8');
  if (mac) {
    const contents = dirname(stage);
    const resources = join(contents, 'Resources');
    mkdirSync(resources);
    cpSync(join(root, 'assets/icon.icns'), join(resources, 'Desket.icns'));
    writeFileSync(join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${bundleID}</string>
<key>CFBundleName</key><string>${appName}</string>
<key>NSBonjourServices</key><array><string>_desket-sync._tcp</string></array>
<key>NSLocalNetworkUsageDescription</key><string>用于发现设备组成员并在局域网内同步数据。</string>
<key>CFBundleIconFile</key><string>Desket.icns</string>
<key>CFBundleExecutable</key><string>desket</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
`, 'utf8');
  }
  privacy.scanDirectory(delivery, stage);
  verifyDocuments(stage);
  await verifyRuntime(stage, join(stage, 'docs/package-examples/character/payload'));
  if (mac) {
    // macOS uses the responsible app's signing identity for local network privacy.
    // Keep only executables in MacOS, seal data as resources and sign inside out.
    const resources = join(app, 'Contents', 'Resources');
    for (const name of readdirSync(stage)) {
      if (name !== 'desket' && name !== 'runtime') renameSync(join(stage, name), join(resources, name));
    }
    const identity = process.env.DESKET_MAC_SIGN_IDENTITY?.trim() || '-';
    const sign = ['codesign', '--force', '--sign', identity, '--timestamp=none'];
    const vendor = join(resources, 'dist', 'vendor');
    for (const file of readdirSync(vendor, { recursive: true, encoding: 'utf8' })) {
      if (file.endsWith('.node') || file.endsWith('.dylib')) await run([...sign, join(vendor, file)], root);
    }
    await run([...sign, '--identifier', bundleID + '.runtime', join(stage, 'runtime')], root);
    await run([...sign, app], root);
    await run(['codesign', '--verify', '--deep', '--strict', app], root);
  }
  if (dmg) {
    const image = join(delivery, `${appName.replace(' ', '-')}-${version}-${process.arch}.dmg`);
    await run(['uvx', 'dmgbuild@1.6.5', '-s', 'tools/branding/dmg.py',
      '-D', 'app=' + app, appName, image], root);
    await run(['hdiutil', 'verify', image], root);
  }
  if (process.platform === 'win32') {
    await run([join(stage, 'desket.exe'), '--verify-startup', '--profile-root', join(temp, 'startup-profile')], stage);
    if (existsSync(target)) rmSync(target, { recursive: true, force: true });
    // Publish the marker last so the launcher only detects a complete delivery.
    mkdirSync(target);
    try {
      for (const entry of readdirSync(delivery)) {
        if (entry !== 'desket-portable.json') cpSync(join(delivery, entry), join(target, entry), { recursive: true });
      }
      cpSync(join(delivery, 'desket-portable.json'), join(target, 'desket-portable.json'));
    } catch (error) {
      rmSync(target, { recursive: true, force: true });
      throw error;
    }
  } else {
    if (existsSync(target)) rmSync(target, { recursive: true, force: true });
    renameSync(delivery, target);
  }
  console.log(target);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
