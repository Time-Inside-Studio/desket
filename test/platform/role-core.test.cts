const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createDesktopPlatform } = require('../../dist/runtime/platform/desktop-adapter.cjs');
const { createRoleDialogue } = require('../../dist/runtime/core-role-dialogue.cjs');
const { createComposition } = require('../../dist/runtime/composition.js');
const expression = require('../../dist/runtime/expression.js');
const { pack, interaction, createFixtureMood } = require('../fixtures/companion.cts');

test('desktop and embedded role assembly agree on the public package', () => {
  const platform = createDesktopPlatform({ pack });
  const context = { pack: pack.manifest };
  const options = {
    manifest: pack.manifest,
    platform: { readResource: key => platform.readResource(key, context) },
    boundaries: expression.boundaries,
    hash: value => createHash('sha256').update(value).digest('hex'),
  };
  const composition = createComposition({ rules: pack.read('appearanceRules'), expression });
  const desktop = createRoleDialogue({ ...options, composition });
  const embedded = createRoleDialogue(options);
  try {
    const settings = composition.defaults;
    const parts = interaction.availableParts(settings.pose);
    assert.ok(parts.length);
    assert.deepEqual(embedded.composition.defaults, settings);
    assert.deepEqual(embedded.interaction.availableParts(settings.pose), parts);
    assert.deepEqual(desktop.mood.table(), createFixtureMood().table());
    assert.deepEqual(embedded.dialogue.action({ settings }, 'hello'), desktop.dialogue.action({ settings }, 'hello'));
    assert.deepEqual(embedded.dialogue.partBank({ settings }, parts[0]), desktop.dialogue.partBank({ settings }, parts[0]));
    assert.equal(embedded.touchDialogue.buildPrompt({ part: parts[0] }), desktop.touchDialogue.buildPrompt({ part: parts[0] }));
    context.pack = { ...pack.manifest, packageVersion: 'stale' };
    assert.throws(() => createRoleDialogue(options), /identity-mismatch/);
  } finally {
    desktop.interaction.dispose();
    embedded.interaction.dispose();
    embedded.composition.dispose();
    composition.dispose();
  }
});
