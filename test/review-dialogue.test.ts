import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { parseCsv, sourceIndex } from '../tools/remake-resource-packages.ts';
import { continuationIds, generateReviewSheets } from '../tools/review-dialogue.ts';
import { createHash } from 'node:crypto';

const temporaryRoots: string[] = [];
after(() => {
  for (const root of temporaryRoots) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'dialogue-review-'));
  temporaryRoots.push(root);
  const remake = join(root, 'remake');
  const role = join(remake, 'projects', 'synthetic', 'payload');
  mkdirSync(role, { recursive: true });
  const csvPath = join(root, 'Message.csv');
  const csv =
    [
      ['メッセージID', 'キャラ', '日本語', '英語', '簡体', '繁体'],
      ['Message_1', '角色', '你好', 'Hello', '你好', '你好'],
      ['Message_1_', '', '世界', ' world', '世界', '世界'],
      ['Message_2', '', '=formula', '', '', ''],
    ]
      .map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(','))
      .join('\r\n') + '\r\n';
  writeFileSync(csvPath, '\uFEFF' + csv, 'utf8');
  const hash = createHash('sha256').update(readFileSync(csvPath)).digest('hex');
  writeFileSync(join(role, 'character-pack.json'), JSON.stringify({ entrypoints: { facts: 'facts.json' } }));
  writeFileSync(
    join(role, 'facts.json'),
    JSON.stringify({
      evidence: {
        Message_1: {
          sourceIds: ['Message_1', 'Message_1_'],
          actor: '角色',
          ja: '你好\n世界',
          en: 'Hello\n world',
          zhHans: '你好\n世界',
          zhHant: '你好\n世界',
        },
      },
    }),
  );
  const record = {
    packageId: 'jurodo.synthetic',
    id: 'Message_1',
    actor: '角色',
    ja: '你好',
    en: 'Hello',
    zhHans: '你好',
    zhHant: '你好',
    mapReferences: ['Map001.json event=1'],
    speakerReview: 'pending',
    semanticReview: 'pending',
    branchReview: 'pending',
    sourceReview: 'pending',
    decision: 'pending',
  };
  writeFileSync(
    join(remake, 'dialogue-review-checklist.json'),
    JSON.stringify({
      source: { csv: 'Message.csv', sha256: hash },
      packages: [{ packageId: 'jurodo.synthetic', candidateCount: 1, records: [record] }],
    }),
  );
  writeFileSync(
    join(remake, 'report.json'),
    JSON.stringify({
      source: { sha256: hash },
      packages: [{ packageId: 'jurodo.synthetic', conflicts: [{ id: 'Message_1', reason: 'legacy-continuation' }] }],
    }),
  );
  return { root, remake, csvPath, output: join(root, 'review-output') };
}

describe('dialogue review evidence', () => {
  it('includes subsequent continuation rows when resolving a root id', () => {
    const source = sourceIndex(
      '\uFEFFメッセージID,キャラ,日本語,英語,簡体,繁体\nMessage_1,角色,你好,Hello,你好,你好\nMessage_1_,,世界, world,世界,世界',
    );
    assert.deepEqual(continuationIds('Message_1', source), ['Message_1', 'Message_1_']);
    assert.deepEqual(continuationIds('Message_1_', source), ['Message_1', 'Message_1_']);
  });

  it('generates role worksheets from isolated synthetic input data', () => {
    const { remake, csvPath, output } = fixture();
    const summary = generateReviewSheets({
      checklistPath: join(remake, 'dialogue-review-checklist.json'),
      reportPath: join(remake, 'report.json'),
      csvPath,
      projectsPath: join(remake, 'projects'),
      outputPath: output,
    });
    assert.equal(summary.candidateCount, 1);
    assert.equal(summary.packages[0].count, 1);
    assert.equal(summary.legacyContinuationConflictCount, 1);
    const csvBytes = readFileSync(join(output, summary.packages[0].file));
    assert.equal(csvBytes.subarray(0, 3).toString('hex'), 'efbbbf');
    const rows = parseCsv(csvBytes.toString('utf8'));
    assert.equal(rows[1][2], '["Message_1","Message_1_"]');
    assert.equal(rows[1][10], '首行');
    assert.equal(rows[1][11], '待复核');
    assert.equal(readFileSync(join(output, 'summary.json'), 'utf8').includes('19878'), false);
  });

  it('preserves an existing output directory and rejects escaping facts paths', () => {
    const { remake, csvPath, output, root } = fixture();
    mkdirSync(output);
    writeFileSync(join(output, 'review-notes.csv'), 'existing review');
    assert.throws(
      () =>
        generateReviewSheets({
          checklistPath: join(remake, 'dialogue-review-checklist.json'),
          reportPath: join(remake, 'report.json'),
          csvPath,
          projectsPath: join(remake, 'projects'),
          outputPath: output,
        }),
      /already exists/,
    );
    assert.equal(readFileSync(join(output, 'review-notes.csv'), 'utf8'), 'existing review');

    const rolePack = join(remake, 'projects', 'synthetic', 'payload', 'character-pack.json');
    writeFileSync(rolePack, JSON.stringify({ entrypoints: { facts: '../../outside.json' } }));
    assert.throws(
      () =>
        generateReviewSheets({
          checklistPath: join(remake, 'dialogue-review-checklist.json'),
          reportPath: join(remake, 'report.json'),
          csvPath,
          projectsPath: join(remake, 'projects'),
          outputPath: resolve(root, 'new-output'),
        }),
      /escapes role payload/,
    );
  });
});
