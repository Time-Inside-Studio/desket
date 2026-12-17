import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, posix, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

const runtimeSources: Record<string, string> = require('../tools/runtime-sources.json');
const { compile } = require('../tools/build-runtime.cts') as { compile(source: string): string };
const privacy = require('../tools/package-privacy.cts');
const sourcePolicy = require('../tools/source-package-policy.cts');

test('shared domain scripts keep matching browser and runtime exports', () => {
  const scripts = [
    ['expression', 'DesketExpression'],
    ['anchors', 'DesketAnchors'],
    ['desktop-interaction', 'DesketDesktopInteraction'],
    ['appearance-playback', 'DesketAppearancePlayback'],
    ['chat-input-core', 'DesketChatInputCore'],
    ['chat-wardrobe-core', 'DesketChatWardrobeCore'],
    ['edge-motion', 'PetEdgeMotion'],
    ['edge-peek', 'PetEdgePeek'],
    ['expression-labels', 'DesketExpressionLabels'],
    ['sentence-output', 'DesketSentences'],
    ['composition', 'DesketComposition'],
    ['interaction', 'DesketInteraction'],
    ['model-prompts', 'DesketModelPrompts'],
    ['presentation', 'DesketPresentation'],
    ['workshop-model', 'DesketWorkshopModel'],
  ];
  const browser = createContext({} as Record<string, unknown>);
  for (const [name, global] of scripts) {
    const output = `dist/runtime/${name}.js`;
    const source = runtimeSources[output];
    assert.ok(source.startsWith('src/shared/domain/'), output);
    const code = compile(source);
    assert.equal(readFileSync(resolve(output), 'utf8'), code, output);
    runInContext(code, browser, { filename: output });
    const browserExports = browser[global];
    assert.ok(browserExports && typeof browserExports === 'object', global);
    assert.deepEqual(Object.keys(browserExports).sort(), Object.keys(require(resolve(output))).sort(), global);
    assert.equal(sourcePolicy.included(source), true, source);
    assert.equal(privacy.included(source, { currentRuntime: true }), false, source);
  }
});

test('appearance frame is available to the runtime from the shared domain', () => {
  const output = 'dist/runtime/appearance-frame.cjs';
  const source = runtimeSources[output];
  assert.equal(source, 'src/shared/domain/appearance-frame.cts');
  assert.equal(readFileSync(resolve(output), 'utf8'), compile(source));
  const api = require(resolve(output));
  assert.equal(typeof api.resolveAppearance, 'function');
  assert.equal(typeof api.evaluateFrame, 'function');
});

test('chat window adapters load after their shared business rules', () => {
  const pages = require('../tools/renderer-window-pages.cts');
  for (const [group, page, names] of [
    ['main', 'long-chat.html', ['chat-input', 'chat-wardrobe']],
    ['main', 'mini.html', ['chat-input', 'chat-wardrobe']],
    ['workshop', 'scene.html', ['chat-input']],
  ] as const) {
    const scripts: string[] = pages[group][page].scripts;
    for (const name of names) {
      const core = scripts.indexOf(`${name}-core.js`), adapter = scripts.indexOf(`${name}.js`);
      assert.ok(core >= 0 && adapter > core, `${group}/${page}: ${name}`);
    }
  }
  const browser = createContext({} as Record<string, any>);
  for (const name of ['chat-input-core', 'chat-input', 'chat-wardrobe-core', 'chat-wardrobe']) {
    runInContext(readFileSync(resolve(`dist/runtime/${name}.js`), 'utf8'), browser, { filename: name });
  }
  assert.equal(browser.DesketChatInput.normalize('  hello  ').text, 'hello');
  assert.equal(typeof browser.DesketChatInput.wire, 'function');
  assert.equal(browser.DesketChatWardrobe.interpret('换上@便服', { casual: '便服' }).outfit, 'casual');
  assert.equal(typeof browser.DesketChatWardrobe.wire, 'function');
});

test('runtime modules depend on shared logic rather than renderer scripts', () => {
  for (const [output, source] of Object.entries(runtimeSources)) {
    if (!source.startsWith('src/runtime/')) continue;
    const text = readFileSync(resolve(source), 'utf8');
    for (const match of text.matchAll(/\brequire\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      const target = posix.normalize(posix.join(posix.dirname(output), match[1]));
      assert.ok(!runtimeSources[target]?.startsWith('src/renderer/'), `${source} -> ${runtimeSources[target]}`);
    }
    for (const match of text.matchAll(/\bfrom\s*['"](\.[^'"]+)['"]/g)) {
      const target = resolve(dirname(source), match[1]);
      assert.ok(!target.startsWith(resolve('src/renderer') + sep), `${source} -> ${target}`);
    }
  }
});
