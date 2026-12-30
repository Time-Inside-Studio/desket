import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const semver = require('semver') as { valid(version: string): string | null; gte(a: string, b: string): boolean };

export const MIN_BUN_VERSION = '1.4.4';

const pinnedReleases = [
  {
    version: '1.4.4',
    noticeFile: './licenses/bun-1.4.4.LICENSE.md',
    revision: '38afee6c84fcf48c0edb2466aa4b27d287a59c30',
    webkitRevision: 'd6375c72affe0f70222cdcb45012b10f0bf3a9d5',
    noticeSha256: '362fe32c954ec829240bd7429c53d705eef08c6bfa45ffc2d02005f857cba4dd',
  },
] as const;

type RuntimeIdentity = {
  version: string;
  revision: string;
  noticeSha256: string;
  webkitRevision: string | null;
};

export function validateNotice(bytes: Uint8Array, expected: string) {
  if (!bytes.length || createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw Error('The Bun license notice does not match the pinned upstream release');
  }
}

export function staticLibraryChecklist(notice: Uint8Array, identity: RuntimeIdentity = pinnedReleases[0]) {
  const text = Buffer.from(notice).toString('utf8');
  const section = text.match(/## Linked libraries\s+([\s\S]*?)(?=\n## |$)/)?.[1];
  if (
    !section ||
    !/Bun statically links these libraries:/i.test(section) ||
    !/bun sync-webkit-source/.test(text) ||
    !/bun run build:local/.test(text)
  ) {
    throw Error('The pinned Bun notice has no static-library inventory or relink instructions');
  }
  const rows = section.split(/\r?\n/).filter((line) => line.startsWith('|') && !/^\|\s*[-| ]+\|\s*$/.test(line));
  const components = rows.slice(1).map((line) => {
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (cells.length !== 2) throw Error(`Unable to parse Bun static-library row: ${line}`);
    const source = cells[0].match(/\[[^\]]+\]\((https?:\/\/[^)]+)\)/)?.[1] ?? null;
    const licenseSource = cells[1].match(/\[[^\]]+\]\((https?:\/\/[^)]+)\)/)?.[1] ?? null;
    const name = cells[0]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/`/g, '')
      .trim();
    const license = cells[1]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/`/g, '')
      .trim();
    if (!name || !license) throw Error(`Incomplete Bun static-library row: ${line}`);
    return {
      name,
      source,
      declaredLicense: license,
      licenseSource,
      review: { sourceRevision: null, licenseTextFile: null, relinkMaterials: null, status: 'pending' as const },
    };
  });
  if (!components.length) throw Error('The pinned Bun notice has an empty static-library inventory');
  return {
    version: identity.version,
    revision: identity.revision,
    noticeSha256: identity.noticeSha256,
    source: `https://github.com/oven-sh/bun/tree/${identity.revision}`,
    relinkInstructions: {
      source: identity.webkitRevision
        ? `https://github.com/oven-sh/WebKit/tree/${identity.webkitRevision}`
        : 'https://github.com/oven-sh/WebKit',
      commands: ['bun sync-webkit-source', 'bun run build:local'],
    },
    components,
  };
}

export async function bunLicenseNotices(version: string, revision: string, fetcher: typeof fetch = fetch) {
  if (!semver.valid(version) || !semver.gte(version, MIN_BUN_VERSION)) {
    throw Error(
      `Bun ${version || 'unknown'} (${revision || 'unknown'}) is below the minimum supported version ${MIN_BUN_VERSION}`,
    );
  }
  if (!/^[0-9a-f]{7,40}$/i.test(revision)) {
    throw Error(`Bun ${version} has an invalid revision: ${revision || 'unknown'}`);
  }
  const pinned = pinnedReleases.find((entry) => entry.version === version && entry.revision === revision);
  const source = `https://github.com/oven-sh/bun/tree/${revision}`;
  const noticeUrl = `https://raw.githubusercontent.com/oven-sh/bun/${revision}/LICENSE.md`;
  let notice: Buffer;
  if (pinned) {
    notice = readFileSync(new URL(pinned.noticeFile, import.meta.url));
    validateNotice(notice, pinned.noticeSha256);
  } else {
    const response = await fetcher(noticeUrl, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error(`Unable to retrieve the upstream Bun notice: HTTP ${response.status}`);
    notice = Buffer.from(await response.arrayBuffer());
    if (!notice.length) throw Error('The upstream Bun license notice is empty');
  }
  const noticeSha256 = createHash('sha256').update(notice).digest('hex');
  const webkitRevision = pinned?.webkitRevision ?? null;
  const staticLibraries = staticLibraryChecklist(notice, { version, revision, noticeSha256, webkitRevision });
  return {
    notice,
    staticLibraries,
    metadata: {
      version,
      revision,
      reviewed: Boolean(pinned),
      source,
      noticeUrl,
      noticeFile: 'bun-license.md',
      noticeSha256,
      webkitRevision,
      webkitSource: webkitRevision ? `https://github.com/oven-sh/WebKit/tree/${webkitRevision}` : null,
    },
  };
}
