const contracts = require('./contracts.cjs');
const { createRuntimeRegistry } = require('./core-runtime.cjs');

class ProfileLeases {
  #registry = createRuntimeRegistry();

  acquire(binding) {
    for (const key of ['pack', 'profile', 'instance']) contracts.assert(key, binding[key]);
    if (binding.writable !== undefined && typeof binding.writable !== 'boolean') throw Error('Invalid writable flag');
    return this.#registry.acquire(binding);
  }
}

module.exports = { ProfileLeases };
