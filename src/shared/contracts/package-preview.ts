export type PackagePreviewRequest = { paths: string[]; keyTokens?: string[] };

export type PackagePreviewPlan = {
  token: string;
  packages: Array<{
    contentHash: string;
    manifest: {
      name: string;
      version: string;
      packageType: string;
      permissions?: Array<{ id: string; purpose: string }>;
    };
    trust: { status: string; publisherId?: string; keyId?: string; fingerprint?: string };
    installedVersion?: string;
    update?: boolean;
    duplicate: boolean;
    files: number;
    bytes: number;
  }>;
  locks: Array<{ packageId: string; version: string }>;
};

function object(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isPackagePreviewRequest(value: unknown): value is PackagePreviewRequest {
  return (
    object(value) &&
    (value.keyTokens === undefined ||
      (Array.isArray(value.keyTokens) &&
        value.keyTokens.length <= 64 &&
        value.keyTokens.every((key: unknown) => typeof key === 'string' && key.length <= 128))) &&
    Array.isArray(value.paths) &&
    value.paths.length > 0 &&
    value.paths.length <= 64 &&
    value.paths.every(
      (file: unknown) =>
        typeof file === 'string' && file.length < 4096 && !file.includes('\0') && /\.petpkg$/i.test(file),
    )
  );
}

export function isPackagePreviewPlan(value: unknown): value is PackagePreviewPlan {
  return (
    object(value) &&
    typeof value.token === 'string' &&
    value.token.length > 0 &&
    value.token.length <= 128 &&
    Array.isArray(value.packages) &&
    value.packages.length > 0 &&
    value.packages.length <= 64 &&
    value.packages.every((item: unknown) => {
      if (!object(item) || !object(item.manifest) || !object(item.trust)) return false;
      const manifest = item.manifest;
      return (
        typeof item.contentHash === 'string' &&
        /^[a-f0-9]{64}$/.test(item.contentHash) &&
        typeof manifest.name === 'string' &&
        typeof manifest.version === 'string' &&
        typeof manifest.packageType === 'string' &&
        (manifest.permissions === undefined ||
          (Array.isArray(manifest.permissions) &&
            manifest.permissions.every(
              (permission: unknown) =>
                object(permission) && typeof permission.id === 'string' && typeof permission.purpose === 'string',
            ))) &&
        (item.installedVersion === undefined ||
          (typeof item.installedVersion === 'string' &&
            item.installedVersion.length > 0 &&
            item.installedVersion.length <= 80)) &&
        (item.update === undefined ||
          (typeof item.update === 'boolean' && (!item.update || (!!item.installedVersion && !item.duplicate)))) &&
        ['trusted', 'signed', 'missing-key', 'local-unsigned', 'legacy-unverified'].includes(item.trust.status) &&
        (item.trust.status !== 'signed' ||
          (typeof item.trust.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(item.trust.fingerprint))) &&
        (!['signed', 'missing-key'].includes(item.trust.status) ||
          (typeof item.trust.keyId === 'string' && typeof item.trust.publisherId === 'string')) &&
        typeof item.duplicate === 'boolean' &&
        Number.isSafeInteger(item.files) &&
        item.files >= 0 &&
        Number.isSafeInteger(item.bytes) &&
        item.bytes >= 0
      );
    }) &&
    Array.isArray(value.locks) &&
    value.locks.every(
      (lock: unknown) => object(lock) && typeof lock.packageId === 'string' && typeof lock.version === 'string',
    )
  );
}
