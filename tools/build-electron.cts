// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { stripTypeScriptTypes } = require('node:module');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');


function buildRuntime(appRoot = root) {
  if (stripTypeScriptTypes || process.versions.bun) {
    require('./build-runtime.cts').buildRuntime(appRoot);
    return;
  }
  const result = spawnSync(require('electron'), ['--disable-warning=ExperimentalWarning', path.join(__dirname, 'build-runtime.cts'), '--app-root=' + appRoot], {
    cwd: root,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error('Electron runtime compilation failed');
}

function build(appRoot = root) {
  buildRuntime(appRoot);
  const entries = [
    ['src/electron/main.ts', 'main', false],
    ['src/electron/product.ts', 'product', false],
    ['src/appearance/actor.cts', 'appearance/actor', false],
    ['src/appearance/meaning.cts', 'appearance/meaning', false],
    ['src/appearance/outcome.cts', 'appearance/outcome', false],
    ['src/appearance/recovery.cts', 'appearance/recovery', false],
    ['src/appearance/requests.cts', 'appearance/requests', false],
    ['src/appearance/capabilities.cts', 'appearance/capabilities', false],
    ['src/appearance/transition.cts', 'appearance/transition', false],
    ['src/appearance/state-input.cts', 'appearance/state-input', false],
    ['src/roles/context.ts', 'roles/context', false],
    ['src/electron/development-paths.ts', 'development-paths', true],
    ['src/platform/stop-stages.ts', 'stop-stages', false],
    ['src/platform/probe-capture.ts', 'probe-capture', false],
    ['src/platform/profile-writer.ts', 'profile-writer', false],
    ['src/platform/activity-gate.ts', 'activity-gate', false],
    ['src/platform/shutdown-coordinator.ts', 'shutdown-coordinator', false],
    ['src/platform/save-boundary.ts', 'save-boundary', false],
    ['src/platform/startup-ready.ts', 'startup-ready', false],
    ['src/electron/platform-preload.ts', 'platform-preload', true],
    ['src/electron/pet-preload.ts', 'pet-preload', true],
    ['src/file-search/preload.ts', 'file-search-preload', true],
    ['src/scenario-stage/preload.ts', 'scenario-stage-preload', true],
  ];
  for (const [source, name, bundle] of entries) {
    esbuild.buildSync({
      absWorkingDir: root,
      entryPoints: [source],
      outfile: path.join(appRoot, `dist/electron/${name}.cjs`),
      bundle,
      external: bundle ? ['electron'] : [],
      platform: 'node',
      format: 'cjs',
      target: 'node24',
      sourcemap: false,
      logLevel: 'silent',
    });
  }
  esbuild.buildSync({
    absWorkingDir: root,
    entryPoints: ['tools/verify-character-pack.ts'],
    outfile: path.join(appRoot, 'dist/tools/verify-character-pack.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    logLevel: 'silent',
  });
  esbuild.buildSync({
    absWorkingDir: root,
    entryPoints: ['tools/external-plugin-p0/preload.cts'],
    outfile: path.join(appRoot, 'dist/tools/external-plugin-p0/preload.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    logLevel: 'silent',
  });
}

if (require.main === module) {
  const appRoot = process.argv.find(arg => arg.startsWith('--app-root='))?.slice(11);
  build(appRoot ? path.resolve(root, appRoot) : root);
}
module.exports = { build, buildRuntime };
