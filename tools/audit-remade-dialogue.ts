import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseCandidateArchive } from './remake-resource-packages.ts';

async function main() {
  if (!process.argv[2] || !process.argv[3])
    throw Error('Provide a remake delivery directory and a new checklist output path');
  const delivery = realpathSync(resolve(process.argv[2]));
  const output = resolve(process.argv[3]);
  assert.equal(existsSync(output), false, 'Choose a new checklist output path');
  function readProjectFile(...parts: string[]) {
    const file = realpathSync(resolve(delivery, ...parts));
    const location = relative(delivery, file);
    assert.ok(location && location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location));
    return readFileSync(file, 'utf8');
  }
  const report = JSON.parse(readProjectFile('report.json'));
  assert.equal(report.format, 'desket-resource-remake-report');
  assert.equal(report.packages.length, 9, 'Expected eight character packages and one collection');
  assert.equal(new Set(report.collection.members).size, 8);
  assert.deepEqual(
    report.packages.map((item) => item.packageId).sort(),
    [...report.collection.members, 'jurodo.collection'].sort(),
  );
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  const packages = [];
  for (const item of report.packages) {
    assert.match(item.packageId, /^jurodo\.[a-z]+$/);
    const projectName = item.packageId.slice('jurodo.'.length);
    const project = JSON.parse(readProjectFile('projects', projectName, 'project.json'));
    assert.equal(project.manifest.packageId, item.packageId);
    assert.equal(project.manifest.publisherId, item.publisherId);
    assert.equal(project.manifest.version, item.version);
    if (projectName === 'collection') {
      assert.equal(project.manifest.packageType, 'collection');
      assert.equal(item.candidateCount, 0);
      packages.push({ packageId: item.packageId, candidateCount: 0, locatedCount: 0, records: [] });
      continue;
    }
    assert.equal(project.manifest.packageType, 'character');
    const root = join('projects', projectName, 'payload');
    const character = JSON.parse(readProjectFile(root, 'character-pack.json'));
    assert.equal(character.characterId, item.packageId);
    assert.equal(character.packageVersion, item.version);
    const archive: { files: { id: string; file: string }[] } = JSON.parse(
      readProjectFile(root, character.entrypoints.archive),
    );
    const records = archive.files
      .filter((file) => file.id.startsWith('source-candidates-'))
      .flatMap((file) => {
        const text = readProjectFile(root, file.file);
        assert.equal(text.split(/\r?\n/, 2)[1], `来源：Message.csv；SHA-256：${report.source.sha256}`);
        return parseCandidateArchive(text);
      })
      .map((record) => ({ ...record, packageId: item.packageId }));
    assert.equal(records.length, item.candidateCount, `${item.packageId}: candidate count differs from report`);
    packages.push({
      packageId: item.packageId,
      candidateCount: records.length,
      locatedCount: records.filter((record) => record.mapReferences.length > 0).length,
      records,
    });
  }
  const checklist = {
    format: 'desket-dialogue-human-review-checklist',
    version: 1,
    source: { csv: report.source.csv, sha256: report.source.sha256, maps: report.source.maps || [] },
    reviewGuide: {
      speaker: 'Compare Actor with the event speaker and surrounding dialogue.',
      semantic: 'Read adjacent event commands and identify the scene meaning.',
      branch: 'Resolve page conditions and nested branch/choice commands in game context.',
      source: 'Record the exact source file and message ID used for this judgment.',
      decision: 'Mark confirmed, rejected, or needs-context only after the reviews above.',
    },
    statusLegend: ['pending', 'confirmed', 'rejected', 'needs-context'],
    packages,
  };
  writeFileSync(output, JSON.stringify(checklist, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  console.log(
    JSON.stringify({
      output,
      packages: packages.length,
      candidates: packages.reduce((sum, item) => sum + item.candidateCount, 0),
      located: packages.reduce((sum, item) => sum + item.locatedCount, 0),
      pending: packages.reduce(
        (sum, item) => sum + item.records.filter((record) => record.decision === 'pending').length,
        0,
      ),
    }),
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
