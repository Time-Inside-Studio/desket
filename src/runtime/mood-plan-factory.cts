const { createMood } = require('./core-mood-plan.cjs');
const { boundaries } = require('./expression.js');
module.exports = { createMood: services => createMood({ ...services, boundaries }) };
