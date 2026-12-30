import { spawn } from 'node:child_process';
import { lstatSync, realpathSync, symlinkSync } from 'node:fs';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyRuntime } from './verify-mygo-runtime';

const root = resolve(import.meta.dirname, '..');
const build = join(root, 'dist', 'mygo');
const bun = process.execPath;

async function command(label: string, args: string[], timeoutMs?: number) {
  console.log(`\n${label}`);
  const child = spawn(args[0], args.slice(1), { cwd: root, stdio: 'inherit', windowsHide: true });
  let timedOut = false;
  const timer =
    timeoutMs &&
    setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
  try {
    const status = await new Promise<number | null>((resolveStatus, reject) => {
      child.once('error', reject);
      child.once('exit', resolveStatus);
    });
    if (timedOut) throw new Error(`${label}: timed out`);
    if (status !== 0) throw new Error(`${label}: exited with status ${status}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

await command('Building the desktop host', [bun, 'run', 'build:mygo']);
for (const name of ['assets', 'src', 'tools', 'node_modules']) {
  const source = join(root, name);
  const target = join(build, name);
  if (!lstatSync(target, { throwIfNoEntry: false }))
    symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir');
  if (realpathSync(target) !== realpathSync(source)) throw new Error(`Unexpected build directory entry: ${target}`);
}

const temporary = await mkdtemp(join(realpathSync(tmpdir()), 'desket-wardrobe-probe-'));
const probe = join(temporary, process.platform === 'win32' ? 'native-wardrobe-probe.exe' : 'native-wardrobe-probe');
try {
  await command('Building the native window probe', ['go', 'build', '-o', probe, './tools/native-wardrobe-probe']);
  await command('Checking real native windows and preview lifecycle', [probe], 20_000);
} finally {
  await rm(probe, { force: true });
  await rmdir(temporary);
}

await command('Building the runtime test fixtures', [bun, 'tools/build-host.cts']);
console.log('\nChecking the pet menu, wardrobe tabs, shared draft, and shutdown');
const result = await verifyRuntime(build, join(root, 'docs/package-examples/character/payload'), { wardrobe: true });
console.log(JSON.stringify(result));

await command('Checking wardrobe and lifecycle behavior', [
  bun,
  'tools/run-tests.cts',
  'test/wardrobe-catalog.test.cts',
  'test/wardrobe-controller.test.cts',
  'test/wardrobe-draft.test.cts',
  'test/wardrobe-recovery.test.cts',
  'test/wardrobe-transaction.test.cts',
  'test/platform/instance-runtime.test.cts',
  'test/platform/window-teardown.test.cts',
  'test/native-dialog-i18n.test.cts',
]);
await command('Checking the native bridge and Go packages', [bun, 'run', 'test:mygo']);
console.log('\nWardrobe self-test passed');
