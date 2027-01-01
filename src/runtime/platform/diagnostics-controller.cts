const { randomUUID }: typeof import('node:crypto') = require('node:crypto');
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const diagnosticExport: {
  prepareExport(logger: DiagnosticLogger, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  writeExport(file: string, report: Record<string, unknown>, options: { version: string }): Promise<{ count: number }>;
} = require('./diagnostic-export.cjs');

type DiagnosticEvent = { sender: { id: number } };
type ExportSide = 'request' | 'response';
type ExportItemInput = { entryId: string; requestId: string; sides: ExportSide[] };
type ExportBodyErrorCode =
  | 'export-in-progress'
  | 'selection-invalidated'
  | 'window-untrusted'
  | 'write-failed'
  | 'cleanup-failed'
  | 'file-exists';
type ExportFailureStage = 'serialize' | 'open' | 'write' | 'sync' | 'close' | 'publish' | 'cleanup';
const UNSUPPORTED_HARDLINK_CODES = new Set(['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EINVAL', 'EPERM']);

function safeErrorCode(error: unknown): string | undefined {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code) ? code : undefined;
}
type CaptureAttemptRecord = {
  id: string;
  batchId: string;
  requestId: string;
  attempt: number;
  startedAt: string;
  method: string;
  routeCategory: string;
  complete: boolean;
  captureFailed: boolean;
  requestHasContent: boolean;
  requestTruncated: boolean;
  requestUnsafe: boolean;
  requestAvailable: boolean;
  request: string;
  responseHasContent: boolean;
  responseTruncated: boolean;
  responseExceeded: boolean;
  responseInterrupted: boolean;
  responseUnsafe: boolean;
  responseAvailable: boolean;
  response: string;
  operation?: string;
  characterId?: string;
  status?: number;
};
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

function parseExportBodiesInput(input: Record<string, unknown>): { batchId: string; items: ExportItemInput[] } {
  const keys = Object.keys(input);
  if (keys.length !== 2 || !keys.includes('batchId') || !keys.includes('items')) {
    throw Error('Invalid diagnostic request');
  }
  if (typeof input.batchId !== 'string' || !input.batchId.trim()) {
    throw Error('Invalid diagnostic request');
  }
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 8) {
    throw Error('Invalid diagnostic request');
  }
  const seenEntries = new Set<string>();
  const items: ExportItemInput[] = [];
  for (const rawItem of input.items) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      throw Error('Invalid diagnostic request');
    }
    const itemObj = rawItem as Record<string, unknown>;
    const itemKeys = Object.keys(itemObj);
    if (
      itemKeys.length !== 3 ||
      !itemKeys.includes('entryId') ||
      !itemKeys.includes('requestId') ||
      !itemKeys.includes('sides')
    ) {
      throw Error('Invalid diagnostic request');
    }
    if (typeof itemObj.entryId !== 'string' || !itemObj.entryId.trim()) {
      throw Error('Invalid diagnostic request');
    }
    if (typeof itemObj.requestId !== 'string' || !itemObj.requestId.trim()) {
      throw Error('Invalid diagnostic request');
    }
    if (seenEntries.has(itemObj.entryId)) {
      throw Error('Invalid diagnostic request');
    }
    seenEntries.add(itemObj.entryId);
    if (!Array.isArray(itemObj.sides) || itemObj.sides.length < 1 || itemObj.sides.length > 2) {
      throw Error('Invalid diagnostic request');
    }
    const seenSides = new Set<ExportSide>();
    for (const side of itemObj.sides) {
      if ((side !== 'request' && side !== 'response') || seenSides.has(side)) {
        throw Error('Invalid diagnostic request');
      }
      seenSides.add(side);
    }
    items.push({ entryId: itemObj.entryId, requestId: itemObj.requestId, sides: [...seenSides] });
  }
  return { batchId: input.batchId, items };
}

function resolveSelectedAttempts(
  diagnostics: DiagnosticLogger,
  batchId: string,
  items: ExportItemInput[],
): Array<{ item: ExportItemInput; record: CaptureAttemptRecord }> | null {
  const status = diagnostics.captureStatus() as { active?: boolean; batchId?: string | null } | null;
  if (!status || status.active !== true || status.batchId !== batchId) {
    return null;
  }
  const resolved: Array<{ item: ExportItemInput; record: CaptureAttemptRecord }> = [];
  for (const item of items) {
    const read = diagnostics.readCaptureAttempt({
      batchId,
      requestId: item.requestId,
      entryId: item.entryId,
    }) as {
      active?: boolean;
      batchId?: string | null;
      found?: boolean;
      item?: { complete?: boolean };
      attempt?: CaptureAttemptRecord;
    } | null;
    if (
      !read ||
      read.active !== true ||
      read.batchId !== batchId ||
      read.found !== true ||
      !read.item?.complete ||
      !read.attempt?.complete
    ) {
      return null;
    }
    const attempt = read.attempt;
    if (attempt.batchId !== batchId || attempt.requestId !== item.requestId || attempt.id !== item.entryId) {
      return null;
    }
    if (item.sides.includes('request') && (attempt.requestAvailable !== true || attempt.requestUnsafe === true)) {
      return null;
    }
    if (item.sides.includes('response') && (attempt.responseAvailable !== true || attempt.responseUnsafe === true)) {
      return null;
    }
    resolved.push({ item, record: attempt });
  }
  return resolved;
}

