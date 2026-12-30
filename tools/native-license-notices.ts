import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function buildDependencies(info: string) {
  const lines = info.trim().split(/\r?\n/);
  const version = lines.shift()?.match(/:\s+(go\S+)$/)?.[1];
  if (!version) throw Error('Unable to identify the Go toolchain in the desktop executable');
  const modules = lines.flatMap((line) => {
    const fields = line.trim().split(/\s+/);
    return fields[0] === 'dep' ? [{ path: fields[1], version: fields[2] }] : [];
  });
  if (!modules.length || modules.some((module) => !module.path || !module.version)) {
    throw Error('Unable to identify the Go modules in the desktop executable');
  }
  return { version, modules };
}

export function licenseFiles(directory: string) {
  const names = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^(?:licen[cs]e|notice|copying|patents)(?:[._-].*)?$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  if (!names.some((name) => /^(?:licen[cs]e|copying)(?:[._-].*)?$/i.test(name))) {
    throw Error(`A Go dependency has no license file: ${directory}`);
  }
  return Object.fromEntries(names.map((name) => [name, readFileSync(join(directory, name), 'utf8')]));
}

export function nativeLicenseNotices(executable: string, cwd: string) {
  const run = (args: string[]) => execFileSync('go', args, { cwd, encoding: 'utf8', windowsHide: true });
  const build = buildDependencies(run(['version', '-m', executable]));
  const format = '{{.Path}}|{{.Version}}|{{.Dir}}';
  const directories = new Map(
    run(['list', '-m', `-f=${format}`, ...build.modules.map((module) => module.path)])
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const [path, version, directory] = line.split('|');
        return [path, { version, directory }] as const;
      }),
  );
  const modules = build.modules.map((module) => {
    const location = directories.get(module.path);
    if (!location?.directory || location.version !== module.version) {
      throw Error(`The Go module version differs from the executable: ${module.path}`);
    }
    return { ...module, files: licenseFiles(location.directory) };
  });
  const goroot = run(['env', 'GOROOT']).trim();
  return { toolchain: { version: build.version, files: licenseFiles(goroot) }, modules };
}
