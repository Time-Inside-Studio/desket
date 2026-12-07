import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, parse, resolve } from 'node:path';

const markerName = 'desket-profile-version';
const markerValue = '4\n';
const profileError = 'Desket v4 requires an empty profile directory or a profile prepared for v4.';

export function prepareProfileRoot(root: string): void {
  root = resolve(root);
  if (root === parse(root).root) throw new Error(profileError);
  for (let directory = root; ; directory = resolve(directory, '..')) {
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new Error(profileError);
    if (directory === parse(directory).root) break;
  }
  mkdirSync(root, { recursive: true });
  const marker = join(root, markerName);
  const stat = lstatSync(marker, { throwIfNoEntry: false });
  if (stat) {
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== markerValue.length ||
        readFileSync(marker, 'utf8') !== markerValue) throw new Error(profileError);
    return;
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name !== 'mygo-webview' || !entry.isDirectory()) throw new Error(profileError);
  }
  writeFileSync(marker, markerValue, { encoding: 'utf8', flag: 'wx' });
}
