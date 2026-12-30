const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

const stage = process.argv[2];
const load = createRequire(path.join(stage, 'package.json'));
const native = load('./dist/vendor/@koromix/koffi-' + process.platform + '-' + process.arch + '/index.js');
assert.equal(load('./dist/vendor/koffi/src/koffi/index.cjs').default, native);
if (process.platform === 'darwin' || process.platform === 'win32') {
  const { createSafeStorage } = require('../../sidecar/safe-storage.ts');
  assert.equal(createSafeStorage(stage, true).isEncryptionAvailable(), true);
}
