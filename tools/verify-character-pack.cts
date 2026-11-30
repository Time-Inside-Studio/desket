// @ts-nocheck — Existing JavaScript contracts need explicit types.
const tool = require('../dist/tools/verify-character-pack.cjs');
module.exports = { verify: tool.verify };
if (require.main === module) tool.run();
