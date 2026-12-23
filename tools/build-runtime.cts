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
const coreEntries = new Set([
  'src/runtime/appearance-dialogue.cts',
  'src/shared/contracts/chat-session.ts',
  'src/shared/domain/appearance-frame.cts',
]);
const dualEntries = new Map([
  ['src/shared/domain/composition.cts', 'DesketComposition'],
  ['src/shared/domain/interaction.cts', 'DesketInteraction'],
  ['src/shared/domain/model-prompts.cts', 'DesketModelPrompts'],
  ['src/shared/domain/chat-input.cts', 'DesketChatInputCore'],
  ['src/shared/domain/chat-wardrobe.cts', 'DesketChatWardrobeCore'],
  ['src/shared/domain/expression.cts', 'DesketExpression'],
]);

function compile(source: string, watchedFiles?: Set<string>) {
  const globalName = dualEntries.get(source);
  const legacyPack = globalName === 'DesketComposition' || globalName === 'DesketInteraction';
  if (browserEntries.has(source) || coreEntries.has(source) || globalName || source.startsWith('src/shared/core/')) {
    const browser = browserEntries.has(source) || !!globalName;
    const result = require('esbuild').buildSync({
      absWorkingDir: root,
      entryPoints: [source],
      bundle: true,
      external: legacyPack ? ['./character-pack.cjs', './expression.js'] : source === 'src/runtime/appearance-dialogue.cts' ? ['./composition.js', './substate-catalog.cjs'] : [],
      platform: browser ? 'browser' : 'neutral',
      format: browser ? 'iife' : 'cjs',
      target: browser ? 'chrome120' : 'es2022',
      globalName,
      banner: legacyPack ? { js: '(function(desketCommonJS) {' } : undefined,
      footer: legacyPack ? { js: `if (desketCommonJS) module.exports = ${globalName}; else globalThis.${globalName} = ${globalName}; })(typeof module === 'object' && !!module.exports);` }
        : globalName ? { js: `if (typeof module === 'object' && module.exports) module.exports = ${globalName};` } : undefined,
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
  const privacyBundle = require('esbuild').buildSync({
    absWorkingDir: root,
    entryPoints: ['tools/package-privacy.cts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    write: false,
    logLevel: 'silent',
  });
  modules.push({ destination: 'dist/runtime/platform/package-privacy.cjs', code: privacyBundle.outputFiles[0].text });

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