function serializeExportRow(item: ExportItemInput, record: CaptureAttemptRecord): Record<string, unknown> {
  const row: Record<string, unknown> = {
    format: 'desket-model-bodies',
    schemaVersion: 1,
    startedAt: record.startedAt,
    requestId: record.requestId,
    attempt: record.attempt,
    ...(typeof record.operation === 'string' && record.operation ? { operation: record.operation } : {}),
    method: record.method,
    routeCategory: record.routeCategory,
    ...(typeof record.status === 'number' && Number.isFinite(record.status) ? { httpStatus: record.status } : {}),
  };
  if (item.sides.includes('request')) {
    row.request = record.request;
    const truncated = record.requestTruncated === true;
    row.requestTruncated = truncated;
    if (truncated) {
      row.requestIncompleteReason = 'size-limit';
    }
  }
  if (item.sides.includes('response')) {
    row.response = record.response;
    const exceeded = record.responseExceeded === true;
    const interrupted = record.responseInterrupted === true;
    const truncated = record.responseTruncated === true || exceeded || interrupted;
    row.responseTruncated = truncated;
    if (truncated) {
      row.responseIncompleteReason =
        exceeded && interrupted
          ? 'size-limit-and-interrupted'
          : interrupted
            ? 'interrupted'
            : 'size-limit';
    }
  }
  return row;
}

