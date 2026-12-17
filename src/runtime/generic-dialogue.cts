const { create: createGenericDialogue } = require('./dialogue-factory.cjs');

function create(pack, canon, { interaction = require('./interaction.js') } = {}) {
  return createGenericDialogue(pack, canon, { interaction });
}

module.exports = { create };
