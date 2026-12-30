import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { access, readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { verifyRuntime } from './verify-mygo-runtime';

async function main() {
  const [runtimeArgument, deliveryArgument, outputName = 'runtime-verification.json'] = process.argv.slice(2);
  assert.ok(runtimeArgument && deliveryArgument, 'Provide a staged application and a remake delivery directory');
  assert.match(outputName, /^runtime-verification(?:-[a-z0-9-]+)?\.json$/);
  const runtime = await realpath(resolve(runtimeArgument));
  const delivery = await realpath(resolve(deliveryArgument));
  const output = join(delivery, outputName);
  const exists = await access(output).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );
  assert.equal(exists, false, 'Choose a new runtime verification report name');
  const executable = join(runtime, process.platform === 'win32' ? 'runtime.exe' : 'runtime');
  const runtimeHash = createHash('sha256')
    .update(await readFile(executable))
    .digest('hex');
  const report = JSON.parse(await readFile(join(delivery, 'report.json'), 'utf8'));
  const characterOnly = report.format === 'desket-character-resource-supplement';
  if (!characterOnly) assert.equal(report.format, 'desket-resource-remake-report');
  const expected: string[] = characterOnly
    ? report.packages.map((item: { packageId: string }) => item.packageId)
    : report.collection?.members;
  assert.ok(Array.isArray(expected) && expected.length);

  async function withinDelivery(file: string) {
    const target = await realpath(resolve(delivery, file));
    const location = relative(delivery, target);
    assert.ok(location && location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location));
    return target;
  }

  const members: Array<{
    characterId: string;
    version: string;
    archiveHash: string;
    firstRoleReadyMs: number | undefined;
  }> = [];
  for (const characterId of expected) {
    assert.match(characterId, /^jurodo\.[a-z]+$/);
    const matches = report.packages.filter((item: { packageId: string }) => item.packageId === characterId);
    assert.equal(matches.length, 1, `Expected one package for ${characterId}`);
    const item = matches[0];
    const archive = await withinDelivery(item.archive);
    const hash = createHash('sha256')
      .update(await readFile(archive))
      .digest('hex');
    assert.equal(hash, item.archiveHash, `Archive digest differs for ${characterId}`);
    const payload = await withinDelivery(join('projects', characterId.slice('jurodo.'.length), 'payload'));
    const manifest = JSON.parse(await readFile(join(payload, 'character-pack.json'), 'utf8'));
    assert.equal(manifest.characterId, characterId);
    assert.equal(manifest.packageVersion, item.version);
    const result = await verifyRuntime(runtime, payload, { archive });
    members.push({ characterId, version: item.version, archiveHash: hash, firstRoleReadyMs: result.firstRoleReadyMs });
    console.log(`Verified ${characterId}`);
  }
  assert.equal(new Set(members.map((item) => item.characterId)).size, expected.length);
  const result = { format: 'desket-resource-remake-runtime-verification', version: 1, runtimeHash, members };
  await writeFile(output, JSON.stringify(result, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  console.log(JSON.stringify({ verifiedMembers: members.length }));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
