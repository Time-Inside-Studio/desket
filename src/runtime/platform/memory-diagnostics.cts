// @ts-nocheck — Runs with Electron or its Bun compatibility layer.
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const rendererProbe = `(() => {
  const heap = performance.memory;
  const images = new Map();
  for (const image of document.images) {
    if (image.currentSrc && image.naturalWidth && image.naturalHeight) {
      const bytes = image.naturalWidth * image.naturalHeight * 4;
      images.set(image.currentSrc, Math.max(images.get(image.currentSrc) || 0, bytes));
    }
  }
  const canvases = [...document.querySelectorAll('canvas')];
  return {
    heapBytes: heap?.usedJSHeapSize ?? null,
    domNodes: document.getElementsByTagName('*').length,
    images: images.size,
    imageBytes: [...images.values()].reduce((sum, bytes) => sum + bytes, 0),
    canvasBytes: canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height * 4, 0),
    canvases: canvases.length,
  };
})()`;

function createMemoryDiagnostics({ app, BrowserWindow, runtimeServices, packageService, characterLibrary }) {
  const pendingRenderers = new WeakMap();
  let pendingSample;

  function inspectRenderer(contents) {
    let pending = pendingRenderers.get(contents);
    if (!pending) {
      pending = contents.executeJavaScript(rendererProbe).catch(() => null).finally(() => pendingRenderers.delete(contents));
      pendingRenderers.set(contents, pending);
    }
    return new Promise(resolve => {
      const timeout = setTimeout(() => resolve(null), 1200);
      pending.then(value => { clearTimeout(timeout); resolve(value); });
    });
  }

  async function collect(detail) {
    const sampledAt = Date.now();
    const started = performance.now();
    const { rss, heapUsed, heapTotal, external, arrayBuffers } = process.memoryUsage();
    const windows = BrowserWindow.getAllWindows().filter(window => !window.isDestroyed());
    const [native, rendererRows] = await Promise.all([
      app.getDesketMemory?.(detail) ?? null,
      Promise.all(windows.map(async window => {
        const contents = window.webContents;
        const enginePage = !window.nativeFrames && !contents.isLoading() && contents.getURL();
        const route = new URL(enginePage || contents.getURL() || 'about:blank').pathname;
        return {
          id: window.id, kind: window.nativeFrames ? 'pet' : path.posix.basename(route).replace(/\.html$/, '') || 'webview',
          visible: window.isVisible(), renderer: enginePage ? await inspectRenderer(contents) : null,
        };
      })),
    ]);
    const desktop = native?.desktop;
    const workers = new Map((packageService?.plugins?.memoryWorkers?.() ?? []).map(worker => [worker.pid, worker.name]));
    const rawProcesses = desktop?.processes ?? app.getAppMetrics?.().map(metric => ({
      pid: metric.pid, name: metric.name || metric.type,
      workingBytes: metric.memory.workingSetSize * 1024,
      ...(metric.memory.privateBytes === undefined ? {} : { privateBytes: metric.memory.privateBytes * 1024 }),
      kind: metric.type === 'GPU' ? 'gpu' : metric.type.toLowerCase(),
    })) ?? [];
    const processes = rawProcesses.map(row => ({
      ...row,
      name: workers.get(row.pid) ?? row.name,
      kind: row.pid === process.pid ? 'runtime' : workers.has(row.pid) ? 'plugin' : row.kind ||
        (/webview|webkit/i.test(row.name) ? 'webview-child' : 'child'),
    }));
    const showProcess = new Set(processes.map(row => row.pid));
    if (!showProcess.has(process.pid)) processes.push({ pid: process.pid, name: process.versions.bun ? 'Bun' : 'Electron', workingBytes: rss, kind: 'runtime' });
    for (const [pid, name] of workers) {
      if (!showProcess.has(pid)) processes.push({ pid, name, workingBytes: null, kind: 'plugin' });
    }
    processes.sort((a,b) => (b.workingBytes ?? 0) - (a.workingBytes ?? 0));

    const nativeWindows = new Map((desktop?.windows ?? []).map(row => [row.id, row]));
    return {
      sampledAt, elapsedMs: Math.round(performance.now() - started),
      processes, processInfo: desktop?.processInfo ?? true,
      windows: rendererRows.map(row => ({ ...row, ...nativeWindows.get(row.id) })),
      runtime: {
        name: process.versions.bun ? 'Bun' : 'Electron', pid: process.pid,
        rss, heapUsed, heapTotal, external, arrayBuffers,
        roles: runtimeServices?.inspect().roles ?? 0, plugins: workers.size,
        cachedPacks: characterLibrary?.packCache?.size ?? 0,
        cachedPackEntries: [...(characterLibrary?.packCache?.values() ?? [])].reduce((sum, value) => sum + value.pack.cache.size, 0),
      },
      go: desktop?.go,
      devAssets: app.getDesketDevAssets?.(),
      ...(detail ? { allocations: desktop?.allocations ?? [], heap: native?.heap } : {}),
    };
  }

  return async function sample(detail) {
    if (pendingSample) {
      if (!detail || pendingSample.detail) return pendingSample.result;
      try { await pendingSample.result; } catch {}
      return sample(detail);
    }
    const result = collect(detail).finally(() => { pendingSample = null; });
    pendingSample = { detail, result };
    return result;
  };
}

module.exports = { createMemoryDiagnostics };