function registerDiagnosticsController({ app, ipcMain, diagnostics, trusted, window, native, dialog, writeClipboard }: DiagnosticOptions) {
  const pendingExports = new Map<string, { report: Record<string, unknown>; expires: number; busy: boolean; timer: ReturnType<typeof setTimeout> }>();
  let exportingBodies = false;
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
      if (command === 'export-model-bodies') {
        const parsed = parseExportBodiesInput(input);
        if (exportingBodies) {
          diagnostics.event('diagnostics.command.failed', {
            module: 'log',
            category: 'error',
            level: 'error',
            status: 'failed',
            details: { command, reason: 'export-in-progress' },
          });
          return { error: native($ => $['native-diagnostic-failed']), code: 'export-in-progress' };
        }
        exportingBodies = true;
        try {
          const recordBodyFailure = (reason: string, stage?: ExportFailureStage, err?: unknown) => {
            const errorCode = safeErrorCode(err);
            diagnostics.event('diagnostics.command.failed', {
              module: 'log',
              category: 'error',
              level: 'error',
              status: 'failed',
              details: {
                command,
                reason,
                ...(stage ? { stage } : {}),
                ...(errorCode ? { errorCode } : {}),
              },
            });
          };
          const failBodies = (code: ExportBodyErrorCode, stage?: ExportFailureStage, err?: unknown) => {
            recordBodyFailure(code, stage, err);
            return { error: native($ => $['native-diagnostic-failed']), code };
          };
          const emitExportedEvent = (count: number) => {
            try {
              diagnostics.event('diagnostics.exported', {
                module: 'log',
                category: 'action',
                details: { count, kind: 'model-bodies' },
              });
            } catch {
              // Post-commit diagnostic logging failure must never undo or fail a saved export.
            }
          };
          const isSameTrustedWindow = (ownerWindow: unknown, originalSenderId: unknown) =>
            trusted(event) &&
            typeof originalSenderId === 'number' &&
            event.sender?.id === originalSenderId &&
            Boolean(ownerWindow) &&
            window() === ownerWindow;

          if (!resolveSelectedAttempts(diagnostics, parsed.batchId, parsed.items)) {
            return failBodies('selection-invalidated');
          }

          const originalSenderId = event.sender?.id;
          const ownerWindow = window();
          const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
          const selected = await dialog.showSaveDialog(ownerWindow, {
            title: native($ => $['native-diagnostic-export-model-bodies']),
            defaultPath: `desket-model-bodies-${stamp}.jsonl`,
            filters: [{ name: 'JSONL', extensions: ['jsonl'] }],
          });
          if (selected.canceled || typeof selected.filePath !== 'string' || !selected.filePath) {
            return { cancelled: true };
          }
          if (!isSameTrustedWindow(ownerWindow, originalSenderId)) {
            return failBodies('window-untrusted');
          }
          if (!resolveSelectedAttempts(diagnostics, parsed.batchId, parsed.items)) {
            return failBodies('selection-invalidated');
          }

          const destination = selected.filePath;
          const destDir = path.dirname(destination);
          let stagingDir: string | null = null;
          let stagingFile: string | null = null;
          let stagingFileCreated = false;
          let stagingIdentity: { dev: bigint; ino: bigint } | null = null;
          let handle: Awaited<ReturnType<typeof fs.promises.open>> | null = null;

          const verifyStagedFile = async (file: string) => {
            if (!stagingIdentity) throw Error('Staging file identity unavailable');
            const st = await fs.promises.lstat(file, { bigint: true });
            if (st.isSymbolicLink() || !st.isFile() || st.dev !== stagingIdentity.dev || st.ino !== stagingIdentity.ino) {
              throw Error('Staging file identity mismatch');
            }
          };

          const cleanupStaging = async (): Promise<{ ok: boolean; error?: unknown }> => {
            try {
              if (stagingFile && stagingFileCreated) {
                try {
                  await verifyStagedFile(stagingFile);
                  await fs.promises.unlink(stagingFile);
                } catch (cleanupError) {
                  if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT') {
                    return { ok: false, error: cleanupError };
                  }
                }
              }
              if (stagingDir) {
                await fs.promises.rmdir(stagingDir);
              }
              return { ok: true };
            } catch (cleanupError) {
              return { ok: false, error: cleanupError };
            }
          };

          const abortWithStagingCleanup = async (
            reason: ExportBodyErrorCode,
            overrideStage?: ExportFailureStage,
            overrideErr?: unknown,
          ) => {
            let closeFailedErr: unknown = null;
            if (handle) {
              const activeHandle = handle;
              handle = null;
              try {
                await activeHandle.close();
              } catch (closeErr) {
                closeFailedErr = closeErr;
              }
            }
            const cleaned = await cleanupStaging();
            if (!cleaned.ok) {
              if (overrideStage) {
                recordBodyFailure(reason, overrideStage, overrideErr);
              }
              if (closeFailedErr) {
                recordBodyFailure('write-failed', 'close', closeFailedErr);
              }
              return failBodies('cleanup-failed', 'cleanup', cleaned.error);
            }
            if (closeFailedErr && !overrideStage) {
              return failBodies('write-failed', 'close', closeFailedErr);
            }
            return failBodies(reason, overrideStage, overrideErr);
          };

          try {
            stagingDir = await fs.promises.mkdtemp(path.join(destDir, '.desket-export-'));
            try {
              await fs.promises.chmod(stagingDir, 0o700);
            } catch {
              // Best-effort mode bits; Windows and some filesystems ignore or reject chmod.
            }
            stagingFile = path.join(stagingDir, `${randomUUID()}.jsonl`);
            handle = await fs.promises.open(stagingFile, 'wx', 0o600);
            stagingFileCreated = true;
            const st = await handle.stat({ bigint: true });
            if (!st.isFile() || typeof st.dev !== 'bigint' || typeof st.ino !== 'bigint' || st.ino === 0n) {
              throw Error('Staging file identity unavailable');
            }
            stagingIdentity = { dev: st.dev, ino: st.ino };
          } catch (openError) {
            return await abortWithStagingCleanup('write-failed', 'open', openError);
          }

          if (!isSameTrustedWindow(ownerWindow, originalSenderId)) {
            return await abortWithStagingCleanup('window-untrusted');
          }
          const liveResolved = resolveSelectedAttempts(diagnostics, parsed.batchId, parsed.items);
          if (!liveResolved) {
            return await abortWithStagingCleanup('selection-invalidated');
          }

          const lines = liveResolved.map(({ item, record }) => JSON.stringify(serializeExportRow(item, record)));
          const payload = Buffer.from(lines.join('\n') + '\n', 'utf8');

          let stage: ExportFailureStage = 'write';
          try {
            await handle.writeFile(payload);
            stage = 'sync';
            if (typeof handle.sync === 'function') await handle.sync();
            stage = 'close';
            const closingHandle = handle;
            handle = null;
            await closingHandle.close();
          } catch (ioError) {
            return await abortWithStagingCleanup('write-failed', stage, ioError);
          }

          try {
            await verifyStagedFile(stagingFile);
          } catch (verifyError) {
            return await abortWithStagingCleanup('write-failed', 'publish', verifyError);
          }
          if (!isSameTrustedWindow(ownerWindow, originalSenderId)) {
            return await abortWithStagingCleanup('window-untrusted');
          }
          if (!resolveSelectedAttempts(diagnostics, parsed.batchId, parsed.items)) {
            return await abortWithStagingCleanup('selection-invalidated');
          }

          let committed = false;
          try {
            await fs.promises.link(stagingFile, destination);
            committed = true;
          } catch (linkError) {
            const linkCode = (linkError as NodeJS.ErrnoException | null)?.code;
            if (linkCode === 'EEXIST') {
              const cleaned = await cleanupStaging();
              if (!cleaned.ok) {
                recordBodyFailure('file-exists', 'publish', linkError);
                return failBodies('cleanup-failed', 'cleanup', cleaned.error);
              }
              return failBodies('file-exists', 'publish', linkError);
            }
            if (typeof linkCode === 'string' && UNSUPPORTED_HARDLINK_CODES.has(linkCode)) {
              const cleaned = await cleanupStaging();
              if (!cleaned.ok) {
                return failBodies('cleanup-failed', 'cleanup', cleaned.error);
              }
              if (!isSameTrustedWindow(ownerWindow, originalSenderId)) {
                return failBodies('window-untrusted');
              }
              if (!resolveSelectedAttempts(diagnostics, parsed.batchId, parsed.items)) {
                return failBodies('selection-invalidated');
              }
              let directHandle: Awaited<ReturnType<typeof fs.promises.open>>;
              try {
                directHandle = await fs.promises.open(destination, 'wx', 0o600);
              } catch (directOpenErr) {
                const openCode = (directOpenErr as NodeJS.ErrnoException | null)?.code;
                return failBodies(openCode === 'EEXIST' ? 'file-exists' : 'write-failed', 'open', directOpenErr);
              }

              let directStage: ExportFailureStage = 'serialize';
              let closeFailed = false;
              try {
                if (!isSameTrustedWindow(ownerWindow, originalSenderId)) {
                  return { ...failBodies('window-untrusted'), targetState: 'empty-possible' };
                }
                const directResolved = resolveSelectedAttempts(diagnostics, parsed.batchId, parsed.items);
                if (!directResolved) {
                  return { ...failBodies('selection-invalidated'), targetState: 'empty-possible' };
                }
                try {
                  const directLines = directResolved.map(({ item, record }) =>
                    JSON.stringify(serializeExportRow(item, record)),
                  );
                  const directPayload = Buffer.from(directLines.join('\n') + '\n', 'utf8');
                  directStage = 'write';
                  await directHandle.writeFile(directPayload);
                  directStage = 'sync';
                  await directHandle.sync();
                } catch (directError) {
                  return {
                    ...failBodies('write-failed', directStage, directError),
                    targetState: directStage === 'serialize' ? 'empty-possible' : 'content-possible',
                  };
                }
              } finally {
                try {
                  await directHandle.close();
                } catch (closeError) {
                  recordBodyFailure('write-failed', 'close', closeError);
                  closeFailed = true;
                }
              }
              if (closeFailed) {
                return { error: native($ => $['native-diagnostic-failed']), code: 'write-failed', targetState: 'content-possible' };
              }
              emitExportedEvent(parsed.items.length);
              return { ok: true, count: parsed.items.length };
            }
            const cleaned = await cleanupStaging();
            if (!cleaned.ok) {
              recordBodyFailure('write-failed', 'publish', linkError);
              return failBodies('cleanup-failed', 'cleanup', cleaned.error);
            }
            return failBodies('write-failed', 'publish', linkError);
          }

          if (committed) {
            // A path can change between the source check and link. Never remove the destination.
            try {
              await verifyStagedFile(destination);
            } catch (verifyError) {
              const cleanup = await cleanupStaging();
              recordBodyFailure('write-failed', 'publish', verifyError);
              if (!cleanup.ok) recordBodyFailure('cleanup-failed', 'cleanup', cleanup.error);
              return { error: native($ => $['native-diagnostic-failed']) };
            }
            const cleaned = await cleanupStaging();
            if (!cleaned.ok) {
              try {
                recordBodyFailure('saved-cleanup-failed', 'cleanup', cleaned.error);
              } catch {
                // Never fail or delete destination after commit.
              }
              emitExportedEvent(lines.length);
              return { ok: true, count: lines.length, code: 'saved-cleanup-failed' };
            }
            emitExportedEvent(lines.length);
            return { ok: true, count: lines.length };
          }
        } finally {
          exportingBodies = false;
        }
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
