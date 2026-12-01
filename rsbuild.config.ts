import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindPostcss from '@tailwindcss/postcss';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('.', import.meta.url));
const { windowAssets } = require('./tools/renderer-windows.cts');

const sceneSurfaces = Object.fromEntries(
  ['bath', 'scene', 'scenario-stage'].map((name) => [name, './src/renderer/workshop/' + name + '.tsx']),
);

const targets = {
  sceneSurfaces: { entry: '', name: '', distPath: './dist/renderer/scene-ui', filename: '[name].js', module: false },
  platform: {
    entry: './src/renderer/main/platform/entry.tsx',
    name: 'platform-ui',
    distPath: './dist/renderer/platform',
    filename: '[name].js',
    module: false,
  },
  relationshipGraph: {
    entry: './src/renderer/main/relationship-graph-vendor.ts',
    name: 'relationship-graph',
    distPath: './dist/renderer/relationship-graph',
    filename: '[name].js',
    module: false,
  },
} as const;

const platformEntries = {
  'platform-ui': targets.platform.entry,
  'file-search': './src/renderer/main/file-search.tsx',
  mini: './src/renderer/main/mini.tsx',
  toolbar: './src/renderer/main/toolbar.tsx',
  'empty-library': './src/renderer/main/empty-library.tsx',
  'long-chat': './src/renderer/main/long-chat.tsx',
  panel: './src/renderer/main/panel/main.tsx',
  pet: './src/renderer/main/pet.tsx',
  speech: './src/renderer/main/speech.tsx',
};

export function createFrontendDevConfig(outputRoot = 'output/renderer-dev/rsbuild') {
  const sharedStyles = './src/renderer/main/window-ui.css';
  const workshopStyles = './src/renderer/workshop/workshop-ui.css';
  return defineConfig({
    mode: 'development',
    plugins: [pluginReact()],
    source: {
      entry: {
        ...Object.fromEntries(
          Object.entries(platformEntries).map(([name, entry]) => [
            'platform/' + name,
            [name === 'platform-ui' ? './src/renderer/main/platform/styles.css' : sharedStyles, entry],
          ]),
        ),
        ...Object.fromEntries(
          Object.entries(sceneSurfaces).map(([name, entry]) => [
            'scene-ui/' + name,
            [['bath', 'scene', 'scenario-stage'].includes(name) ? sharedStyles : workshopStyles, entry],
          ]),
        ),
        'relationship-graph/relationship-graph': targets.relationshipGraph.entry,
      },
    },
    server: {
      host: '127.0.0.1',
      port: 0,
      publicDir: false,
      cors: { origin: ['null', 'http://app.desket.localhost', 'desket://app'] },
    },
    dev: {
      assetPrefix: true,
      client: { host: '127.0.0.1', port: '<port>' },
      lazyCompilation: false,
    },
    output: {
      distPath: { root: outputRoot, js: '', css: '' },
      filename: { js: '[name].js', css: '[name].css' },
      filenameHash: false,
      sourceMap: { js: 'cheap-module-source-map', css: true },
    },
    splitChunks: false,
    performance: { printFileSize: false },
    tools: {
      htmlPlugin: false,
      postcss(_config, { addPlugins }) {
        addPlugins(tailwindPostcss());
      },
    },
  });
}

export function createFrontendConfig(target: string, appRoot = root, distribution = 'development') {
  if (target === 'mainWindows' || target === 'workshopWindows') {
    const group = target === 'mainWindows' ? 'main' : 'workshop';
    return defineConfig({
      source: { entry: {} },
      performance: { printFileSize: false },
      output: { distPath: { root: join(appRoot, 'dist/renderer/windows', group) }, cleanDistPath: true, minify: false },
      tools: { htmlPlugin: false },
      plugins: [
        {
          name: 'desket-electron-windows',
          setup(api) {
            api.modifyRspackConfig((config) => {
              config.entry ??= {};
            });
            api.processAssets({ stage: 'additional' }, ({ compilation, sources }) => {
              for (const [file, content] of windowAssets(group, root, undefined, appRoot, distribution)) {
                compilation.emitAsset(file, new sources.RawSource(content));
              }
            });
          },
        },
      ],
    });
  }
  const current: any = targets[target as keyof typeof targets] ?? targets.platform;
  return defineConfig({
    plugins: [pluginReact()],
    source: {
      entry:
        target === 'platform'
          ? platformEntries
          : target === 'sceneSurfaces'
            ? sceneSurfaces
            : { [current.name]: current.entry },
    },
    output: {
      target: 'web',
      distPath: { root: join(appRoot, current.distPath), js: '', css: '' },
      filename: { js: current.filename },
      assetPrefix: './',
      cleanDistPath: true,
      module: current.module,
      minify: true,
      sourceMap: current.sourceMap ?? false,
      externals: current.externals,
      legalComments: 'linked',
      filenameHash: false,
    },
    splitChunks: false,
    tools: {
      htmlPlugin: false,
      rspack: {
        optimization: { concatenateModules: false },
        output: {
          asyncChunks: false,
        },
      },
    },
  });
}

export default createFrontendConfig(process.env.DESKET_FRONTEND_TARGET ?? 'platform');
