const crypto = require('node:crypto');
const Core = require('../core-proactive-runtime.cjs');

function createProactiveRuntime(options: Record<string, any> = {}) {
  return Core.createProactiveRuntime({
    ...options,
    clock: options.clock || Date.now,
    createId: crypto.randomUUID,
    createController: () => new AbortController(),
    combineSignals: (...signals) => AbortSignal.any(signals),
  });
}

module.exports = { createProactiveRuntime };
