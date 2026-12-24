const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { verifyDocuments, verifyPackagedDocuments } = require('../tools/distribution-documents.cts');
const { AUTHOR_DOCS, PC_DELIVERY_DOCS, included } = require('../tools/package-privacy.cts');
const policy = require('../tools/source-package-policy.cts');

test('the public index reaches all distributed guides and 13 editable examples', () => {
  const root = path.resolve(__dirname, '..');
  const guides = [...AUTHOR_DOCS].filter(file => file.endsWith('.md'));
  assert.ok(guides.includes('contributing/README.md'));
  assert.ok(guides.includes('contributing/release.md'));
  assert.deepEqual(verifyDocuments(root), { documents: guides.length + 2, authorFiles: AUTHOR_DOCS.size, examples: 13 });
  assert.equal(verifyDocuments(path.join(root, 'docs'), true).documents, guides.length);
  for (const file of ['docs/desket-refactor-plan.md', 'docs/main-window-design.md']) {
    assert.equal(included(file, { currentRuntime: true, roleFree: true }), false);
    assert.equal(policy.included(file), false);
  }
});

test('packaged PC delivery verifies self-contained skills, schema and minimal examples without contributor docs', context => {
  const base = fs.realpathSync(os.tmpdir());
  const stage = fs.mkdtempSync(path.join(base, 'desket-pc-docs-'));
  context.after(() => {
    assert.equal(path.dirname(fs.realpathSync(stage)), base);
    assert.ok(path.basename(stage).startsWith('desket-pc-docs-'));
    fs.rmSync(stage, { recursive: true, force: true });
  });
  for (const file of PC_DELIVERY_DOCS) {
    const target = path.join(stage, 'docs', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(__dirname, '../docs', file), target);
  }
  assert.equal(included('LICENSE', { engineOnly: true, currentRuntime: true, roleFree: true }), true);
  assert.equal(included('LICENSE/unreviewed.txt', { engineOnly: true, currentRuntime: true, roleFree: true }), false);
  assert.equal(policy.included('LICENSE'), true);
  assert.throws(() => verifyPackagedDocuments(stage), /LICENSE/);
  fs.copyFileSync(path.join(__dirname, '../LICENSE'), path.join(stage, 'LICENSE'));
  const summary = verifyPackagedDocuments(stage);
  assert.equal(summary.packagedFiles, PC_DELIVERY_DOCS.size);
  assert.equal(summary.examples, 2);
  fs.writeFileSync(path.join(stage, 'README.md'), '# Desket', 'utf8');
  assert.throws(() => verifyPackagedDocuments(stage), /Unexpected file in packaged delivery/);
  fs.unlinkSync(path.join(stage, 'README.md'));
  fs.mkdirSync(path.join(stage, 'tools'), { recursive: true });
  assert.throws(() => verifyPackagedDocuments(stage), /Unexpected file in packaged delivery/);
});

test('source-only and compiled runtime privacy checks share the same path rules', context => {
  const base = fs.realpathSync(os.tmpdir());
  const stage = fs.mkdtempSync(path.join(base, 'desket-paths-'));
  context.after(() => {
    assert.equal(path.dirname(fs.realpathSync(stage)), base);
    assert.ok(path.basename(stage).startsWith('desket-paths-'));
    fs.rmSync(stage, { recursive: true, force: true });
  });
  const compiled = path.join(stage, 'dist/runtime/platform/package-privacy.cjs');
  fs.mkdirSync(path.dirname(compiled), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '../dist/runtime/platform/package-privacy.cjs'), compiled);
  for (const [label, privacy] of [
    ['source', require('../tools/package-privacy.cts')],
    ['compiled-runtime', require(compiled)],
  ] as const) {
    for (const file of ['backup/graph-views.json', 'example.petpkg', 'data\\multi-chat\\workspace.json', 'update-state/selection.json', 'assets/ui/.DS_Store']) {
      assert.equal(privacy.isPrivate(file), true, `${label}: ${file}`);
    }
    assert.equal(privacy.included('docs/package-skills/desket-guide/SKILL.md', { engineOnly: true, currentRuntime: true, roleFree: true }), true, label);
    assert.equal(privacy.included('tools/package-privacy.cts', { engineOnly: true, currentRuntime: true, roleFree: true }), false, label);
  }
});

test('staged document checks detect broken anchors, orphan guides and missing example files', context => {
  const base = fs.realpathSync(os.tmpdir());
  const stage = fs.mkdtempSync(path.join(base, 'desket-guides-'));
  context.after(() => {
    assert.equal(path.dirname(fs.realpathSync(stage)), base);
    assert.ok(path.basename(stage).startsWith('desket-guides-'));
    fs.rmSync(stage, { recursive: true, force: true });
  });
  for (const file of AUTHOR_DOCS) {
    const target = path.join(stage, 'docs', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(__dirname, '../docs', file), target);
  }
  fs.copyFileSync(path.join(__dirname, '../LICENSE'), path.join(stage, 'LICENSE'));
  const index = path.join(stage, 'README.md');
  fs.writeFileSync(index, '[guide](docs/user-guide.md#missing-heading)', 'utf8');
  assert.throws(() => verifyDocuments(stage), /Broken heading/);
  fs.writeFileSync(index, '# Desket', 'utf8');
  assert.throws(() => verifyDocuments(stage), /Unreachable guide/);
  fs.unlinkSync(path.join(stage, 'docs/package-examples/character/payload/body.png'));
  assert.throws(() => verifyDocuments(stage), /body.png/);
});
