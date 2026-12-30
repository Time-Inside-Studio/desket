import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { test } from 'node:test';
import { testSummary } from '../tools/verify-project';

test('public tests resolve their direct runtime and tool dependencies in a fresh source delivery', () => {
  const root = resolve(import.meta.dirname, '..');
  const { inventory } = require('../tools/source-package-policy.cts');
  const sources = new Set<string>(inventory(root));
  const runtime: Record<string, string> = require('../tools/runtime-sources.json');
  for (const file of sources) {
    if (!file.startsWith('test/') || !file.includes('.test.')) continue;
    const text = readFileSync(join(root, file), 'utf8');
    for (const [, target] of text.matchAll(/\brequire\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      const dependency = posix.join(posix.dirname(file), target);
      if (dependency.startsWith('dist/runtime/')) {
        assert.ok(sources.has(runtime[dependency]), `${file}: unmapped runtime dependency ${dependency}`);
      } else if (dependency.startsWith('tools/') && posix.extname(dependency)) {
        assert.ok(sources.has(dependency), `${file}: missing source dependency ${dependency}`);
      }
    }
  }
});

test('verification reports preserve skips and count errors independently of test failures', () => {
  const log =
    '(skip) optional fixture\r\n 5 pass\r\n 1 skip\r\n 2 fail\r\n 1 error\r\nRan 8 tests across 2 files. [1.1s]';
  assert.deepEqual(testSummary(log), {
    passed: 5,
    skipped: 1,
    failed: 2,
    errors: 1,
    files: 2,
    skippedTests: ['optional fixture'],
  });
  assert.equal(testSummary(' 1 pass\n 0 fail\n 2 expect() calls\nRan 1 test across 1 file. [5ms]').skipped, 0);
  assert.throws(() => testSummary(' 1 pass\n 0 fail'), /Missing/);
  assert.throws(() => testSummary(' 1 pass\n 0 fail\nRan 2 tests across 1 file.'), /Incomplete/);
});
