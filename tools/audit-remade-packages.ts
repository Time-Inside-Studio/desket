import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const require = createRequire(import.meta.url);
const Archive = require('../dist/runtime/platform/package-archive.cjs');

async function main() {
  if (!process.argv[2]) throw Error('Provide the remake delivery directory');
  const delivery = realpathSync(resolve(process.argv[2]));
  const outputName = process.argv[3] || 'content-diff.json';
  assert.match(outputName, /^content-diff(?:-[a-z0-9-]+)?\.json$/);
  const reportOutput = join(delivery, outputName);
  assert.equal(existsSync(reportOutput), false, 'Choose a new content-diff report name');
  const report = JSON.parse(readFileSync(join(delivery, 'report.json'), 'utf8'));
  assert.equal(report.format, 'desket-resource-remake-report');
  const packages = [];
  for (const item of report.packages) {
    const output = resolve(delivery, item.archive),
      location = relative(delivery, output);
    assert.ok(location && location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location));
    const original = await Archive.verify(item.sourceArchive),
      rebuilt = await Archive.verify(output);
    assert.equal(original.archiveHash, item.sourceArchiveHash);
    assert.equal(rebuilt.archiveHash, item.archiveHash);
    assert.equal(original.manifest.packageId, rebuilt.manifest.packageId);
    assert.equal(original.manifest.publisherId, rebuilt.manifest.publisherId);
    const before = new Map<string, any>(original.index.map((row: any) => [row.path, row]));
    const after = new Map<string, any>(rebuilt.index.map((row: any) => [row.path, row]));
    const added = [...after.keys()].filter((file) => !before.has(file));
    const removed = [...before.keys()].filter((file) => !after.has(file));
    const modified = [...before.keys()].filter(
      (file) => after.has(file) && before.get(file).sha256 !== after.get(file).sha256,
    );
    const mediaChanges = [...modified, ...removed].filter((file) =>
      /\.(?:png|jpe?g|webp|gif|ogg|wav|mp3)$/i.test(file),
    );
    assert.deepEqual(mediaChanges, [], `${item.packageId}: existing media changed`);
    assert.deepEqual(removed, [], `${item.packageId}: source files were removed`);
    packages.push({
      packageId: item.packageId,
      originalFiles: before.size,
      rebuiltFiles: after.size,
      unchanged: before.size - modified.length,
      modified,
      added,
      removed,
      mediaChanges,
    });
  }
  const result = { format: 'desket-resource-remake-content-diff', version: 1, packages };
  writeFileSync(reportOutput, JSON.stringify(result, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  console.log(
    JSON.stringify({
      packages: packages.length,
      unchanged: packages.reduce((sum, item) => sum + item.unchanged, 0),
      modified: packages.reduce((sum, item) => sum + item.modified.length, 0),
      added: packages.reduce((sum, item) => sum + item.added.length, 0),
    }),
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
