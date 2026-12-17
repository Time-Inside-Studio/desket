import { createHash } from 'node:crypto';

const release = {
  version: '1.4.4',
  revision: '38afee6c84fcf48c0edb2466aa4b27d287a59c30',
  webkitRevision: 'd6375c72affe0f70222cdcb45012b10f0bf3a9d5',
  noticeSha256: '362fe32c954ec829240bd7429c53d705eef08c6bfa45ffc2d02005f857cba4dd',
} as const;

export function validateNotice(bytes: Uint8Array, expected: string) {
  if (!bytes.length || createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw Error('The Bun license notice does not match the pinned upstream release');
  }
}

export function staticLibraryChecklist(notice: Uint8Array) {
  const text = Buffer.from(notice).toString('utf8');
  const section = text.match(/## Linked libraries\s+([\s\S]*?)(?=\n## |$)/)?.[1];
  if (!section || !/Bun statically links these libraries:/i.test(section) ||
      !/bun sync-webkit-source/.test(text) || !/bun run build:local/.test(text)) {
    throw Error('The pinned Bun notice has no static-library inventory or relink instructions');
  }
  const rows = section.split(/\r?\n/).filter(line => line.startsWith('|') && !/^\|\s*[-| ]+\|\s*$/.test(line));
  const components = rows.slice(1).map(line => {
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim());
    if (cells.length !== 2) throw Error(`Unable to parse Bun static-library row: ${line}`);
    const source = cells[0].match(/\[[^\]]+\]\((https?:\/\/[^)]+)\)/)?.[1] ?? null;
    const licenseSource = cells[1].match(/\[[^\]]+\]\((https?:\/\/[^)]+)\)/)?.[1] ?? null;
    const name = cells[0].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`/g, '').trim();
    const license = cells[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`/g, '').trim();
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
    version: release.version,
    revision: release.revision,
    noticeSha256: release.noticeSha256,
    source: `https://github.com/oven-sh/bun/tree/${release.revision}`,
    relinkInstructions: { source: `https://github.com/oven-sh/WebKit/tree/${release.webkitRevision}`, commands: ['bun sync-webkit-source', 'bun run build:local'] },
    components,
  };
}

export async function bunLicenseNotices(version: string, revision: string, fetcher: typeof fetch = fetch) {
  if (version !== release.version || revision !== release.revision) {
    throw Error(`Bun ${version} (${revision}) has no reviewed runtime license inventory`);
  }
  const source = `https://github.com/oven-sh/bun/tree/${release.revision}`;
  const noticeUrl = `https://raw.githubusercontent.com/oven-sh/bun/${release.revision}/LICENSE.md`;
  const response = await fetcher(noticeUrl, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error(`Unable to retrieve the pinned Bun notice: HTTP ${response.status}`);
  const notice = Buffer.from(await response.arrayBuffer());
  validateNotice(notice, release.noticeSha256);
  const staticLibraries = staticLibraryChecklist(notice);
  return {
    notice,
    staticLibraries,
    metadata: {
      version: release.version,
      revision: release.revision,
      source,
      noticeUrl,
      noticeFile: 'bun-license.md',
      noticeSha256: release.noticeSha256,
      webkitRevision: release.webkitRevision,
      webkitSource: `https://github.com/oven-sh/WebKit/tree/${release.webkitRevision}`,
    },
  };
}
