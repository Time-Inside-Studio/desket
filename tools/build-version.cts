const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const commitSuffix = /-[a-f0-9]{7}$/;

function matchesBuildVersion(base: string, version: string): boolean {
  return version === base || (base.endsWith('-dev') && version.replace(commitSuffix, '') === base);
}

function buildVersion(root: string, base: string): string {
  if (!base.endsWith('-dev')) return base;
  if (existsSync(join(root, '.git'))) {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    }).trim();
    return base + '-' + commit.slice(0, 7);
  }
  const source = join(root, 'SOURCE-MANIFEST.json');
  if (existsSync(source)) {
    const { version } = JSON.parse(readFileSync(source, 'utf8'));
    if (typeof version === 'string' && matchesBuildVersion(base, version)) return version;
  }
  return base;
}

function buildMetadata(root: string, metadata: Record<string, unknown>): Record<string, unknown> {
  return { ...metadata, version: buildVersion(root, metadata.version as string), desketBuildId: randomUUID() };
}

module.exports = { buildVersion, matchesBuildVersion, buildMetadata };
