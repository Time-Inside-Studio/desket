const crypto = require('node:crypto');
const Core = require('../core-reminders-runtime.cjs');

function createReminderRuntime(options: Record<string, any> = {}) {
  return Core.createReminderRuntime({
    ...options,
    clock: options.clock || Date.now,
    createId: crypto.randomUUID,
    createController: () => new AbortController(),
  });
}

module.exports = { createReminderRuntime };
