const { PackageRegistry } = require('../../dist/runtime/platform/package-registry.cjs');
const { createLifecycle } = require('../../dist/runtime/platform/package-lifecycle.cjs');

const [root, contentHash, stopAt] = process.argv.slice(2);
const registry = new PackageRegistry(root, {
  hostVersion: '0.3.0-preview.8',
  hooks: {
    async phase(phase: string) {
      if (phase !== stopAt) return;
      setInterval(() => {}, 1_000);
      process.send?.({ phase });
      await new Promise(() => {});
    },
  },
});

createLifecycle(registry).uninstall(contentHash, registry.state.generation).catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
