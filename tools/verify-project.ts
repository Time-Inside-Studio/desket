import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const { inventory } = require('./source-package-policy.cts');

function sourceDigest() {
  const digest = createHash('sha256');
  for (const file of inventory(root) as string[]) {
    if (file === 'SOURCE-MANIFEST.json') continue;
    const bytes = readFileSync(join(root, file));
    digest.update(`${file}\0${bytes.length}\0`).update(bytes);
  }
  return digest.digest('hex');
}

export function testSummary(log: string) {
  const lines = log.replaceAll('\r', '').split('\n');
  const result = lines.findLastIndex((line) => /^Ran \d+ tests? across \d+ files?\./.test(line));
  if (result === -1) throw Error('Missing Bun test summary');
  const match = lines[result].match(/^Ran (\d+) tests? across (\d+) files?\./)!;
  const counts = new Map<string, number>();
  for (const line of lines.slice(Math.max(0, result - 8), result)) {
    const count = line.trim().match(/^(\d+) (pass|skip|fail|errors?)$/);
    if (count) counts.set(count[2], Number(count[1]));
  }
  const passed = counts.get('pass'),
    failed = counts.get('fail'),
    skipped = counts.get('skip') ?? 0;
  if (passed === undefined || failed === undefined || passed + failed + skipped !== Number(match[1])) {
    throw Error('Incomplete Bun test counts');
  }
  return {
    passed,
    skipped,
    failed,
    errors: counts.get('errors') ?? counts.get('error') ?? 0,
    files: Number(match[2]),
    skippedTests: [...new Set(lines.filter((line) => line.startsWith('(skip) ')).map((line) => line.slice(7)))],
  };
}

if (import.meta.main) {
  const startedAt = new Date().toISOString();
  const output = join(root, 'output', 'verification', startedAt.replaceAll(':', '-'));
  mkdirSync(output, { recursive: true });
  const sourceSha256 = sourceDigest();
  const checks = ['check', 'test:mygo', 'test'].map((script) => {
    const run = spawnSync(process.execPath, ['run', script], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, NO_COLOR: '1' },
    });
    const log = `${script.replace(':', '-')}.log`;
    const text = [run.stdout, run.stderr, run.error?.message].filter(Boolean).join('\n');
    writeFileSync(join(output, log), text, { encoding: 'utf8', flag: 'wx' });
    let tests: ReturnType<typeof testSummary> | undefined;
    let summaryError: string | undefined;
    if (script !== 'check') {
      try {
        tests = testSummary(text);
      } catch (error) {
        summaryError = String(error);
      }
    }
    const passed = run.status === 0 && !summaryError && !tests?.failed && !tests?.errors;
    console.log(script, passed ? 'passed' : 'failed', tests ?? summaryError ?? '', join(output, log));
    return { script, passed, exitCode: run.status, log, tests, summaryError };
  });
  const unchanged = sourceSha256 === sourceDigest();
  const passed = unchanged && checks.every((check) => check.passed);
  const report = {
    format: 'desket-project-verification',
    version: 1,
    startedAt,
    finishedAt: new Date().toISOString(),
    sourceSha256,
    unchanged,
    passed,
    platform: process.platform,
    arch: process.arch,
    bun: process.versions.bun,
    checks,
  };
  writeFileSync(join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n', {
    encoding: 'utf8',
    flag: 'wx',
  });
  if (!passed) process.exitCode = 1;
}
