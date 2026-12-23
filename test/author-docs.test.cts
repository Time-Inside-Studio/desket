const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AUTHOR_DOCS, PC_DELIVERY_DOCS, included, findings } = require('../tools/package-privacy.cts');

test('offline author documentation includes its linked guides, examples, schemas and SDK', () => {
  const docs = path.resolve(__dirname, '../docs');
  for (const file of AUTHOR_DOCS) {
    const absolute = path.join(docs, file);
    assert.ok(fs.statSync(absolute).isFile(), file);
    assert.equal(included('docs/' + file, { currentRuntime: true, roleFree: true }), true, file);
    assert.equal(included('docs/' + file, { engineOnly: true, currentRuntime: true, roleFree: true }), PC_DELIVERY_DOCS.has(file), file);
    assert.deepEqual(findings('docs/' + file, fs.readFileSync(absolute)), [], file);
    if (!file.endsWith('.md')) continue;
    const text = fs.readFileSync(absolute, 'utf8');
    for (const match of text.matchAll(/\]\(([^)]+)\)/g)) {
      const target = match[1];
      if (/^(?:https?:|mailto:|#)/.test(target)) continue;
      const [relative, anchor] = target.split('#');
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), decodeURIComponent(relative)));
      assert.ok(AUTHOR_DOCS.has(resolved), `${file}: ${target}`);
      if (PC_DELIVERY_DOCS.has(file)) assert.ok(PC_DELIVERY_DOCS.has(resolved), `PC delivery skill link must stay self-contained: ${file} -> ${target}`);
      if (anchor && resolved.endsWith('.md')) {
        const headings = fs.readFileSync(path.join(docs, resolved), 'utf8').match(/^#{1,6}\s+.+$/gm) || [];
        const slugs = headings.map(heading => heading.replace(/^#+\s+/, '').toLowerCase()
          .replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-'));
        assert.ok(slugs.includes(decodeURIComponent(anchor).toLowerCase()), `${file}: ${target}`);
      }
    }
  }
  for (const name of ['character','collection','media','animation','theme','counter','summary','task','settings','scoped-storage','provider','provider-client','interaction']) {
    assert.ok(AUTHOR_DOCS.has(`package-examples/${name}/manifest.json`), name);
    assert.ok([...AUTHOR_DOCS].some(file => file.startsWith(`package-examples/${name}/payload/`)), name);
    const manifest = JSON.parse(fs.readFileSync(path.join(docs, 'package-examples', name, 'manifest.json'), 'utf8'));
    assert.doesNotThrow(() => require('../dist/runtime/platform/package-contract.cjs').compatible(manifest, { hostVersion: require('../package.json').version }), name);
  }
  for (const file of ['package-schemas-v4.json','package-sdk/pet-sdk.d.ts','package-examples/LICENSE','package-skills/desket-pack/SKILL.md']) {
    assert.ok(AUTHOR_DOCS.has(file), file);
  }
  for (const file of ['package-schemas-v4.json','package-examples/LICENSE','package-examples/character/manifest.json','package-examples/collection/manifest.json','package-skills/desket-guide/SKILL.md']) {
    assert.ok(PC_DELIVERY_DOCS.has(file), file);
  }
});
