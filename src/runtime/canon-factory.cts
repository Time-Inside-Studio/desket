const crypto = require('node:crypto');
const core = require('./core-canon-factory.cjs');
function createCanon({ pack }) {
  return core.createCanon({ pack, hash: value => crypto.createHash('sha256').update(value).digest('hex'), legacyStyle: () => process.argv.includes('--persona-style=legacy') });
}
module.exports = { createCanon };
