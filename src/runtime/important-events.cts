const crypto = require('node:crypto');
const Core = require('./core-important-events.cjs');

module.exports = {
  ...Core,
  event: (input, old = {}, confirmed = true) => Core.event(input, old, confirmed, crypto.randomUUID),
};
