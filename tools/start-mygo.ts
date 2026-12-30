import { spawn } from 'node:child_process';
import { existsSync, lstatSync, realpathSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseLaunchOptions } from './mygo-launch-options';

const root = resolve(import.meta.dirname, '..');
const { args, frontendDev, profile } = parseLaunchOptions(process.argv.slice(2), root);
const buildDir = resolve(root, process.env.DESKET_BUILD_DIR || (frontendDev ? 'dist/mygo-dev' : 'dist/mygo'));
const executable = join(buildDir, process.platform === 'win32' ? 'desket.exe' : 'desket');
if (!existsSync(executable)) {
  console.error('请先运行 bun run build:mygo。');
  process.exit(1);
}
for (const name of ['assets', 'src', 'tools', 'node_modules']) {
  const source = join(root, name);
  const target = join(buildDir, name);
  if (!lstatSync(target, { throwIfNoEntry: false })) {
    symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir');
  }
  if (realpathSync(target) !== realpathSync(source)) throw new Error('Unexpected Go build directory entry: ' + target);
}
let status: number | null;
do {
  const child = spawn(
    executable,
    ['-root', buildDir, '-profile-root', profile, ...(frontendDev ? ['-frontend-dev'] : []), '--', ...args],
    {
      cwd: buildDir,
      stdio: ['inherit', 'inherit', 'inherit'],
    },
  );
  status = await new Promise<number | null>((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
} while (status === 75);
process.exitCode = status ?? 1;
