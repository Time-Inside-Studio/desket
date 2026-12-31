const { randomUUID }: typeof import('node:crypto') = require('node:crypto');
const fs: typeof import('node:fs') = require('node:fs');
const diagnosticExport: {
  prepareExport(logger: DiagnosticLogger, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  writeExport(file: string, report: Record<string, unknown>, options: { version: string }): Promise<{ count: number }>;
} = require('./diagnostic-export.cjs');

type DiagnosticEvent = { sender: { id: number } };
type DiagnosticLogger = {
  query(input: Record<string, unknown>, options?: Record<string, unknown>): Promise<{ events: Array<{ traceId?: string }>; overview?: unknown }>;
  runs(): unknown;
  health(): unknown;
  setLevel(level: unknown): unknown;
  setCapture(enabled: boolean): unknown;
  captureStatus(): unknown;
  readCapture(requestId: string): unknown;
  readCaptureAttempt(input: { batchId: string; requestId: string; entryId: string }): unknown;
  clearHistory(input: { runId: unknown }): unknown;
  event(name: string, details: Record<string, unknown>): unknown;
  info?(module: string, code: string, details?: Record<string, unknown>): unknown;
};
type DiagnosticOptions = {
  app: { getVersion(): string; once(name: string, listener: () => void): unknown };
  ipcMain: {
    on(name: string, listener: (event: DiagnosticEvent, detail: Record<string, unknown>) => void): unknown;
    handle(name: string, listener: (event: DiagnosticEvent, command: string, input?: Record<string, unknown>) => Promise<unknown>): unknown;
    removeListener(name: string, listener: (event: DiagnosticEvent, detail: Record<string, unknown>) => void): unknown;
    removeHandler(name: string): unknown;
  };
  diagnostics: DiagnosticLogger;
  trusted(event: DiagnosticEvent): boolean;
  window(): unknown;
  native(selector: (catalog: Record<string, string>) => string): string;
  dialog: {
    showMessageBox(window: unknown, options: Record<string, unknown>): Promise<{ response: number }>;
    showSaveDialog(window: unknown, options: Record<string, unknown>): Promise<{ canceled: boolean; filePath?: string }>;
  };
  writeClipboard(text: string): void;
};

function registerDiagnosticsController({ app, ipcMain, diagnostics, trusted, window, native, dialog, writeClipboard }: DiagnosticOptions) {
  const pendingExports = new Map<string, { report: Record<string, unknown>; expires: number; busy: boolean; timer: ReturnType<typeof setTimeout> }>();
  const forgetExport = (token: string) => {
    const item = pendingExports.get(token);
    if (item) clearTimeout(item.timer);
    pendingExports.delete(token);
  };
  const rendererError = (event: DiagnosticEvent, detail: Record<string, unknown>) => {
    if (!trusted(event) || !['script', 'resource', 'unhandled-rejection'].includes(String(detail?.kind))) return;
    diagnostics.event('renderer.error', { module: 'renderer', process: 'renderer', category: 'error', level: 'error', status: 'failed',
      details: { reason: detail.kind, count: detail.count, windowId: event.sender.id, resourceType: detail.resourceType,
        resourceScheme: detail.resourceScheme, resource: detail.resource } });
  };
  ipcMain.on('platform:renderer-error', rendererError);
  ipcMain.handle('platform:diagnostics', async (event, command, input = {}) => {
    if (!trusted(event)) return { error: 'Diagnostic access denied' };
    try {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid diagnostic request');
      if (command === 'overview') return (await diagnostics.query({ limit: 1 }, { overview: true })).overview;
      if (command === 'runs') return { runs: await diagnostics.runs() };
      if (command === 'snapshot') return await diagnostics.query(input, { overview: true });
      if (command === 'query') return await diagnostics.query(input);
      if (command === 'trace') return await diagnostics.query({ traceId: input.traceId, limit: 1000 });
      if (command === 'incident') {
        const match = await diagnostics.query({ incidentId: input.incidentId, limit: 1 }), incident = match.events[0];
        return incident?.traceId ? { incident, ...await diagnostics.query({ traceId: incident.traceId, limit: 1000 }) }
          : { incident: incident || null, ...match };
      }
      if (command === 'copy-incident') {
        const report = await diagnosticExport.prepareExport(diagnostics, { incidentId: input.incidentId });
        writeClipboard(JSON.stringify({ incidentId: report.incidentId, gaps: report.gaps, events: report.events }, null, 2));
        return { ok: true };
      }
      if (command === 'model-capture' && typeof input.enabled === 'boolean') return diagnostics.setCapture(input.enabled);
      if (command === 'model-capture-status') {
        if (Object.keys(input).length > 0) throw Error('Invalid diagnostic request');
        return diagnostics.captureStatus();
      }
      if (command === 'model-bodies') {
        const keys = Object.keys(input);
        if ('batchId' in input || 'entryId' in input) {
          if (keys.length !== 3 || keys.some(k => !['batchId', 'requestId', 'entryId'].includes(k))) {
            throw Error('Invalid diagnostic request');
          }
          if (
            typeof input.batchId !== 'string' || !input.batchId.trim() ||
            typeof input.requestId !== 'string' || !input.requestId.trim() ||
            typeof input.entryId !== 'string' || !input.entryId.trim()
          ) {
            throw Error('Invalid diagnostic request');
          }
          return diagnostics.readCaptureAttempt({
            batchId: input.batchId,
            requestId: input.requestId,
            entryId: input.entryId,
          });
        }
        if (keys.length === 1 && typeof input.requestId === 'string' && input.requestId.trim()) {
          return diagnostics.readCapture(input.requestId);
        }
        throw Error('Invalid diagnostic request');
      }
      if (command === 'settings') return input.level ? await diagnostics.setLevel(input.level) : { health: diagnostics.health() };
      if (command === 'export-log') {
        const result = await diagnostics.query({ ...input, limit: 1000 });
        const selected = await dialog.showSaveDialog(window(), {
          title: native($ => $['native-diagnostic-export']),
          defaultPath: 'desket-runtime-' + new Date().toISOString().slice(0, 10) + '.jsonl',
          filters: [{ name: 'JSONL', extensions: ['jsonl', 'log'] }],
        });
        if (selected.canceled || !selected.filePath) return { cancelled: true };
        const lines = result.events.map((row: unknown) => JSON.stringify(row)).join('\n') + (result.events.length ? '\n' : '');
        await fs.promises.writeFile(selected.filePath, lines, { encoding: 'utf8', flag: 'wx' });
        diagnostics.info?.('log', 'log.exported', { count: result.events.length });
        return { count: result.events.length, filePath: selected.filePath };
      }
      if (command === 'clear') {
        const choice = await dialog.showMessageBox(window(), { type: 'question', message: native($ => $['native-diagnostic-clear-confirm']),
          buttons: [native($ => $['native-diagnostic-clear']), native($ => $['native-confirm-cancel'])], defaultId: 1, cancelId: 1 });
        return choice.response === 0 ? await diagnostics.clearHistory({ runId: input.runId }) : { cancelled: true };
      }
      if (command === 'export-preview') {
        const report = await diagnosticExport.prepareExport(diagnostics, input), token = randomUUID();
        for (const [key, value] of pendingExports) if (value.expires < Date.now()) forgetExport(key);
        if (pendingExports.size >= 2) forgetExport(pendingExports.keys().next().value!);
        const timer = setTimeout(() => forgetExport(token), 300000);
        timer.unref?.();
        pendingExports.set(token, { report: JSON.parse(JSON.stringify(report)), expires: Date.now() + 300000, busy: false, timer });
        return { ...report, token };
      }
      if (command === 'export') {
        if (Object.keys(input).some(key => key !== 'token') || typeof input.token !== 'string') throw Error('Invalid diagnostic export');
        const prepared = pendingExports.get(input.token);
        if (!prepared || prepared.expires < Date.now() || prepared.busy) throw Error('Diagnostic preview expired');
        prepared.busy = true;
        try {
          const selected = await dialog.showSaveDialog(window(), { title: native($ => $['native-diagnostic-export']),
            defaultPath: 'desket-diagnostics-' + new Date().toISOString().slice(0, 10) + '.zip',
            filters: [{ name: native($ => $['native-diagnostic-package']), extensions: ['zip'] }] });
          if (selected.canceled || !selected.filePath) return { cancelled: true };
          const result = await diagnosticExport.writeExport(selected.filePath, prepared.report, { version: app.getVersion() });
          forgetExport(input.token);
          diagnostics.event('diagnostics.exported', { module: 'log', category: 'action', details: { count: result.count } });
          return result;
        } finally { prepared.busy = false; }
      }
      throw Error('Invalid diagnostic command');
    } catch (error) {
      diagnostics.event('diagnostics.command.failed', { module: 'log', category: 'error', level: 'error', status: 'failed', details: { command }, error });
      return { error: native($ => $['native-diagnostic-failed']) };
    }
  });
  app.once('will-quit', () => {
    for (const token of pendingExports.keys()) forgetExport(token);
    ipcMain.removeListener('platform:renderer-error', rendererError);
    ipcMain.removeHandler('platform:diagnostics');
  });
}

module.exports = { registerDiagnosticsController };
