'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
const runtimeSources: Record<string, string> = require('./runtime-sources.json');

const root = path.resolve(__dirname, '..');
const destinationPattern = /^dist\/runtime\/(?:[\w-]+\/)*[\w-]+\.(?:cjs|js)$/;
const sourcePattern = /^src\/(?:runtime|renderer|shared)\/(?:[\w-]+\/)*[\w-]+\.c?ts$/;
const browserTools = ['mesh-preview'];
const browserEntries = new Set([
  'src/renderer/main/scripts/platform-settings.ts',
  'src/renderer/workshop/scripts/scenario-stage/entry-preview.ts',
]);

function compile(source: string, watchedFiles?: Set<string>) {
  if (browserEntries.has(source)) {
    const result = require('esbuild').buildSync({
      absWorkingDir: root,
      entryPoints: [source],
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: 'chrome120',
      metafile: !!watchedFiles,
      write: false,
      logLevel: 'silent',
    });
    if (watchedFiles) {
      for (const input of Object.keys(result.metafile.inputs)) watchedFiles.add(input.replaceAll('\\', '/'));
    }
    return result.outputFiles[0].text;
  }
  const input = fs.readFileSync(path.join(root, source), 'utf8');
  if (source.startsWith('src/shared/')) return require('esbuild').transformSync(input, {
    loader: 'ts', sourcefile: source, format: 'cjs', platform: 'node', target: 'esnext',
  }).code;
  if (stripTypeScriptTypes) return stripTypeScriptTypes(input, { mode: 'strip' });
  return require('esbuild').transformSync(input, {
    loader: 'ts',
    sourcefile: source,
    target: 'esnext',
  }).code;
}

function buildRuntime(appRoot = root) {
  const modules = Object.entries(runtimeSources).map(([destination, source]) => {
    if (!destinationPattern.test(destination) || !sourcePattern.test(source)) {
      throw Error('Invalid runtime module path: ' + destination);
    }
    return { destination, code: compile(source) };
  });
  for (const name of browserTools) {
    modules.push({ destination: 'dist/tools/' + name + '.js', code: compile('tools/' + name + '.ts') });
  }

  for (const { destination, code } of modules) {
    const output = path.join(appRoot, destination);
    if (fs.existsSync(output) && fs.readFileSync(output, 'utf8') === code) continue;
    fs.mkdirSync(path.dirname(output), { recursive: true });
    const temporary = output + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, code, { encoding: 'utf8', flag: 'wx' });
      fs.renameSync(temporary, output);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }
}

if (require.main === module) {
  const appRoot = process.argv.find(arg => arg.startsWith('--app-root='))?.slice(11);
  buildRuntime(appRoot ? path.resolve(root, appRoot) : root);
}
module.exports = { buildRuntime, compile };
