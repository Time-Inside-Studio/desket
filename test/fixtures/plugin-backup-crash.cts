const fs = require('node:fs');
const path = require('node:path');
const { PackageRegistry } = require('../../dist/runtime/platform/package-registry.cjs');
const { restoreOne } = require('../../dist/runtime/platform/package-plugin-backup-restore.cjs');

const [root, stopAt] = process.argv.slice(2);
const registry = new PackageRegistry(path.join(root, 'data'), {
  hostVersion: '0.3.0-preview.8',
  hooks: {
    async phase(phase) {
      if (phase !== stopAt) return;
      setInterval(() => {}, 1000);
      process.send?.({ phase });
      await new Promise(() => {});
    },
  },
});
new (require('../../dist/runtime/platform/package-plugin-host.cjs').PackagePluginHost)(registry);
const archive = JSON.parse(fs.readFileSync(path.join(root, 'archive.json'), 'utf8'));
restoreOne({ registry, archive, packageId: 'test.plugin', generation: registry.state.generation, identities: () => ({ characterIds: [], profileIds: [] }) })
  .catch(error => { console.error(error); process.exitCode = 1; });
