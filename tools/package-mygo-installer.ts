import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';

if (process.platform !== 'win32') throw Error('Build the Windows installer on Windows.');
const [directory, output] = process.argv.slice(2);
if (!directory) throw Error('Provide a packaged Desket directory.');
const payload = resolve(directory);
const { version } = JSON.parse(readFileSync(join(payload, 'desket-portable.json'), 'utf8'));
if (typeof version !== 'string' || !/^[\w.-]+$/.test(version)) throw Error('Invalid Desket build version.');
if (!['desket-go.exe', 'desket-runtime.exe'].every(file => existsSync(join(payload, file)))) {
  throw Error('Use a complete Desket portable build.');
}

const installId = process.env.DESKET_INSTALL_ID || 'Desket';
if (!/^Desket(?:-test-[a-f0-9]{8})?$/.test(installId)) throw Error('Invalid installation ID.');
const target = resolve(output || join(dirname(payload), `Desket-${version}-${process.arch}-Setup.exe`));
if (existsSync(target)) throw Error('Choose a new setup output path.');
const outputRelative = relative(payload, target);
if (!isAbsolute(outputRelative) && outputRelative.split(/[\\/]/)[0] !== '..') {
  throw Error('Place setup outside its payload directory.');
}
const compiler = process.env.MAKENSIS || 'makensis.exe';
const temporaryRoot = realpathSync(tmpdir());
const temporary = mkdtempSync(join(temporaryRoot, 'desket-installer-'));
function cleanTemporary(directory: string) {
  const checked = realpathSync(directory);
  if (dirname(checked).toLowerCase() !== temporaryRoot.toLowerCase() || !basename(checked).startsWith('desket-installer-')) {
    throw Error('Unsafe installer temporary cleanup path.');
  }
  rmSync(checked, { recursive: true, force: true });
}
try {
  const quote = (value: string) => {
    if (/["$\r\n]/.test(value)) throw Error('Unsupported character in installer path.');
    return value.replaceAll('/', '\\');
  };
  const uninstall = join(temporary, 'uninstall.nsh');
  const contents = readdirSync(payload, { recursive: true, withFileTypes: true });
  const deletes = contents.filter(entry => entry.isFile())
    .map(entry => `Delete "$INSTDIR\\${quote(relative(payload, join(entry.parentPath, entry.name)))}"`);
  const directories = contents.filter(entry => entry.isDirectory())
    .map(entry => quote(relative(payload, join(entry.parentPath, entry.name)))).sort((a, b) => b.length - a.length);
  if (contents.some(entry => !entry.isFile() && !entry.isDirectory())) throw Error('Unexpected entry in installer payload.');
  if (contents.some(entry => /^(?:uninstall\.exe|node_modules)$/i.test(entry.name) && entry.parentPath === payload)) {
    throw Error('Build the compact portable package before generating setup.');
  }
  writeFileSync(uninstall, [...deletes, ...directories.map(directory => `RMDir "$INSTDIR\\${directory}"`)].join('\n') + '\n', 'utf8');
  mkdirSync(dirname(target), { recursive: true });
  const definitions = { PAYLOAD: quote(payload), SETUP_OUTPUT: quote(target), APP_VERSION: version, INSTALL_ID: installId, UNINSTALL_FILES: quote(uninstall) };
  const args = Object.entries(definitions).map(([key, value]) => `/D${key}=${value}`);
  const child = spawn(compiler, ['/V2', '/INPUTCHARSET', 'UTF8', ...args, join(import.meta.dirname, 'desket-installer.nsi')], {
    stdio: 'inherit', windowsHide: true,
  });
  const code = await new Promise<number | null>((done, reject) => {
    child.once('error', reject);
    child.once('close', done);
  });
  if (code !== 0 || !existsSync(target)) throw Error(`NSIS exited with status ${code}`);
  console.log(target);
} finally {
  cleanTemporary(temporary);
}
