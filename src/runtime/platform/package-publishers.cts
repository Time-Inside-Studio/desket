const crypto = require('node:crypto');
const C = require('./package-contract.cjs');

// Only delegated keys verify packages. Release builds supply the directory signing roots.
type Catalog = { keyId: string; payload: Buffer; signature: string };
type Publisher = { publisherId: string; keyId: string; publicKey: string; scopes: string[] };
export type PublisherSource = { roots: Map<string, string>; read: () => Catalog | null; minimumRevision: number };
const builtin: PublisherSource = { roots: new Map(), read: () => null, minimumRevision: 0 };
const identifier = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;
const validId = (id: string) => typeof id === 'string' && id.length <= 100 && identifier.test(id);

// GitHub/API adapters supply a signed snapshot and the persisted revision floor.
function publisherDirectory(source: PublisherSource = builtin) {
  const trustedKeys = new Map<string, Publisher & { expiresAt: number }>();
  const revokedKeyIds = new Set<string>();
  const catalog = source.read();
  if (!catalog) return { trustedKeys, revokedKeyIds };
  const root = source.roots.get(catalog.keyId);
  C.need(root && catalog.payload.length <= C.LIMITS.metadata &&
    crypto.verify(null, catalog.payload, C.publisherKey(root).publicKey, Buffer.from(catalog.signature, 'base64')), 'pkg-signature');
  const data = C.parse(catalog.payload);
  C.need(data.format === 'desket-publisher-directory' && data.version === 1 &&
    Number.isSafeInteger(data.revision) && data.revision >= source.minimumRevision &&
    Number.isSafeInteger(data.expiresAt) && data.expiresAt > Date.now() &&
    Array.isArray(data.keys) && Array.isArray(data.revoked) && data.revoked.every(validId), 'pkg-trust-damaged');
  for (const id of data.revoked) revokedKeyIds.add(id);
  for (const key of data.keys as Publisher[]) {
    C.need(validId(key.publisherId) && validId(key.keyId) && !trustedKeys.has(key.keyId) &&
      Array.isArray(key.scopes) && key.scopes.length && key.scopes.every(scope => ['content', 'plugin'].includes(scope)), 'pkg-trust-damaged');
    const { publicKey } = C.publisherKey(key.publicKey);
    trustedKeys.set(key.keyId, { ...key, publicKey, expiresAt: data.expiresAt });
  }
  return { trustedKeys, revokedKeyIds };
}
module.exports = { publisherDirectory };
