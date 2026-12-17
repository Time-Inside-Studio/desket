const { randomUUID } = require('node:crypto');
const core = require('./core-character-state.cjs');

module.exports = {
  ...core,
  createCharacterState: services => core.createCharacterState({ ...services, nextId: randomUUID }),
};
