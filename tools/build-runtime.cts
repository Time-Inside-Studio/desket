// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
const runtimeSources = require('./runtime-sources.json');

const root = path.resolve(__dirname, '..');
const destinationPattern = /^dist\/runtime\/(?:[\w-]+\/)*[\w-]+\.(?:cjs|js)$/;
const sourcePattern = /^src\/(?:runtime|renderer)\/(?:[\w-]+\/)*[\w-]+\.c?ts$/;
const browserTools = ['mesh-preview', 'external-plugin-p0/guest'];

function compile(source) {
  if (source === 'src/renderer/workshop/scripts/scenario-stage/entry-preview.ts') {
    return require('esbuild').buildSync({
      absWorkingDir: root,
      entryPoints: [source],
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: 'chrome120',
      write: false,
      logLevel: 'silent',
    }).outputFiles[0].text;
  }
  const input = fs.readFileSync(path.join(root, source), 'utf8');
  return stripTypeScriptTypes(input, { mode: 'strip' });
}

function buildRuntime() {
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
    const output = path.join(root, destination);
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

if (require.main === module) buildRuntime();
module.exports = { buildRuntime };
