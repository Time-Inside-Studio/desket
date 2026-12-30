import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { buildDependencies, licenseFiles } from '../tools/native-license-notices';
import { packageLicense } from '../tools/bundle-mygo-dependencies';
import { bunLicenseNotices, staticLibraryChecklist, validateNotice } from '../tools/bun-license-notices';

test('native license inventory follows dependencies embedded in the executable', () => {
  const build = buildDependencies(
    'desket.exe: go1.27.3\n\tpath\tdesket-go/cmd/desket-go\n\tdep\tgithub.com/egoist/mygo\tv0.9.2\th1:hash\n',
  );
  assert.deepEqual(build, { version: 'go1.27.3', modules: [{ path: 'github.com/egoist/mygo', version: 'v0.9.2' }] });
  assert.throws(() => buildDependencies('desket.exe: go1.27.3\n'));
});

test('native license inventory includes notices and requires a license', () => {
  const directory = mkdtempSync(join(tmpdir(), 'desket-native-licenses-'));
  try {
    writeFileSync(join(directory, 'NOTICE'), 'notice');
    assert.throws(() => licenseFiles(directory));
    writeFileSync(join(directory, 'LICENSE'), 'license');
    writeFileSync(join(directory, 'PATENTS'), 'patents');
    writeFileSync(join(directory, 'README.md'), 'other');
    assert.deepEqual(licenseFiles(directory), { LICENSE: 'license', NOTICE: 'notice', PATENTS: 'patents' });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('dependency notice generation reads both SPDX and legacy licenses metadata', () => {
  assert.equal(packageLicense({ license: 'MIT' }), 'MIT');
  assert.equal(packageLicense({ licenses: [{ type: 'Apache-2.0' }] }), 'Apache-2.0');
  assert.equal(packageLicense({ licenses: [{ type: 'MIT' }, { type: 'MIT' }, { type: 'ISC' }] }), 'MIT OR ISC');
  assert.equal(packageLicense({}), undefined);
});

test('Bun notice verification enforces minimum version, verifies pinned releases, and supports newer releases', async () => {
  const bytes = Buffer.from('upstream notice');
  const hash = createHash('sha256').update(bytes).digest('hex');
  assert.doesNotThrow(() => validateNotice(bytes, hash));
  assert.throws(() => validateNotice(Buffer.from('changed'), hash), /does not match/);
  await assert.rejects(bunLicenseNotices('0.0.0', 'unknown'), /minimum supported version 1\.4\.4/);
  await assert.rejects(
    bunLicenseNotices('1.4.2', '744846f844374847c902b5e7fd59b4342a51ef99'),
    /minimum supported version 1\.4\.4/,
  );
  await assert.rejects(bunLicenseNotices('1.4.5', 'unknown'), /invalid revision/);
  const sampleNotice = `## Linked libraries\n\nBun statically links these libraries:\n\n| Library | License |\n|---------|---------|\n| [\`sample\`](https://example.com/source) | [MIT](https://example.com/license) |\n\n## Build\n\n- \`bun sync-webkit-source\`\n- \`bun run build:local\`\n`;
  const newerRevision = '1234567890abcdef1234567890abcdef12345678';
  const dynamicResult = await bunLicenseNotices(
    '1.4.5',
    newerRevision,
    async () => new Response(sampleNotice, { status: 200 }),
  );
  assert.equal(dynamicResult.metadata.version, '1.4.5');
  assert.equal(dynamicResult.metadata.revision, newerRevision);
  assert.equal(dynamicResult.metadata.reviewed, false);
  assert.equal(dynamicResult.metadata.noticeSha256, createHash('sha256').update(sampleNotice).digest('hex'));
  assert.equal(dynamicResult.staticLibraries.version, '1.4.5');
  assert.equal(dynamicResult.staticLibraries.components.length, 1);
});

test('the reviewed Bun revision builds offline and other revisions cannot reuse its notice', async () => {
  const offline = async () => {
    throw Error('network disabled');
  };
  const revision = '38afee6c84fcf48c0edb2466aa4b27d287a59c30';
  const result = await bunLicenseNotices('1.4.4', revision, offline);
  assert.equal(result.metadata.reviewed, true);
  assert.equal(result.metadata.noticeSha256, '362fe32c954ec829240bd7429c53d705eef08c6bfa45ffc2d02005f857cba4dd');
  assert.equal(result.staticLibraries.components.length, 54);
  assert.throws(() => validateNotice(result.notice.subarray(1), result.metadata.noticeSha256), /does not match/);
  await assert.rejects(bunLicenseNotices('1.4.4', 'a'.repeat(40), offline), /network disabled/);
  await assert.rejects(bunLicenseNotices('1.4.5', revision, offline), /network disabled/);
});

test('Bun static-library inventory carries repeatable source and relink review fields', () => {
  const notice = Buffer.from(
    `## Linked libraries\n\nBun statically links these libraries:\n\n| Library | License |\n|---------|---------|\n| [\`sample\`](https://example.com/source) | [MIT](https://example.com/license) |\n\n## Build\n\n- \`bun sync-webkit-source\`\n- \`bun run build:local\`\n`,
  );
  const inventory = staticLibraryChecklist(notice);
  assert.equal(inventory.components.length, 1);
  assert.deepEqual(inventory.components[0], {
    name: 'sample',
    source: 'https://example.com/source',
    declaredLicense: 'MIT',
    licenseSource: 'https://example.com/license',
    review: { sourceRevision: null, licenseTextFile: null, relinkMaterials: null, status: 'pending' },
  });
  assert.deepEqual(inventory.relinkInstructions.commands, ['bun sync-webkit-source', 'bun run build:local']);
  assert.throws(
    () => staticLibraryChecklist(Buffer.from('## Linked libraries\nBun statically links these libraries:')),
    /inventory or relink/,
  );
});
