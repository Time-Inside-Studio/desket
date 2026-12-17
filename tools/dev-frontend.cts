import type { DesktopApp } from '../sidecar/desktop-host';

const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const { pathToFileURL } = require('node:url') as typeof import('node:url');
const { windowAssets } = require('./renderer-windows.cts');
const { compile } = require('./build-runtime.cts') as { compile(source: string, watchedFiles?: Set<string>): string };
const pages: Record<string, string[]> = require('../src/desktop/renderer-pages.json');
const runtimeSources: Record<string, string> = require('./runtime-sources.json');

type DevAssets = { bytes: number; files: number; largest: { name: string; bytes: number }[] };

async function startFrontendDev(app: DesktopApp, root: string) {
  const started = performance.now();
  const sourceRoot = path.resolve(__dirname, '..');
  const { createFrontendDevConfig } = await import(pathToFileURL(path.join(sourceRoot, 'rsbuild.config.ts')).href);
  const { createRsbuild } = await import('@rsbuild/core');
  const rsbuild = await createRsbuild({ cwd: sourceRoot, config: createFrontendDevConfig(path.join(root, 'output/renderer-dev/rsbuild')) });
  const devApp = app as DesktopApp & { getDesketDevAssets?: () => DevAssets | undefined };
  let assets: DevAssets | undefined;
  let firstCompile = true;
  rsbuild.onAfterDevCompile(({ stats }) => {
    if (stats.hasErrors()) return;
    if (firstCompile) {
      firstCompile = false;
      console.log(`[dev] frontend first compile: ${Math.round(performance.now() - started)} ms`);
    }
    const compilations = 'stats' in stats ? stats.stats : [stats];
    const files = compilations.flatMap(compilation => {
      const { assets = [] } = compilation.toJson({ all: false, assets: true, relatedAssets: true, assetsSpace: Infinity });
      return assets.flatMap(asset => [asset, ...(asset.related ?? [])]).flatMap(({ name, size }) =>
        name && Number.isFinite(size) ? [{ name, bytes: size }] : []);
    });
    assets = {
      bytes: files.reduce((sum, file) => sum + file.bytes, 0),
      files: files.length,
      largest: files.sort((a, b) => b.bytes - a.bytes).slice(0, 5),
    };
  });
  const { server, port } = await rsbuild.startDevServer();
  console.log(`[dev] frontend server ready: ${Math.round(performance.now() - started)} ms`);
  devApp.getDesketDevAssets = () => assets;
  const rendererRoot = path.join(root, 'output/renderer-dev');
  fs.mkdirSync(rendererRoot, { recursive: true });
  const windowsRoot = fs.mkdtempSync(path.join(rendererRoot, 'dev-windows-'));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watcher: import('node:fs').FSWatcher | undefined;
  const cleanup = () => {
    clearTimeout(timer);
    watcher?.close();
    void server.close();
    delete devApp.getDesketDevAssets;
    if (path.dirname(windowsRoot) === rendererRoot) fs.rmSync(windowsRoot, { recursive: true, force: true });
  };
  app.once('quit', cleanup);

  const options = {
    outputRoot: path.relative(root, windowsRoot).replaceAll(path.sep, '/'),
    origin: 'http://127.0.0.1:' + port,
    readScript(file: string) {
      const source = runtimeSources['dist/runtime/' + file];
      if (!source) throw Error('Unregistered renderer script: ' + file);
      return compile(source, watchedFiles);
    },
  };
  const watchedFiles = new Set<string>();
  const writtenFiles = new Map<string, string>();
  for (const [group, files] of Object.entries(pages)) {
    for (const file of files) {
      if (file.endsWith('.js')) watchedFiles.add(runtimeSources['dist/runtime/' + file]);
      if (file.endsWith('.css')) {
        watchedFiles.add('src/' + file);
        watchedFiles.add('src/renderer/' + group + '/' + file);
      }
    }
  }
  function writeWindows() {
    const distribution = Reflect.get(globalThis, Symbol.for('desket.host')) ? 'mygo' : 'development';
    const groups = Object.keys(pages).map((group) => [group, windowAssets(group, sourceRoot, options, root, distribution)] as const);
    for (const [group, assets] of groups) {
      for (const [file, text] of assets) {
        const destination = path.join(windowsRoot, group, file);
        if (writtenFiles.get(destination) === text) continue;
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, text, 'utf8');
        writtenFiles.set(destination, text);
      }
    }
  }
  const { setDevelopmentRendererRoot } = require(path.join(root, 'dist/runtime/renderer-page.cjs'));
  try {
    writeWindows();
    setDevelopmentRendererRoot(windowsRoot);
    watcher = fs.watch(path.join(sourceRoot, 'src'), { recursive: true }, (_event, file) => {
      if (!file || !watchedFiles.has('src/' + file.replaceAll(path.sep, '/'))) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          writeWindows();
          server.sockWrite('full-reload');
        } catch (error) {
          console.error(error);
        }
      }, 75);
    });
  } catch (error) {
    app.removeListener('quit', cleanup);
    cleanup();
    throw error;
  }
}

module.exports = { startFrontendDev };
