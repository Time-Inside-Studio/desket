import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { resolveEvidence, sourceIndex, type CandidateReview } from './remake-resource-packages.ts';

type ChecklistRecord = CandidateReview & { packageId: string };
type ChecklistGroup = { packageId: string; candidateCount?: number; locatedCount?: number; records: ChecklistRecord[] };
type Checklist = { source: { csv: string; sha256: string }; packages: ChecklistGroup[] };
type RemakeReport = {
  source: { sha256: string };
  packages: Array<{ packageId: string; conflicts: Array<{ id: string; reason: string }> }>;
};
type CharacterPack = { entrypoints: { facts?: string } };
type FactEvidence = {
  id?: string;
  sourceIds?: string[];
  actor?: string;
  ja?: string;
  zhHans?: string;
  zhHant?: string;
  en?: string;
};

const headers = [
  'packageId',
  'sourceId',
  'sourceIds',
  'speaker',
  'zhHans',
  'zhHant',
  'ja',
  'en',
  'mapLocations',
  'category',
  'continuation',
  'speakerReview',
  'semanticReview',
  'branchReview',
  'sourceReview',
  'decision',
  'notes',
];

function cell(value: unknown): string {
  let text = value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function classify(record: ChecklistRecord): string {
  const references = record.mapReferences;
  if (references.some((reference) => /\bbranchCommands=/.test(reference))) return 'branch';
  if (!references.length) return 'missing-location';
  if (references.length > 1) return 'multiple-locations';
  return 'ordinary';
}

export function continuationIds(id: string, source: ReturnType<typeof sourceIndex>): string[] {
  const rootId = id.replace(/_+$/, '');
  if (!source.rows.has(rootId)) return [id];
  const ids = [rootId];
  for (let index = 1; source.rows.has(rootId + '_'.repeat(index)); index++) ids.push(rootId + '_'.repeat(index));
  return ids;
}

function pathIsWithin(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

function assertDisjointOutput(outputPath: string, inputPaths: string[]): void {
  for (const inputPath of inputPaths) {
    if (pathIsWithin(inputPath, outputPath) || pathIsWithin(outputPath, inputPath)) {
      throw Error('Output directory must be separate from all input paths');
    }
  }
  if (existsSync(outputPath))
    throw Error('Output directory already exists; choose a new directory to preserve review data');
}

function resolveRolePath(projectsPath: string, packageId: string): string {
  const prefix = 'jurodo.';
  if (!packageId.startsWith(prefix) || !/^[a-zA-Z0-9._-]+$/.test(packageId.slice(prefix.length)))
    throw Error(`Invalid package id: ${packageId}`);
  const projectsRoot = realpathSync(projectsPath);
  const rolePath = resolve(projectsRoot, packageId.slice(prefix.length));
  if (!pathIsWithin(projectsRoot, rolePath)) throw Error(`Package path escapes project directory: ${packageId}`);
  return rolePath;
}

function readRoleFacts(
  projectsPath: string,
  packageId: string,
): { facts: { evidence?: Record<string, FactEvidence> } | null; directory: string } {
  const directory = resolveRolePath(projectsPath, packageId);
  const packPath = join(directory, 'payload/character-pack.json');
  const pack = JSON.parse(readFileSync(packPath, 'utf8')) as CharacterPack;
  if (!pack.entrypoints.facts) return { facts: null, directory };
  const factsPath = resolve(directory, 'payload', pack.entrypoints.facts);
  if (!pathIsWithin(resolve(directory, 'payload'), factsPath))
    throw Error(`Facts path escapes role payload: ${packageId}`);
  const payloadRealPath = realpathSync(resolve(directory, 'payload'));
  const factsRealPath = realpathSync(factsPath);
  if (!pathIsWithin(payloadRealPath, factsRealPath)) throw Error(`Facts path escapes role payload: ${packageId}`);
  return {
    facts: JSON.parse(readFileSync(factsRealPath, 'utf8')) as { evidence?: Record<string, FactEvidence> },
    directory,
  };
}

export function verifyContinuationConflicts(
  report: RemakeReport,
  projects: string,
  source: ReturnType<typeof sourceIndex>,
) {
  const factsByPackage = new Map<string, ReturnType<typeof readRoleFacts>>();
  const failed: string[] = [];
  let count = 0;
  for (const item of report.packages) {
    if (!item.conflicts.length) continue;
    let roleData = factsByPackage.get(item.packageId);
    if (!roleData) {
      roleData = readRoleFacts(projects, item.packageId);
      factsByPackage.set(item.packageId, roleData);
    }
    for (const conflict of item.conflicts) {
      count++;
      const entry = roleData.facts?.evidence?.[conflict.id];
      const ids = entry?.sourceIds;
      if (!ids || ids.length < 2 || ids.some((id, index) => id !== conflict.id + '_'.repeat(index))) {
        failed.push(conflict.id);
        continue;
      }
      const resolved = resolveEvidence(conflict.id, entry!, source);
      if (
        'reason' in resolved ||
        entry?.actor !== resolved.actor ||
        !(['ja', 'zhHans', 'zhHant', 'en'] as const).every((language) => entry?.[language] === resolved[language])
      )
        failed.push(conflict.id);
    }
  }
  if (failed.length) throw Error(`Legacy continuation evidence mismatch: ${failed.length}`);
  return count;
}

export function generateReviewSheets(options: {
  checklistPath: string;
  reportPath: string;
  csvPath: string;
  projectsPath: string;
  outputPath: string;
}) {
  const outputPath = resolve(options.outputPath);
  const checklistPath = resolve(options.checklistPath);
  const reportPath = resolve(options.reportPath);
  const csvPath = resolve(options.csvPath);
  const projectsPath = resolve(options.projectsPath);
  assertDisjointOutput(outputPath, [dirname(checklistPath), dirname(reportPath), csvPath, projectsPath]);

  const csvBytes = readFileSync(csvPath);
  const csvHash = createHash('sha256').update(csvBytes).digest('hex');
  const checklist = JSON.parse(readFileSync(checklistPath, 'utf8')) as Checklist;
  const report = JSON.parse(readFileSync(reportPath, 'utf8')) as RemakeReport;
  if (csvHash !== checklist.source.sha256 || csvHash !== report.source.sha256)
    throw Error('Source CSV SHA-256 differs from the remake records');
  const source = sourceIndex(csvBytes.toString('utf8'));
  const continuedConflicts = verifyContinuationConflicts(report, projectsPath, source);
  const records = checklist.packages.flatMap((group) => group.records);
  const checklistCount = checklist.packages.reduce((sum, group) => {
    if (group.candidateCount !== undefined && group.candidateCount !== group.records.length) {
      throw Error(`Checklist candidate count mismatch for ${group.packageId}`);
    }
    return sum + group.records.length;
  }, 0);
  if (records.length !== checklistCount) throw Error('Checklist candidate count differs from role record totals');
  const byPackage = new Map<string, ChecklistRecord[]>();
  let continued = 0;
  const categoryCounts: Record<string, number> = {};
  for (const record of records) {
    const resolved = resolveEvidence(record.id, { ...record, sourceIds: [record.id] }, source);
    if ('reason' in resolved) throw Error(`Source evidence mismatch for ${record.id}: ${resolved.reason}`);
    if (
      ['actor', 'ja', 'zhHans', 'zhHant', 'en'].some(
        (key) => record[key as keyof ChecklistRecord] !== resolved[key as keyof typeof resolved],
      )
    ) {
      throw Error(`Candidate fields differ from source CSV: ${record.id}`);
    }
    const previous = byPackage.get(record.packageId) || [];
    previous.push(record);
    byPackage.set(record.packageId, previous);
    const category = classify(record);
    categoryCounts[category] = (categoryCounts[category] || 0) + 1;
    if (record.id.endsWith('_')) continued++;
  }

  mkdirSync(outputPath, { recursive: false });
  const packages: Array<{ packageId: string; count: number; categories: Record<string, number>; file: string }> = [];
  for (const [packageId, entries] of byPackage) {
    const roleCounts: Record<string, number> = {};
    const rows =
      [
        headers,
        ...entries.map((record) => {
          const category = classify(record);
          roleCounts[category] = (roleCounts[category] || 0) + 1;
          const ids = continuationIds(record.id, source);
          return [
            packageId,
            record.id,
            ids,
            record.actor,
            record.zhHans,
            record.zhHant,
            record.ja,
            record.en,
            record.mapReferences,
            category,
            record.id.endsWith('_') ? '续行' : ids.length > 1 ? '首行' : '单条',
            '待复核',
            '待复核',
            '待复核',
            '待复核',
            '待复核',
            '',
          ];
        }),
      ]
        .map((row) => row.map(cell).join(','))
        .join('\r\n') + '\r\n';
    const file = `${packageId.replaceAll('.', '-')}.csv`;
    writeFileSync(join(outputPath, file), '\uFEFF' + rows, { encoding: 'utf8', flag: 'wx' });
    packages.push({ packageId, count: entries.length, categories: roleCounts, file });
  }
  const summary = {
    format: 'desket-dialogue-review-workbook',
    version: 1,
    sourceSha256: csvHash,
    candidateCount: checklistCount,
    legacyContinuationConflictCount: continuedConflicts,
    legacyContinuationContentMatches: true,
    candidateSourceContentMatches: true,
    continuationRowCount: continued,
    categoryCounts,
    packages,
    reviewValues: ['确认', '排除', '待补上下文'],
    decisionColumns: ['speakerReview', 'semanticReview', 'branchReview', 'sourceReview', 'decision', 'notes'],
  };
  writeFileSync(join(outputPath, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', {
    encoding: 'utf8',
    flag: 'wx',
  });
  return summary;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length !== 3)
    throw Error('Usage: bun tools/review-dialogue.ts <remake-directory> <Message.csv> <output-directory>');
  const [remakeDirectory, csvPath, outputPath] = args.map((path) => resolve(path));
  const summary = generateReviewSheets({
    checklistPath: join(remakeDirectory, 'dialogue-review-checklist.json'),
    reportPath: join(remakeDirectory, 'report.json'),
    csvPath,
    projectsPath: join(remakeDirectory, 'projects'),
    outputPath,
  });
  console.log(
    JSON.stringify({
      output: outputPath,
      candidateCount: summary.candidateCount,
      roleCount: summary.packages.length,
      sourceSha256: summary.sourceSha256,
    }),
  );
}
