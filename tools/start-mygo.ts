import { spawn } from 'node:child_process';
import { existsSync, lstatSync, realpathSync, symlinkSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const frontendDev = args[0] === '--frontend-dev';
if (frontendDev) args.shift();
const buildDir = resolve(root, process.env.DESKET_BUILD_DIR || (frontendDev ? 'dist/mygo-dev' : 'dist/mygo'));
const executable = join(buildDir, process.platform === 'win32' ? 'desket-go.exe' : 'desket-go');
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
const profileOption = args.findIndex(arg => arg === '--profile-root' || arg.startsWith('--profile-root='));
let profile = join(root, 'output', 'platform-dev-data-mygo-v4');
if (profileOption !== -1) {
  const option = args[profileOption];
  const value = option === '--profile-root' ? args[profileOption + 1] : option.slice('--profile-root='.length);
  if (!value || !isAbsolute(value)) throw new Error('请为 --profile-root 提供绝对目录。');
  profile = value;
  args.splice(profileOption, option === '--profile-root' ? 2 : 1);
  if (args.some(arg => arg === '--profile-root' || arg.startsWith('--profile-root='))) {
    throw new Error('资料目录参数重复。');
  }
}
let status: number | null;
do {
  const child = spawn(executable, ['-root', buildDir, '-profile-root', profile, ...(frontendDev ? ['-frontend-dev'] : []), '--', ...args], {
    cwd: buildDir,
    stdio: ['inherit', 'inherit', 'inherit'],
  });
  status = await new Promise<number | null>((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
} while (status === 75);
process.exitCode = status ?? 1;
