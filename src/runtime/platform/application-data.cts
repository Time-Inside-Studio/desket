const path: typeof import('node:path') = require('node:path');
const { safe } = require('./package-files.cjs');
const { ProfileDatabase } = require('./profile-database.cjs');
const { PackageService } = require('./package-service.cjs');

type Settings = { root?: string; database?: unknown; _memoryEngine?: { close(): unknown } };
type PackageOptions = {
  root: string;
  hostVersion: string;
  settings?: Settings | null;
  builtinRoot?: string;
  publisherSource?: import('./package-publishers.cjs').PublisherSource;
  empty?: boolean;
  worldId?: string | null;
  diagnostics?: unknown;
};
type Closeable = { close(): unknown | PromiseLike<unknown> };
type Disposable = { dispose(): unknown | PromiseLike<unknown> };

function createApplicationData(options: PackageOptions) {
  const root = path.resolve(options.root);
  const file = path.join(root, 'desket.db');
  for (const suffix of ['', '-wal', '-shm', '-journal']) safe(file + suffix, { missing: true });
  if (options.settings?.database) throw Error('The application database is already attached');
  const database = new ProfileDatabase(file);
  try {
    if (options.settings) options.settings.database = database;
    const packageService = new PackageService({ ...options, root, database });
    let closed = false;
    return {
      database,
      packageService,
      close() {
        if (closed) return;
        if (!packageService.closed) throw Error('Close the package service before the application database');
        database.close();
        if (options.settings && options.settings.database === database) delete options.settings.database;
        closed = true;
      },
    };
  } catch (error) {
    if (options.settings && options.settings.database === database) delete options.settings.database;
    database.close();
    throw error;
  }
}

function createServiceDisposer({
  packageService,
  plugins,
  settings,
  applicationData,
}: {
  packageService?: Closeable | null;
  plugins?: Disposable | null;
  settings?: Settings | null;
  applicationData?: Closeable | null;
}) {
  const steps = [
    () => packageService?.close(),
    () => plugins?.dispose(),
    () => settings?._memoryEngine?.close(),
    () => applicationData?.close(),
  ];
  let stage = 0;
  let pending: Promise<void> | null = null;
  return () => {
    if (!pending) {
      pending = (async () => {
        while (stage < steps.length) {
          await steps[stage]();
          stage++;
        }
      })().finally(() => { pending = null; });
    }
    return pending;
  };
}

module.exports = { createApplicationData, createServiceDisposer };
