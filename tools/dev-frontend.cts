import type { App } from 'electron';

const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const { stripTypeScriptTypes } = require('node:module') as typeof import('node:module');
const { pathToFileURL } = require('node:url') as typeof import('node:url');
const { windowAssets } = require('./renderer-windows.cts');
const pages: Record<string, string[]> = require('../src/electron/renderer-pages.json');
const runtimeSources: Record<string, string> = require('./runtime-sources.json');

async function startFrontendDev(app: App, root: string) {
  const { createFrontendDevConfig } = await import(pathToFileURL(path.join(root, 'rsbuild.config.ts')).href);
  const { createRsbuild } = await import('@rsbuild/core');
  const rsbuild = await createRsbuild({ cwd: root, config: createFrontendDevConfig() });
  const { server, port } = await rsbuild.startDevServer();
  const rendererRoot = path.join(root, 'output/renderer-dev');
  fs.mkdirSync(rendererRoot, { recursive: true });
  const windowsRoot = fs.mkdtempSync(path.join(rendererRoot, 'dev-windows-'));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watcher: import('node:fs').FSWatcher | undefined;
  app.once('quit', () => {
    clearTimeout(timer);
    watcher?.close();
    void server.close();
    if (path.dirname(windowsRoot) === rendererRoot) fs.rmSync(windowsRoot, { recursive: true, force: true });
  });

  const options = {
    outputRoot: path.relative(root, windowsRoot).replaceAll(path.sep, '/'),
    origin: 'http://127.0.0.1:' + port,
    readScript(file: string) {
      const source = runtimeSources['dist/runtime/' + file];
      if (!source) throw Error('Unregistered renderer script: ' + file);
      return stripTypeScriptTypes(fs.readFileSync(path.join(root, source), 'utf8'));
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
    const groups = Object.keys(pages).map((group) => [group, windowAssets(group, root, options)] as const);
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
  writeWindows();
  setDevelopmentRendererRoot(windowsRoot);

  watcher = fs.watch(path.join(root, 'src'), { recursive: true }, (_event, file) => {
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
}

module.exports = { startFrontendDev };
