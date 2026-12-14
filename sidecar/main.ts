import { Console } from 'node:console';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { createDesktopHost } from './desktop-host';
import { prepareProfileRoot } from './profile-root';
import { createRPC } from './rpc';

globalThis.console = new Console({ stdout: process.stderr, stderr: process.stderr });
if (process.argv[2] === 'package') {
  const appRoot = dirname(process.execPath);
  const load = createRequire(join(appRoot, 'package.json'));
  const cli = load(join(appRoot, 'dist/runtime/platform/package-cli.cjs'));
  process.exit(await cli.main(process.argv.slice(3)));
}
const root = resolve(process.cwd());
const profileArg = process.argv.find((value) => value.startsWith('--profile-root='));
const profileRoot = profileArg?.slice('--profile-root='.length) ?? join(root, 'output', 'platform-dev-data-v4');
if (!isAbsolute(profileRoot)) throw new Error('The Desket profile root must be absolute.');
if (!profileArg) process.argv.push('--profile-root=' + profileRoot);

const legacyRequire = createRequire(join(root, 'package.json'));
if (process.argv.includes('--desket-plugin-worker')) {
  legacyRequire(join(root, 'dist/runtime/platform/package-plugin-worker.cjs'));
  await new Promise<void>((resolve) => process.once('disconnect', resolve));
  process.exit(0);
}
const version: string = legacyRequire(join(root, 'package.json')).version;
const restartExitCode = 75;
let relaunchRequested = false;
let started = false;
const rpc = createRPC(async (method, payload) => {
  if (method === 'app.start') {
    if (started) throw new Error('Desket runtime is already started');
    prepareProfileRoot(profileRoot);
    started = true;
    await desktopHost.dispatch('display.update', payload);
    await legacyRequire(join(root, 'dist/runtime/main.cjs')).startApplication();
    return;
  }
  return desktopHost.dispatch(method, payload);
}, () => {
  if (started) desktopHost.app.quit();
  const timer = setTimeout(() => process.exit(0), 1200);
  timer.unref();
});

const host = {
  call: rpc.call,
  send(method: string, params: any) {
    if (method === 'app.quit' || method === 'app.exit') {
      process.exitCode = typeof params?.code === 'number' ? params.code : 0;
      desktopHost.app.emit('quit', {}, process.exitCode);
      setImmediate(() => process.exit(method === 'app.quit' && relaunchRequested ? restartExitCode : process.exitCode));
      return;
    }
    if (method === 'app.relaunch') {
      relaunchRequested = true;
      return;
    }
    rpc.send(method, params);
  },
};
const desktopHost = createDesktopHost(host, {
  dataDir: join(profileRoot, 'appdata', 'Desket'),
  appPath: root,
  packaged: existsSync(join(root, 'desket-portable.json')),
  frontendDev: process.argv.includes('--frontend-dev'),
  async inspectHeap() {
    const { heapStats } = await import('bun:jsc');
    const stats = heapStats();
    const snapshot = Bun.generateHeapSnapshot();
    const classes = new Map<string, { name: string; bytes: number; count: number }>();
    // JavaScriptCore Inspector v3: [id, estimated bytes, class index, flags].
    if (snapshot.type === 'Inspector' && snapshot.version === 3 && snapshot.nodes.length % 4 === 0) {
      const { nodes, nodeClassNames } = snapshot;
      for (let i = 4; i < nodes.length; i += 4) {
        const name = nodeClassNames[nodes[i + 2]];
        const row = classes.get(name) ?? { name, bytes: 0, count: 0 };
        row.bytes += nodes[i + 1];
        row.count++;
        classes.set(name, row);
      }
    }
    return {
      bytes: stats.heapSize,
      capacityBytes: stats.heapCapacity,
      extraBytes: stats.extraMemorySize,
      objectCount: stats.objectCount,
      types: classes.size ? [...classes.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 12) :
        Object.entries(stats.objectTypeCounts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, count]) => ({ name, count })),
    };
  },
  version,
});
Reflect.set(globalThis, Symbol.for('desket.host'), desktopHost);
