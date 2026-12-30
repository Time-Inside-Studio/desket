import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { signWindowsFiles } from './windows-sign';

const { buildMetadata } = require('./build-version.cts');

const root = resolve(import.meta.dirname, '..');
const macDebug = process.platform === 'darwin' && process.argv.includes('--debug');
const frontendDev = process.argv.includes('--frontend-dev');
const target = resolve(root, process.env.DESKET_BUILD_DIR || (frontendDev ? 'dist/mygo-dev' : 'dist/mygo'));
const dist = join(target, 'dist');
const suffix = process.platform === 'win32' ? '.exe' : '';

if (target === root) throw new Error('Use a dedicated Go build directory.');

async function run(command: string[], extraEnv: Record<string, string> = {}, label?: string) {
  const started = performance.now();
  const child = spawn(command[0], command.slice(1), {
    cwd: root,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
  });
  const status = await new Promise<number | null>((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
  if (status !== 0) throw new Error(`${command[0]} exited with status ${status}`);
  if (frontendDev && label) console.log(`[dev] ${label}: ${Math.round(performance.now() - started)} ms`);
}

const buildStarted = performance.now();
await mkdir(target, { recursive: true });
const metadata = buildMetadata(root, JSON.parse(await readFile(join(root, 'package.json'), 'utf8')));
await writeFile(join(target, 'package.json'), JSON.stringify(metadata, null, 2) + '\n', 'utf8');
const shim = join(dist, 'node_modules', 'desket-host');
await mkdir(shim, { recursive: true });
await writeFile(join(shim, 'package.json'), '{"name":"desket-host","private":true,"main":"index.cjs"}\n');
await writeFile(
  join(shim, 'index.cjs'),
  "const shim = globalThis[Symbol.for('desket.host')];\n" +
    "if (!shim) throw new Error('Start the Desket runtime through its Bun entry point.');\n" +
    'module.exports = shim;\n',
);

await run([process.execPath, 'tools/build-host.cts', '--app-root=' + target], {}, 'runtime sources');
if (!frontendDev) await run([process.execPath, 'tools/build-frontend.cts', '--app-root=' + target]);
await run(
  [
    process.execPath,
    'build',
    '--compile',
    '--compile-autoload-package-json',
    '--no-compile-autoload-dotenv',
    '--define',
    'DESKET_MAC_DEBUG=' + macDebug,
    '--outfile',
    join(target, 'runtime' + suffix),
    'sidecar/main.ts',
  ],
  {},
  'Bun runtime',
);
const linkerFlags = process.platform === 'win32' ? ['-H=windowsgui'] : [];
if (!frontendDev) linkerFlags.push('-X github.com/egoist/mygo.production=1');
if (macDebug) linkerFlags.push("-X 'main.appName=Desket Debug'");
const goBuildArgs = [
  'go',
  'build',
  `-ldflags=${linkerFlags.join(' ')}`,
  '-o',
  join(target, 'desket' + suffix),
  './cmd/desket-go',
];
await run(goBuildArgs, {}, 'Go host');
if (process.platform === 'win32') {
  await run(
    [
      'go',
      'run',
      './tools/windows-brand',
      '-package',
      join(target, 'package.json'),
      join(target, 'desket.exe'),
      join(target, 'runtime.exe'),
    ],
    {},
    'Windows executable resources',
  );
  signWindowsFiles([join(target, 'desket.exe'), join(target, 'runtime.exe')]);
}
if (frontendDev) console.log(`[dev] build total: ${Math.round(performance.now() - buildStarted)} ms`);
