const test = require('node:test'),
  assert = require('node:assert/strict'),
  privacy = require('../tools/package-privacy.cts');
test('archive reader ships only its public guide and shared graph annotations remain private', () => {
  const publicFiles: string[] = [
    'dist/runtime/character-archive.cjs',
    'dist/runtime/character-archive-panel.js',
    'docs/character-archive.md',
  ];
  for (const file of publicFiles) assert.equal(privacy.included(file), true, file);
  assert.equal(privacy.included('docs/platform-archive-mvp-20261115.md'), false);
  assert.ok(
    privacy
      .findings(
        'assets/renamed.json',
        Buffer.from(JSON.stringify({ format: 'pet-graph-profile-overrides', version: 1, entries: [] })),
      )
      .includes('private-graph-profiles'),
  );
});
