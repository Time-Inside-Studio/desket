const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function temporary(context, prefix) {
  assert.match(prefix, /^[a-z0-9-]+-$/i);
  const root = fs.realpathSync(os.tmpdir());
  const directory = fs.mkdtempSync(path.join(root, prefix));
  context.after(() => {
    const target = fs.realpathSync(directory);
    assert.equal(path.dirname(target).toLowerCase(), root.toLowerCase());
    assert.ok(path.basename(target).startsWith(prefix));
    fs.rmSync(target, { recursive: true, force: true });
  });
  return directory;
}

module.exports = { temporary };
