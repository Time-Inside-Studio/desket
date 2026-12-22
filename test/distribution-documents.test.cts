const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { verifyDocuments } = require('../tools/distribution-documents.cts');
const { AUTHOR_DOCS, included } = require('../tools/package-privacy.cts');
const policy = require('../tools/source-package-policy.cts');

test('the public index reaches all distributed guides and 13 editable examples', () => {
  const root = path.resolve(__dirname, '..');
  const guides = [...AUTHOR_DOCS].filter(file => file.endsWith('.md'));
  assert.ok(guides.includes('contributing/README.md'));
  assert.ok(guides.includes('contributing/release.md'));
  assert.deepEqual(verifyDocuments(root), { documents: guides.length + 1, authorFiles: AUTHOR_DOCS.size, examples: 13 });
  assert.equal(verifyDocuments(path.join(root, 'docs'), true).documents, guides.length);
  for (const file of ['docs/desket-refactor-plan.md', 'docs/main-window-design.md']) {
    assert.equal(included(file, { currentRuntime: true, roleFree: true }), false);
    assert.equal(policy.included(file), false);
  }
});

test('source-only and desktop-only privacy checks share the same path rules', context => {
  const base = fs.realpathSync(os.tmpdir());
  const stage = fs.mkdtempSync(path.join(base, 'desket-paths-'));
  context.after(() => {
    assert.equal(path.dirname(fs.realpathSync(stage)), base);
    assert.ok(path.basename(stage).startsWith('desket-paths-'));
    fs.rmSync(stage, { recursive: true, force: true });
  });
  for (const rules of ['src/shared/contracts/data-paths.ts', 'dist/runtime/platform/data-paths.cjs']) {
    const directory = path.join(stage, rules.split('/')[0]);
    for (const file of ['tools/package-privacy.cts', 'tools/public-toolbar-badges.json', 'tools/runtime-sources.json', 'src/desktop/renderer-pages.json', rules]) {
      const target = path.join(directory, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(__dirname, '..', file), target);
    }
    const privacy = require(path.join(directory, 'tools/package-privacy.cts'));
    for (const file of ['backup/graph-views.json', 'example.petpkg', 'data\\multi-chat\\workspace.json', 'update-state/selection.json']) {
      assert.equal(privacy.isPrivate(file), true, `${rules}: ${file}`);
    }
    assert.equal(privacy.included('docs/user-guide.md'), true);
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
  const index = path.join(stage, 'README.md');
  fs.writeFileSync(index, '[guide](docs/user-guide.md#missing-heading)', 'utf8');
  assert.throws(() => verifyDocuments(stage), /Broken heading/);
  fs.writeFileSync(index, '# Desket', 'utf8');
  assert.throws(() => verifyDocuments(stage), /Unreachable guide/);
  fs.unlinkSync(path.join(stage, 'docs/package-examples/character/payload/body.png'));
  assert.throws(() => verifyDocuments(stage), /body.png/);
});
