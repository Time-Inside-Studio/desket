import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { verifyDocuments } = require('./distribution-documents.cts');

function run(executable: string, cwd: string, args: string[]) {
  const result = spawnSync(executable, ['package', ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  if (result.error || result.status !== 0)
    throw Error(`Offline ${args[0]} failed: ${result.stderr || result.error?.message}`);
  return JSON.parse(result.stdout);
}

function main() {
  if (!process.argv[2]) throw Error('Provide the desktop distribution directory');
  const distribution = realpathSync(resolve(process.argv[2]));
  const executable = join(distribution, process.platform === 'win32' ? 'runtime.exe' : 'runtime');
  assert.ok(existsSync(executable));
  const inventory = verifyDocuments(distribution);
  const guide = run(executable, distribution, ['guide']);
  assert.deepEqual(guide.cli, [executable, 'package']);
  assert.equal(guide.skill, join(distribution, 'docs/package-skills/desket-guide/SKILL.md'));
  assert.ok(guide.prompt.includes(guide.skill));
  const tempBase = realpathSync(tmpdir()),
    temporary = mkdtempSync(join(tempBase, 'desket-offline-author-'));
  try {
    const project = (name: string) => {
      const directory = join(temporary, name);
      cpSync(join(distribution, 'docs/package-examples', name), directory, { recursive: true });
      const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
      const file = join(directory, 'project.json');
      writeFileSync(
        file,
        JSON.stringify({ format: 'pet-package-manager-project', version: 1, source: 'payload', manifest }) + '\n',
        { encoding: 'utf8', flag: 'wx' },
      );
      return { directory, manifest, file };
    };
    const results = [];
    for (const name of ['character', 'collection']) {
      const sample = project(name),
        archive = join(temporary, name + '.petpkg');
      run(executable, distribution, ['check', '--project=' + sample.file]);
      const packed = run(executable, distribution, ['pack', '--project=' + sample.file, '--output=' + archive]);
      const verified = run(executable, distribution, ['verify', '--archive=' + archive]);
      assert.equal(packed.contentHash, verified.contentHash);
      assert.equal(packed.archiveHash, verified.archiveHash);
      results.push({ name, packageId: verified.manifest.packageId, trust: verified.trust.status });
    }
    const plugin = project('counter'),
      pair = generateKeyPairSync('ed25519'),
      key = join(temporary, 'temporary-private.pem');
    const publisher = join(temporary, 'publisher.json'),
      keyId = 'example.offline.key',
      archive = join(temporary, 'counter.petpkg');
    writeFileSync(key, pair.privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx' });
    writeFileSync(
      publisher,
      JSON.stringify({
        keyId,
        publisherId: plugin.manifest.publisherId,
        publicKey: pair.publicKey.export({ format: 'pem', type: 'spki' }),
      }) + '\n',
      { encoding: 'utf8', flag: 'wx' },
    );
    run(executable, distribution, ['check', '--project=' + plugin.file]);
    run(executable, distribution, [
      'test',
      '--project=' + plugin.file,
      '--permissions=storage.read,storage.write,ui.contribute',
      '--command=example.counter.next',
    ]);
    const packed = run(executable, distribution, [
      'pack',
      '--project=' + plugin.file,
      '--output=' + archive,
      '--key=' + key,
      '--key-id=' + keyId,
    ]);
    const verified = run(executable, distribution, ['verify', '--archive=' + archive, '--publisher=' + publisher]);
    assert.equal(packed.contentHash, verified.contentHash);
    assert.equal(packed.archiveHash, verified.archiveHash);
    assert.equal(verified.trust.status, 'trusted');
    results.push({ name: 'counter', packageId: verified.manifest.packageId, trust: verified.trust.status });
    console.log(JSON.stringify({ ...inventory, results }));
  } finally {
    const checked = realpathSync(temporary);
    assert.equal(dirname(checked).toLowerCase(), tempBase.toLowerCase());
    assert.ok(basename(checked).startsWith('desket-offline-author-'));
    rmSync(checked, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error: any) {
  console.error(error.message);
  process.exitCode = 1;
}
