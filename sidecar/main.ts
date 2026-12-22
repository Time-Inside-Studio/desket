import { Console } from 'node:console';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { createDesktopHost } from './desktop-host';
import { prepareProfileRoot } from './profile-root';
import { createRPC } from './rpc';
import { beginHostDisconnect } from './disconnect';
import { isHostEvent } from '../src/shared/contracts/host-events';

Reflect.set(globalThis, 'console', new Console({ stdout: process.stderr, stderr: process.stderr }));
if (process.argv[2] === 'package') {
  const adjacent = dirname(process.execPath);
  const resources = join(adjacent, '..', 'Resources');
  const appRoot = process.platform === 'darwin' && adjacent.endsWith('/Contents/MacOS') &&
    existsSync(join(resources, 'desket-portable.json')) ? resources : adjacent;
  Reflect.set(globalThis, Symbol.for('desket.runtimeRoot'), appRoot);
  const load = createRequire(join(appRoot, 'package.json'));
  const cli = load(join(appRoot, 'dist/runtime/platform/package-cli.cjs'));
  process.exit(await cli.main(process.argv.slice(3)));
}
const root = resolve(process.cwd());
const profileArg = process.argv.find((value) => value.startsWith('--profile-root='));
const profileRoot = profileArg?.slice('--profile-root='.length) ?? join(root, 'output', 'platform-dev-data-mygo-v5');
if (!isAbsolute(profileRoot)) throw new Error('The Desket profile root must be absolute.');
if (!profileArg) process.argv.push('--profile-root=' + profileRoot);

const legacyRequire = createRequire(join(root, 'package.json'));
if (process.argv.includes('--desket-plugin-worker')) {
  legacyRequire(join(root, 'dist/runtime/platform/package-plugin-worker.cjs'));
  await new Promise<void>((resolve) => process.once('disconnect', resolve));
  process.exit(0);
}
const metadata = legacyRequire(join(root, 'package.json'));
const version: string = metadata.version;
const restartExitCode = 75;
let relaunchRequested = false;
let started = false;
let exiting = false;
let systemLog: any;
let rejectionEscalating = false;
const runId = process.argv.find((value) => value.startsWith('--desket-run-id='))?.slice('--desket-run-id='.length);
const hostRoot = process.argv
  .find((value) => value.startsWith('--desket-diagnostics-root='))
  ?.slice('--desket-diagnostics-root='.length);
process.on('uncaughtExceptionMonitor', (error) => {
  if (rejectionEscalating) return;
  systemLog?.emergency('runtime.uncaught-exception', {
    module: 'runtime',
    category: 'error',
    level: 'fatal',
    status: 'failed',
    error,
  });
});
process.on('unhandledRejection', (error) => {
  systemLog?.emergency('runtime.unhandled-rejection', {
    module: 'runtime',
    category: 'error',
    level: 'fatal',
    status: 'failed',
    error,
  });
  rejectionEscalating = true;
  queueMicrotask(() => {
    throw error;
  });
});
const rpc = createRPC(
  async (method, payload) => {
    if (method === 'pet.render-error' || method === 'pet.render-recovered' || method === 'pet.render-panic') {
      if (isHostEvent(method, payload) !== true) throw new Error('rpc-invalid-host-event');
      const failed = method !== 'pet.render-recovered';
      systemLog?.event(
        method === 'pet.render-panic'
          ? 'native.render.panicked'
          : failed
            ? 'native.render.failed'
            : 'native.render.recovered',
        {
          module: 'render',
          category: failed ? 'error' : 'recovery',
          level: method === 'pet.render-panic' ? 'fatal' : failed ? 'error' : 'info',
          status: failed ? 'failed' : 'succeeded',
          scope: { traceId: payload?.traceId, instanceId: payload?.instanceId },
          details: {
            windowId: payload?.id,
            count: payload?.count,
            reason: payload?.reason,
            systemCode: payload?.systemCode,
            resource: payload?.resource,
          },
        },
      );
      return;
    }
    if (method === 'app.start') {
      if (started) throw new Error('Desket runtime is already started');
      prepareProfileRoot(profileRoot);
      started = true;
      const diagnostics = legacyRequire(join(root, 'dist/runtime/platform/system-logger.cjs'));
      systemLog = diagnostics.createSystemLogger({
        root: join(profileRoot, 'appdata', 'Desket'),
        appRoot: root,
        buildId: metadata.desketBuildId,
        profileRoot,
        hostRoot,
        ...(runId ? { runId } : {}),
      });
      Reflect.set(globalThis, Symbol.for('desket.diagnostics'), systemLog);
      const runtimeHash = diagnostics.fileHash(root, 'dist/runtime/main.cjs');
      systemLog.event('runtime.started', { module: 'runtime', status: 'started', details: { version, runtimeHash } });
      try {
        await desktopHost.dispatch('display.update', payload);
        await legacyRequire(join(root, 'dist/runtime/main.cjs')).startApplication();
        systemLog.event('runtime.initialized', { module: 'runtime' });
      } catch (error) {
        systemLog.event('runtime.start-failed', {
          module: 'runtime',
          category: 'error',
          level: 'error',
          status: 'failed',
          error,
        });
        await systemLog.flush();
        throw error;
      }
      return;
    }
    return desktopHost.dispatch(method, payload);
  },
  () => {
    if (!started) { process.exit(0); return; }
    beginHostDisconnect(desktopHost.app, () => {
      systemLog?.emergency('runtime.disconnect-shutdown-timeout', {
        module: 'runtime', category: 'error', level: 'fatal', status: 'failed',
      });
      process.exit(1);
    });
  },
  (kind, method, error) => {
    if (kind === 'disconnected' && exiting) return;
    systemLog?.event('rpc.failed', {
      module: 'rpc',
      category: 'system',
      level: 'warn',
      status: 'failed',
      details: { reason: kind, ...(method ? { method } : {}) },
      error,
    });
  },
  () => systemLog?.context(),
);

const host = {
  call: rpc.call,
  send(method: string, params: any) {
    if (method === 'app.quit' || method === 'app.exit') {
      if (exiting) return;
      exiting = true;
      process.exitCode = typeof params?.code === 'number' ? params.code : 0;
      desktopHost.app.emit('quit', {}, process.exitCode);
      const code = method === 'app.quit' && relaunchRequested ? restartExitCode : process.exitCode;
      const timeout = new Promise<void>((resolve) => setTimeout(resolve, 1000));
      void Promise.race([systemLog?.close({ exitCode: code, restarting: method === 'app.quit' && relaunchRequested }) || Promise.resolve(), timeout]).finally(() => process.exit(code));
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
const opening = process.argv.find((arg) => arg.startsWith('--open-petpkg='));
if (opening) await desktopHost.dispatch('app.activate', { packagePath: opening.slice('--open-petpkg='.length) });
Reflect.set(globalThis, Symbol.for('desket.host'), desktopHost);
