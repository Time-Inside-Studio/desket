// Compatibility snapshot for legacy callers. Explicit runtimes use the factory.
module.exports=require('./resource-presets-factory.cjs').createPresets(require('./character-pack.cjs').active());
