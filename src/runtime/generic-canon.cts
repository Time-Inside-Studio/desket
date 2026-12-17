const crypto = require('node:crypto');
const core = require('./core-generic-canon.cjs');
function create(pack) {
  return core.create(pack, { hash: value => crypto.createHash('sha256').update(value).digest('hex') });
}
module.exports = { create };
