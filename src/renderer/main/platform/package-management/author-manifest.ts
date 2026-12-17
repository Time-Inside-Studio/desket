export type AuthorManifest = {
  packageType: string;
  packageId: string;
  publisherId: string;
  name: string;
  license: string;
  version: string;
  host: string;
  contentKind: string;
  contentManifest?: string;
  target?: { characterId?: string; groupId?: string };
  dependencies: unknown[];
};

export function initialManifest(type: string, name: string): AuthorManifest {
  return {
    packageType: type,
    packageId: 'local.example',
    publisherId: 'local.author',
    version: '1.0.0',
    name,
    license: 'All rights reserved',
    host: '*',
    dependencies: [],
    contentKind: type === 'character' ? 'character' : type === 'function-plugin' ? 'plugin' : 'media',
    ...(type === 'character'
      ? { contentManifest: 'payload/character-pack.json' }
      : type === 'function-plugin'
        ? {
            sdk: '^0.1.0',
            entrypoint: 'payload/main.js',
            permissions: [],
            contributions: [],
            data: { readMin: 1, readMax: 1, write: 1 },
          }
        : { target: { groupId: 'ungrouped' } }),
  };
}
