// @ts-nocheck — Existing JavaScript contracts need explicit types.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { LocalNLPBridge, FORMAT, VERSION, EXTENSION_DIR, MANIFEST_FILE } = require('../dist/runtime/local-nlp-bridge.cjs');
const { tokens } = require('../dist/runtime/memory-search.cjs');

test('built-in Intl.Segmenter tokenizer extracts clean Chinese words and filters stopwords', () => {
  const result = tokens('我昨天在工地喝了热腾腾的姜茶，感觉舒服多了');
  assert.ok(result.includes('工地'));
  assert.ok(result.includes('姜茶'));
  assert.ok(!result.includes('的'));
  assert.ok(!result.includes('了'));
});

test('LocalNLPBridge gracefully falls back when no external extension is installed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-nlp-empty-'));
  try {
    const bridge = new LocalNLPBridge(dir);
    const info = bridge.inspect();
    assert.equal(info.installed, false);
    assert.equal(info.fallback, 'builtin-intl-segmenter');
    const words = await bridge.tokenize('工地休息室的咖啡');
    assert.ok(words.includes('工地'));
    assert.equal(await bridge.embed(['hello']), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LocalNLPBridge verifies SHA-256 manifest, loads valid external engine, and rejects tampered entry', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-nlp-ext-'));
  try {
    const extRoot = path.join(dir, EXTENSION_DIR);
    fs.mkdirSync(extRoot, { recursive: true });
    const entryCode = `module.exports = {
      tokenize: async (text) => ['ext:' + text.trim()],
      embed: async (texts) => texts.map(() => Float32Array.from([0.5, 0.5])),
      dispose: async () => {},
    };\n`;
    const entryFile = path.join(extRoot, 'index.cjs');
    fs.writeFileSync(entryFile, entryCode, 'utf8');
    const sha256 = crypto.createHash('sha256').update(entryCode).digest('hex');
    fs.writeFileSync(
      path.join(extRoot, MANIFEST_FILE),
      JSON.stringify({
        format: FORMAT,
        version: VERSION,
        id: 'test.local-nlp',
        name: 'Test External NLP',
        entry: 'index.cjs',
        sha256,
        dimensions: 2,
        capabilities: { tokenize: true, embed: true, vectorIndex: false },
      }),
      'utf8',
    );

    const bridge = new LocalNLPBridge(dir);
    const info = bridge.inspect();
    assert.equal(info.installed, true);
    assert.equal(info.error, '');
    assert.deepEqual(await bridge.tokenize('你好'), ['ext:你好']);
    const vecs = await bridge.embed(['你好']);
    assert.equal(vecs.length, 1);
    assert.equal(vecs[0][0], 0.5);
    await bridge.dispose();

    // Tamper entry file -> must reject and fall back to built-in tokenizer
    fs.writeFileSync(entryFile, entryCode + '// tampered\n', 'utf8');
    const tampered = new LocalNLPBridge(dir);
    assert.ok(tampered.inspect().error.includes('校验摘要'));
    const fallbackWords = await tampered.tokenize('工地休息室');
    assert.ok(fallbackWords.includes('工地'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
