import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

type LinkCheck = {
  url: string | null;
  status: number | 'missing' | 'error';
  contentType?: string;
  sha256?: string;
  error?: string;
};

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const packageRoot = resolve(
  args.find((arg) => arg.startsWith('--package='))?.slice('--package='.length) || 'dist/mygo-release/windows-x64',
);
const output = resolve(
  args.find((arg) => arg.startsWith('--out='))?.slice('--out='.length) ||
    'docs/compliance/third-party-license-audit.json',
);
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const readJson = (file: string) => JSON.parse(readFileSync(resolve(packageRoot, file), 'utf8')) as any;

async function checkLink(url: string | null): Promise<LinkCheck> {
  if (!url) return { url: null, status: 'missing' };
  let error = 'link check failed';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
      const bytes = new Uint8Array(await response.arrayBuffer());
      return {
        url,
        status: response.status,
        contentType: response.headers.get('content-type') || undefined,
        sha256: sha256(bytes),
      };
    } catch (failure) {
      error = String(failure);
    }
  }
  return { url, status: 'error', error };
}

function githubRepository(source: string | null): string | null {
  if (!source) return null;
  const match = source.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)(?:\/|$)/);
  return match?.[1] || null;
}

async function githubLicense(source: string | null): Promise<string | null> {
  const repository = githubRepository(source);
  if (!repository) return null;
  const known: Record<string, string> = {
    'h2o/picohttpparser': 'https://raw.githubusercontent.com/h2o/picohttpparser/master/README.md',
    'handlebars-lang/handlebars-parser': 'https://opensource.org/license/isc-license-txt',
  };
  if (known[repository]) return known[repository];
  try {
    const response = await fetch('https://api.github.com/repos/' + repository + '/license', {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'desket-license-audit' },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) {
      const data = (await response.json()) as { download_url?: string };
      if (data.download_url) return data.download_url;
    }
  } catch {
    // The raw repository candidates below remain available when the API quota is reached.
  }
  const candidates = [
    'LICENSE',
    'license',
    'LICENSE.md',
    'LICENSE.txt',
    'license.txt',
    'LICENSE.TXT',
    'LICENSE-MIT',
    'COPYING',
    'COPYING.md',
    'LICENSE.chrome',
  ];
  for (const file of candidates) {
    const url = 'https://raw.githubusercontent.com/' + repository + '/HEAD/' + file;
    try {
      const response = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(10_000) });
      if (response.ok) return url;
    } catch {
      // Continue with the next standard license filename.
    }
  }
  return null;
}

async function parallel<T, U>(items: T[], worker: (item: T) => Promise<U>, limit = 6): Promise<U[]> {
  const result = Array.from({ length: items.length }) as U[];
  let next = 0;
  async function run() {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      result[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return result;
}

const notices = readJson('dist/vendor/notices.json');
const native = readJson('dist/vendor/native-notices.json');
const bun = readJson('dist/vendor/bun-runtime.json');
const staticLibraries = readJson('dist/vendor/bun-static-components.json');
const staticRows = await parallel(staticLibraries.components, async (component: any) => {
  const discoveredLicense = component.licenseSource || (await githubLicense(component.source));
  const source = await checkLink(component.source);
  const license = await checkLink(discoveredLicense);
  const status = source.status === 200 && license.status === 200 ? 'engineering-verified' : 'needs-source-material';
  return { name: component.name, declaredLicense: component.declaredLicense, source, license, reviewStatus: status };
});

const jsEntries = Object.entries(notices).map(([name, value]: [string, any]) => ({
  name,
  version: value.version,
  license: value.license,
  noticeSha256: sha256(Buffer.from(value.notice || '', 'utf8')),
  hasNotice: typeof value.notice === 'string' && value.notice.length > 0,
}));
const nativeEntries = [
  {
    scope: 'toolchain',
    name: 'Go',
    version: native.toolchain.version,
    files: Object.keys(native.toolchain.files || {}),
  },
  ...native.modules.map((module: any) => ({
    scope: 'module',
    name: module.path,
    version: module.version,
    files: Object.keys(module.files || {}),
  })),
];
const report = {
  format: 'desket-third-party-license-audit',
  generatedAt: new Date().toISOString(),
  package: relative(root, packageRoot).replaceAll('\\', '/'),
  checks: {
    jsNoticeCount: jsEntries.length,
    jsNoticeComplete: jsEntries.every((entry) => entry.hasNotice && entry.license),
    nativeNoticeCount: nativeEntries.length,
    nativeNoticeComplete: nativeEntries.every((entry) =>
      entry.files.some((file) => /^(?:licen[cs]e|copying)/i.test(file)),
    ),
    bunVersion: bun.version,
    bunRevision: bun.revision,
    bunNoticeSha256: bun.noticeSha256,
    staticLibraryCount: staticRows.length,
    staticSourceReachable: staticRows.filter((row) => row.source.status === 200).length,
    staticLicenseReachable: staticRows.filter((row) => row.license.status === 200).length,
    staticEngineeringVerified: staticRows.filter((row) => row.reviewStatus === 'engineering-verified').length,
  },
  js: jsEntries,
  native: nativeEntries,
  staticLibraries: staticRows,
};
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report.checks, null, 2));
console.log(output);
