import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, parse, resolve } from 'node:path';

const markerName = 'desket-profile-version';
const markerValue = '5\n';
const profileError = 'Desket v5 requires an empty profile directory or a profile prepared for v5.';

function prepare(root: string, version: string, errorMessage: string): void {
  root = resolve(root);
  if (root === parse(root).root) throw new Error(errorMessage);
  for (let directory = root; ; directory = resolve(directory, '..')) {
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new Error(errorMessage);
    if (directory !== root && lstatSync(join(directory, markerName), { throwIfNoEntry: false })) {
      throw new Error(errorMessage);
    }
    if (directory === parse(directory).root) break;
  }
  mkdirSync(root, { recursive: true });
  const marker = join(root, markerName);
  const stat = lstatSync(marker, { throwIfNoEntry: false });
  if (stat) {
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== version.length ||
        readFileSync(marker, 'utf8') !== version) throw new Error(errorMessage);
    return;
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name !== 'mygo-webview' || !entry.isDirectory()) throw new Error(errorMessage);
  }
  writeFileSync(marker, version, { encoding: 'utf8', flag: 'wx' });
}

export function prepareProfileRoot(root: string): void {
  prepare(root, markerValue, profileError);
}

export function prepareLegacyProfileRoot(root: string): void {
  prepare(root, '4\n', 'Desket v4 requires an empty profile directory or a profile prepared for v4.');
}
