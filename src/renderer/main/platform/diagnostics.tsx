import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, RefreshCw } from 'lucide-react';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../shared/ui/dialog';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { EmptyState, Notice, PageToolbar } from '../../shared/ui/page-layout';
import { SearchInput } from '../../shared/ui/input';
import { NativeSelect } from '../../shared/ui/native-select';
import { registerNamespacedResources } from '../../shared/i18n';
import {
  buildExportSelectionSummary,
  createCaptureStateController,
  describeAttemptOutcome,
  formatRemaining,
  getLatestCapturedItem,
  groupCapturedAttempts,
  isExportableAttempt,
  resolveTimelineCaptureMatch,
  summarizeTimelineBadgeKeys,
  validateExportSelection,
  type CaptureAttemptOutcome,
  type CaptureAttemptRecord,
  type ExportBodiesFeedback,
} from './diagnostics-capture';
import { diagnosticEvents, diagnosticsCatalogs, type DiagnosticsKey } from './diagnostics-text';

registerNamespacedResources('diagnostics', diagnosticsCatalogs);

type LogEvent = {
  eventId: string;
  utcTime: string;
  code: string;
  module: string;
  level: string;
  status: string;
  details?: Record<string, unknown>;
  error?: { code?: string; type?: string };
};
type CapturedAttempt = Partial<CaptureAttemptRecord> & {
  attempt: number;
  method: string;
  route: string;
  status?: number;
  request: string;
  response: string;
  requestTruncated: boolean;
  responseTruncated: boolean;
};
type LogResult = { events: LogEvent[]; gaps?: string[]; health?: Record<string, any> };

async function logger(command: string, input: Record<string, unknown> = {}) {
  const result = await window.platform.diagnostics(command, input);
  if (result?.error) throw Error(result.error);
  return result;
}

function formatLine(row: LogEvent, locale: string) {
  const time = new Date(row.utcTime).toLocaleString(locale, { hour12: false });
  const details = row.details && Object.keys(row.details).length ? ' ' + JSON.stringify(row.details) : '';
  const error = row.error ? ' error=' + JSON.stringify(row.error) : '';
  return (
    time + ' ' + row.level.toUpperCase().padEnd(5) + ' ' + row.module.padEnd(16) + ' ' + row.code + details + error
  );
}

function outcomeBadge(outcome: CaptureAttemptOutcome): {
  key: DiagnosticsKey;
  variant: 'default' | 'secondary' | 'success' | 'warning' | 'destructive';
} {
  switch (outcome) {
    case 'in-progress':
      return { key: 'outcomeInProgress', variant: 'default' };
    case 'capture-failed':
      return { key: 'outcomeCaptureFailed', variant: 'destructive' };
    case 'partial':
      return { key: 'outcomePartial', variant: 'warning' };
    case 'unavailable':
      return { key: 'outcomeUnavailable', variant: 'warning' };
    case 'no-body':
      return { key: 'noBody', variant: 'secondary' };
    case 'available':
      return { key: 'outcomeAvailable', variant: 'success' };
  }
}

function timelineOutcomeMeta(outcome: CaptureAttemptOutcome): {
  key: DiagnosticsKey;
  variant: 'default' | 'secondary' | 'success' | 'warning' | 'destructive';
} {
  switch (outcome) {
    case 'in-progress':
      return { key: 'timelineBodyInProgress', variant: 'default' };
    case 'capture-failed':
      return { key: 'timelineBodyFailed', variant: 'destructive' };
    case 'partial':
      return { key: 'timelineBodyPartial', variant: 'warning' };
    case 'unavailable':
      return { key: 'timelineBodyUnavailable', variant: 'warning' };
    case 'no-body':
      return { key: 'timelineBodyNoBody', variant: 'secondary' };
    case 'available':
      return { key: 'timelineBodyAvailable', variant: 'success' };
  }
}

function CapturedAttemptViewer({
  item,
  copyStatus,
  onCopyStatus,
  text,
}: {
  item: CapturedAttempt;
  copyStatus?: DiagnosticsKey;
  onCopyStatus: (status: DiagnosticsKey) => void;
  text: (key: DiagnosticsKey, options?: Record<string, string | number>) => string;
}) {
  return (
    <section className="grid min-w-0 gap-tight">
      <h4 className="font-mono text-caption break-all">
        #{item.attempt} {item.method} {item.route || item.routeCategory} {item.status ?? ''}
      </h4>
      {item.captureFailed && <Notice tone="warning">{text('captureFailedNotice')}</Notice>}
      {copyStatus && (
        <p role="status" className="text-caption">
          {text(copyStatus)}
        </p>
      )}
      {(['request', 'response'] as const).map((side) => {
        const truncated = side === 'request' ? item.requestTruncated : item.responseTruncated;
        const unsafe = side === 'request' ? item.requestUnsafe === true : item.responseUnsafe === true;
        const exceeded = side === 'response' && item.responseExceeded === true;
        const interrupted = side === 'response' && item.responseInterrupted === true;
        const content = item[side];
        return (
          <details key={side} open={side === 'response'}>
            <summary className="cursor-pointer text-body font-medium">
              {text(side === 'request' ? 'requestBody' : 'responseBody')}
              {truncated && ' / ' + text('partialBody')}
            </summary>
            {exceeded && <p className="text-caption text-muted-foreground">{text('captureExceededHint')}</p>}
            {interrupted && <p className="text-caption text-muted-foreground">{text('captureInterruptedHint')}</p>}
            {unsafe ? (
              <Notice tone="warning" className="mt-1">
                {text('captureUnsafeNotice')}
              </Notice>
            ) : (
              <>
                {content && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(content);
                        onCopyStatus('bodyCopied');
                      } catch {
                        onCopyStatus('copyManually');
                      }
                    }}
                  >
                    {text(side === 'request' ? 'copyRequest' : 'copyResponse')}
                  </Button>
                )}
                <pre
                  tabIndex={0}
                  className="max-h-[32vh] overflow-auto whitespace-pre-wrap break-all rounded-control bg-muted p-field text-caption select-text"
                >
                  {content || text('noBody')}
                </pre>
              </>
            )}
          </details>
        );
      })}
    </section>
  );
}

function CaptureSelectionPreview({
  selection,
  selectedAttempt,
  onRetry,
  onCopyStatus,
  text,
  maxHeightClass,
}: {
  selection: ReturnType<typeof createCaptureStateController>['getState'] extends () => infer S
    ? S extends { selection: infer Sel }
      ? Sel
      : never
    : never;
  selectedAttempt: CapturedAttempt | undefined;
  onRetry: () => void;
  onCopyStatus: (next: DiagnosticsKey) => void;
  text: (key: DiagnosticsKey, options?: Record<string, string | number>) => string;
  maxHeightClass: string;
}) {
  return (
    <div className={`grid ${maxHeightClass} min-w-0 content-start gap-field overflow-auto`}>
      {selection.unavailableReason === 'evicted' ? (
        <Notice tone="warning">{text('captureEvictedNotice')}</Notice>
      ) : selection.unavailableReason === 'not-found' ? (
        <Notice tone="warning">{text('captureNotFoundNotice')}</Notice>
      ) : !selection.selected ? (
        <p className="text-body text-muted-foreground">{text('captureSelectPrompt')}</p>
      ) : selection.loading ? (
        <p className="text-body text-muted-foreground">{text('captureLoadingBody')}</p>
      ) : selection.error ? (
        <Notice tone="error" className="flex flex-wrap items-center justify-between gap-tight">
          <span>{text('captureReadError')}</span>
          <Button size="sm" variant="outline" onClick={onRetry}>
            {text('captureRetry')}
          </Button>
        </Notice>
      ) : selection.result?.found && !selection.result.attempt ? (
        <Notice className="flex flex-wrap items-center justify-between gap-tight">
          <span>{text('captureInProgressNotice')}</span>
          <Button size="sm" variant="outline" onClick={onRetry}>
            {text('refresh')}
          </Button>
        </Notice>
      ) : selectedAttempt ? (
        <CapturedAttemptViewer
          item={selectedAttempt}
          copyStatus={selection.copyStatus as DiagnosticsKey | undefined}
          onCopyStatus={onCopyStatus}
          text={text}
        />
      ) : (
        <p className="text-body text-muted-foreground">{text('captureSelectPrompt')}</p>
      )}
    </div>
  );
}

export default function Diagnostics({
  initialTrace = '',
  initialIncident = '',
}: {
  initialTrace?: string;
  initialIncident?: string;
}) {
  const { t, i18n } = useTranslation('diagnostics');
  const text = useCallback(
    (key: DiagnosticsKey, options?: Record<string, string | number>) => t(($) => $[key], options),
    [t],
  );
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [level, setLevel] = useState('');
  const [module, setModule] = useState('');
  const [search, setSearch] = useState(initialTrace || initialIncident);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [health, setHealth] = useState<Record<string, any>>({});

  const [detail, setDetail] = useState<LogEvent | null>(null);
  const request = useRef(0);
  const detailAutoSelectedRef = useRef<string | null>(null);
  const [detailEvictedAttempt, setDetailEvictedAttempt] = useState<number | null>(null);

  const captureControllerRef = useRef<ReturnType<typeof createCaptureStateController> | null>(null);
  if (!captureControllerRef.current) {
    captureControllerRef.current = createCaptureStateController({
      callStatus: () => logger('model-capture-status'),
      callReadAttempt: (input) =>
        logger('model-bodies', { batchId: input.batchId, requestId: input.requestId, entryId: input.entryId }),
      callToggle: (enabled) => logger('model-capture', { enabled }),
    });
  }
  const captureController = captureControllerRef.current;
  const captureState = useSyncExternalStore(
    captureController.subscribe,
    captureController.getState,
    captureController.getState,
  );
  const captureStatus = captureState.summary.status;
  const captureActive = captureStatus?.active === true;
  const captureUntil = captureActive ? captureStatus.until : 0;

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [captureDialogOpen, setCaptureDialogOpen] = useState(false);

  useEffect(() => {
    const syncVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
        void captureController.pollOnce();
      }
    };
    if (document.visibilityState === 'visible') {
      void captureController.pollOnce();
    }
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      captureController.cancelInFlight();
    };
  }, [captureController]);

  useEffect(() => {
    if (!captureActive || !captureUntil) return;
    let pollTimer: number | undefined;
    let tickTimer: number | undefined;

    const stopTimers = () => {
      if (pollTimer !== undefined) {
        window.clearInterval(pollTimer);
        pollTimer = undefined;
      }
      if (tickTimer !== undefined) {
        window.clearInterval(tickTimer);
        tickTimer = undefined;
      }
    };

    const startTimers = () => {
      stopTimers();
      if (document.visibilityState !== 'visible') return;
      const current = Date.now();
      setNowMs(current);
      captureController.checkExpiry(current);
      pollTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void captureController.pollOnce();
        }
      }, 2000);
      tickTimer = window.setInterval(() => {
        if (document.visibilityState !== 'visible') return;
        const tickNow = Date.now();
        setNowMs(tickNow);
        captureController.checkExpiry(tickNow);
      }, 1000);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') startTimers();
      else stopTimers();
    };

    startTimers();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stopTimers();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [captureActive, captureUntil, captureController]);

  const detailMatch = useMemo(
    () => (detail ? resolveTimelineCaptureMatch(detail, captureState.summary) : null),
    [detail, captureState.summary],
  );

  const detailSlots = useMemo(() => {
    if (!detailMatch || detailMatch.kind !== 'matched') return [];
    const retained = detailMatch.attempts.map((item) => ({
      kind: 'retained' as const,
      attempt: item.attempt,
      item,
    }));
    const evicted = detailMatch.evicted.map((ev) => ({
      kind: 'evicted' as const,
      attempt: ev.attempt,
      evicted: ev,
    }));
    return [...retained, ...evicted].sort((a, b) => a.attempt - b.attempt);
  }, [detailMatch]);

  useEffect(() => {
    detailAutoSelectedRef.current = null;
    setDetailEvictedAttempt(null);
    captureController.clearDetailSelection();
  }, [detail?.eventId, captureController]);

  useEffect(() => {
    if (!detail || !detailMatch || detailMatch.kind !== 'matched' || !detailMatch.attempts.length) return;
    const batchId = captureStatus?.batchId;
    if (!batchId) return;
    const key = `${detail.eventId}:${batchId}`;
    if (detailAutoSelectedRef.current === key) return;
    detailAutoSelectedRef.current = key;
    const first = detailMatch.attempts[0];
    setDetailEvictedAttempt(null);
    void captureController.selectDetailAttempt({
      batchId: first.batchId,
      requestId: first.requestId,
      entryId: first.id,
    });
  }, [detail, detailMatch, captureStatus?.batchId, captureController]);

  const load = useCallback(async () => {
    const generation = ++request.current;
    setBusy(true);
    try {
      const filter = {
        ...(level ? { level } : {}),
        ...(module ? { module } : {}),
        ...(initialTrace ? { traceId: initialTrace } : {}),
        ...(initialIncident ? { incidentId: initialIncident } : {}),
        limit: 1000,
      };
      const result: LogResult = await logger('query', filter);
      if (generation !== request.current) return;
      setEvents(result.events || []);
      setHealth(result.health || {});
      setMessage(result.gaps?.length ? text('missingEvidence') + result.gaps.join(', ') : '');
    } catch (error) {
      if (generation === request.current) setMessage(error instanceof Error ? error.message : text('unavailable'));
    } finally {
      if (generation === request.current) setBusy(false);
    }
  }, [initialIncident, initialTrace, level, module, text]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => {
      request.current++;
      window.clearInterval(timer);
    };
  }, [load]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle || needle === initialTrace.toLowerCase() || needle === initialIncident.toLowerCase()) return events;
    return events.filter((row) => JSON.stringify(row).toLowerCase().includes(needle));
  }, [events, initialIncident, initialTrace, search]);

  const latestItem = useMemo(() => getLatestCapturedItem(captureStatus?.items ?? []), [captureStatus?.items]);
  const captureGroups = useMemo(() => groupCapturedAttempts(captureStatus?.items ?? []), [captureStatus?.items]);
  const exportState = captureState.exportSelection;
  const exportValidation = useMemo(
    () => validateExportSelection(exportState.selected, captureStatus),
    [exportState.selected, captureStatus],
  );
  const exportSummary = useMemo(
    () => buildExportSelectionSummary(exportState.selected, captureStatus),
    [exportState.selected, captureStatus],
  );
  const hasSelectedExportEntries = Object.keys(exportState.selected).length > 0;

  const exportFeedbackNotice = useMemo(() => {
    const feedback: ExportBodiesFeedback | null = exportState.feedback;
    if (!feedback) return null;
    switch (feedback.kind) {
      case 'success':
        return { tone: 'success' as const, text: text('exportModelBodiesSuccess', { count: feedback.count }) };
      case 'cancelled':
        return { tone: undefined, text: text('exportModelBodiesCancelled') };
      case 'selection-invalidated':
        return { tone: 'warning' as const, text: text('exportSelectionInvalidated') };
      case 'file-exists':
        return { tone: 'warning' as const, text: text('exportFileExists') };
      case 'write-failed':
        return { tone: 'error' as const, text: text('exportWriteFailed') };
      case 'cleanup-failed':
        return { tone: 'error' as const, text: text('exportCleanupFailed') };
      case 'export-in-progress':
        return { tone: 'warning' as const, text: text('exportInProgress') };
      case 'window-untrusted':
        return { tone: 'error' as const, text: text('exportWindowUntrusted') };
      case 'failed':
        return { tone: 'error' as const, text: feedback.message || text('exportWriteFailed') };
    }
  }, [exportState.feedback, text]);

  const exportModelBodies = async () => {
    if (!captureStatus?.active || !captureStatus.batchId || !exportValidation.valid || exportState.exporting) {
      captureController.setExportFeedback({ kind: 'selection-invalidated' });
      return;
    }
    captureController.setExporting(true);
    try {
      const result = (await window.platform.diagnostics('export-model-bodies', {
        batchId: captureStatus.batchId,
        items: exportValidation.items,
      })) as
        | { ok?: boolean; count?: number; cancelled?: boolean; error?: string; code?: string }
        | undefined;
      if (result?.cancelled) {
        captureController.closeExportConfirm();
        captureController.setExportFeedback({ kind: 'cancelled' });
        return;
      }
      if (result?.ok && typeof result.count === 'number') {
        captureController.closeExportConfirm();
        captureController.setExportFeedback({ kind: 'success', count: result.count });
        return;
      }
      if (
        result?.code === 'selection-invalidated' ||
        result?.code === 'file-exists' ||
        result?.code === 'write-failed' ||
        result?.code === 'cleanup-failed' ||
        result?.code === 'export-in-progress' ||
        result?.code === 'window-untrusted'
      ) {
        if (result.code === 'selection-invalidated') {
          captureController.closeExportConfirm();
          void captureController.pollOnce();
        }
        captureController.setExportFeedback({ kind: result.code });
        return;
      }
      captureController.setExportFeedback({ kind: 'failed', message: result?.error });
    } catch (error) {
      captureController.setExportFeedback({
        kind: 'failed',
        message: error instanceof Error ? error.message : text('exportWriteFailed'),
      });
    } finally {
      captureController.setExporting(false);
    }
  };

  const exportLog = async () => {
    setBusy(true);
    try {
      const result = await logger('export-log', { ...(level ? { level } : {}), ...(module ? { module } : {}) });
      if (!result.cancelled) setMessage(text('logExported'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : text('exportUnavailable'));
    } finally {
      setBusy(false);
    }
  };

  const clearHistory = async () => {
    setBusy(true);
    try {
      const result = await logger('clear');
      if (!result.cancelled) {
        setMessage(text('cleared', { count: result.deleted }));
        await load();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : text('clearUnavailable'));
    } finally {
      setBusy(false);
    }
  };

  const eventTitle = (row: LogEvent) => {
    if (row.code === 'model.request.finished' && row.details?.operation === 'turn-ready') {
      return text('turnReadyTitle');
    }
    const label = Object.hasOwn(diagnosticEvents, row.code) ? diagnosticEvents[row.code] : undefined;
    return label ? text(label) : row.code;
  };
  const timelineIndicator = (row: LogEvent) => {
    const match = resolveTimelineCaptureMatch(row, captureState.summary);
    if (match.kind === 'turn-ready') {
      return { label: text('turnReadyTitle'), variant: 'secondary' as const };
    }
    if (match.kind === 'evicted') {
      return { label: text('timelineBodyEvicted'), variant: 'warning' as const };
    }
    if (match.kind !== 'matched') return null;

    const summaries = summarizeTimelineBadgeKeys(match.attempts);
    if (summaries.length === 1 && match.evicted.length === 0) {
      const meta = timelineOutcomeMeta(summaries[0].outcome);
      return { label: text(meta.key), variant: meta.variant };
    }
    const entries = [
      ...summaries.map((item) => ({
        attempt: item.attempt,
        label: text(timelineOutcomeMeta(item.outcome).key),
        outcome: item.outcome as CaptureAttemptOutcome | 'evicted',
      })),
      ...match.evicted.map((item) => ({
        attempt: item.attempt,
        label: text('timelineBodyEvicted'),
        outcome: 'evicted' as const,
      })),
    ].sort((a, b) => a.attempt - b.attempt);

    const variant = entries.some((entry) => entry.outcome === 'capture-failed')
      ? ('destructive' as const)
      : entries.some(
            (entry) => entry.outcome === 'partial' || entry.outcome === 'unavailable' || entry.outcome === 'evicted',
          )
        ? ('warning' as const)
        : entries.some((entry) => entry.outcome === 'in-progress')
          ? ('default' as const)
          : entries.every((entry) => entry.outcome === 'available')
            ? ('success' as const)
            : ('secondary' as const);

    return {
      label: entries.map((entry) => `#${entry.attempt} ${entry.label}`).join(' / '),
      variant,
    };
  };
  const switchLevel = async () => {
    setBusy(true);
    try {
      await logger('settings', { level: health.debugUntil ? 'info' : 'debug' });
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : text('settingsUnavailable'));
    } finally {
      setBusy(false);
    }
  };

  const selectedAttempt = captureState.selection.result?.attempt;
  const isConfirmPreviewValid =
    !!captureState.selection.selected?.entryId &&
    exportSummary.items.some((item) => item.entryId === captureState.selection.selected?.entryId);
  const detailSelection = captureState.detailSelection;
  const detailAttempt = detailSelection.result?.attempt;
  const selectedOutcome = latestItem ? outcomeBadge(describeAttemptOutcome(latestItem)) : null;

  return (
    <section
      className="page platform-enter mx-auto grid min-w-0 max-w-[1180px] grid-cols-1 gap-panel pb-8"
      id="page-diagnostics"
    >
      <PageToolbar className="justify-start text-caption text-muted-foreground">
        <span className={'size-2 rounded-full ' + (health.writeFailures ? 'bg-warning' : 'bg-success')} />
        <span>{text('timeline')}</span>
        <span className="mr-auto">
          {events.length} / {text('eventCount', { count: events.length })}
        </span>
        <Button size="sm" onClick={() => void exportLog()} disabled={busy}>
          <Download />
          {text('exportLog')}
        </Button>
      </PageToolbar>
      {message && <Notice>{message}</Notice>}
      <div className="platform-surface min-w-0 rounded-panel border border-border bg-card">
        <div className="grid gap-control border-b border-border p-inset">
          <div className="flex flex-wrap items-center justify-between gap-control">
            <h3 className="font-semibold">{text('timeline')}</h3>
            <div className="flex flex-wrap gap-tight">
              <Button size="sm" variant="ghost" onClick={() => void load()} disabled={busy}>
                <RefreshCw />
                {text('refresh')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void switchLevel()} disabled={busy}>
                {health.debugUntil ? text('endDebug') : text('startDebug')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void clearHistory()} disabled={busy}>
                {text('clearHistory')}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-start gap-field rounded-control bg-muted p-field">
            <div className="grid min-w-0 flex-1 basis-64 gap-tight text-caption text-muted-foreground">
              <div className="flex flex-wrap items-center gap-tight">
                <Badge variant={captureActive ? 'success' : 'secondary'} className="tabular-nums">
                  {captureActive
                    ? text('captureStatusActive', { remaining: formatRemaining(captureUntil, nowMs) })
                    : text('captureInactive')}
                </Badge>
                {captureActive && captureStatus && (
                  <span className="font-medium text-foreground tabular-nums">
                    {text('captureCount', { count: captureStatus.count, capacity: captureStatus.capacity })}
                  </span>
                )}
                {captureActive && captureStatus && captureStatus.inProgressCount > 0 && (
                  <Badge variant="default" className="tabular-nums">
                    {text('captureInProgressCount', { count: captureStatus.inProgressCount })}
                  </Badge>
                )}
              </div>
              {captureActive && latestItem && selectedOutcome && (
                <p className="min-w-0 break-all text-foreground">
                  {text('captureLatestPrefix')}
                  {new Date(latestItem.startedAt).toLocaleTimeString(i18n.language, { hour12: false })}
                  {' / '}
                  {latestItem.characterId || latestItem.operation || latestItem.routeCategory}
                  {' / '}
                  {text(selectedOutcome.key)}
                </p>
              )}
              {captureActive && !latestItem && <p className="text-foreground">{text('captureEmptyHint')}</p>}
              <p>{text('capturePrivacy')}</p>
              <p>{text('captureIndependence')}</p>
              {(captureState.summary.stale || captureState.summary.error) && (
                <div
                  className="flex flex-wrap items-center gap-tight rounded-control border border-warning/30 bg-warning-soft px-control py-tight text-warning"
                  role="status"
                >
                  <span className="min-w-0 flex-1">{text('captureStale')}</span>
                  <Button size="sm" variant="outline" onClick={() => void captureController.pollOnce()}>
                    {text('captureRetry')}
                  </Button>
                </div>
              )}
              {captureState.summary.toggleError && <Notice tone="error">{text('captureToggleFailed')}</Notice>}
            </div>
            <div className="flex flex-wrap items-center gap-tight">
              <Button size="sm" variant="outline" onClick={() => setCaptureDialogOpen(true)}>
                {text('viewCapturedRequests')}
              </Button>
              <Button
                size="sm"
                variant={captureActive ? 'secondary' : 'outline'}
                disabled={captureState.summary.toggling}
                onClick={() => void captureController.toggleCapture()}
              >
                {text(captureActive ? 'captureStop' : 'captureStart')}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap gap-control">
            <SearchInput
              wrapperClassName="min-w-[220px] flex-1"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={text('searchPlaceholder')}
              aria-label={text('searchPlaceholder')}
            />
            <NativeSelect
              aria-label={text('severity')}
              value={level}
              onChange={(event) => setLevel(event.target.value)}
            >
              <option value="">{text('allLevels')}</option>
              {['trace', 'debug', 'info', 'warn', 'error', 'fatal'].map((value) => (
                <option key={value} value={value}>
                  {value.toUpperCase()}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label={text('module')}
              value={module}
              onChange={(event) => setModule(event.target.value)}
            >
              <option value="">{text('allModules')}</option>
              {['app', 'runtime', 'chat', 'model', 'sync', 'storage', 'package', 'instance', 'renderer', 'plugin'].map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </NativeSelect>
          </div>
        </div>
        {visible.length ? (
          <div className="max-h-[65vh] overflow-auto p-inset font-mono text-caption leading-relaxed select-text">
            {visible.map((row) => {
              const indicator = timelineIndicator(row);
              return (
                <button
                  key={row.eventId}
                  type="button"
                  onClick={() => setDetail(row)}
                  className={
                    'block w-full whitespace-pre-wrap break-all rounded-control text-left select-text hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ' +
                    (row.level === 'error' || row.level === 'fatal'
                      ? 'text-destructive'
                      : row.level === 'warn'
                        ? 'text-warning'
                        : '')
                  }
                >
                  {formatLine(row, i18n.language)}
                  {indicator && (
                    <>
                      {' '}
                      <Badge variant={indicator.variant} className="align-middle font-sans">
                        {indicator.label}
                      </Badge>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        ) : busy ? (
          <PageSkeleton layout="logs" label={text('loading')} />
        ) : (
          <EmptyState className="border-0 text-body">{text('empty')}</EmptyState>
        )}
      </div>

      <Dialog
        open={captureDialogOpen && !exportState.confirmOpen}
        onOpenChange={(open) => {
          if (!open && !exportState.exporting) {
            captureController.closeExportConfirm();
            setCaptureDialogOpen(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{text('capturedRequestsTitle')}</DialogTitle>
            <DialogDescription>{text('capturedRequestsDesc')}</DialogDescription>
          </DialogHeader>
          <div className="grid min-w-0 gap-field">
            {(captureState.summary.stale || captureState.summary.error) && (
              <div
                className="flex flex-wrap items-center gap-tight rounded-control border border-warning/30 bg-warning-soft px-control py-tight text-caption text-warning"
                role="status"
              >
                <span className="min-w-0 flex-1">{text('captureStale')}</span>
                <Button size="sm" variant="outline" onClick={() => void captureController.pollOnce()}>
                  {text('captureRetry')}
                </Button>
              </div>
            )}
            {exportSummary.invalidEntryIds.length > 0 && (
              <Notice tone="warning" className="flex flex-wrap items-center justify-between gap-tight">
                <span>{text('exportSelectionInvalidated')}</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exportState.exporting}
                  onClick={() => captureController.clearExportSelection()}
                >
                  {text('exportClearSelection')}
                </Button>
              </Notice>
            )}
            {exportFeedbackNotice && <Notice tone={exportFeedbackNotice.tone}>{exportFeedbackNotice.text}</Notice>}
            {captureActive && captureGroups.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-tight rounded-control bg-muted px-field py-tight">
                <span className="text-caption text-muted-foreground tabular-nums">
                  {hasSelectedExportEntries
                    ? text('exportSelectedCount', { count: Object.keys(exportState.selected).length })
                    : text('exportModelBodies')}
                </span>
                <div className="flex flex-wrap items-center gap-tight">
                  {hasSelectedExportEntries && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={exportState.exporting}
                      onClick={() => captureController.clearExportSelection()}
                    >
                      {text('exportClearSelection')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    disabled={!exportValidation.valid || exportState.exporting}
                    onClick={() => captureController.openExportConfirm()}
                  >
                    <Download />
                    {text('exportModelBodies')}
                  </Button>
                </div>
              </div>
            )}
            {!captureActive ? (
              <EmptyState className="text-body">{text('capturedInactiveEmpty')}</EmptyState>
            ) : !captureGroups.length ? (
              <EmptyState className="text-body">{text('captureEmptyHint')}</EmptyState>
            ) : (
              <div className="grid min-w-0 gap-panel md:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
                <div className="grid max-h-[55vh] min-w-0 content-start gap-control overflow-auto pr-1">
                  {captureGroups.map((group) => (
                    <section
                      key={group.requestId}
                      className="grid min-w-0 gap-tight rounded-control border border-border p-tight"
                    >
                      <div className="min-w-0 text-caption font-medium text-muted-foreground break-all">
                        {group.characterId || group.operation || group.requestId}
                        {(group.characterId || group.operation) && (
                          <span className="ml-1 font-mono text-muted-foreground/80">/ {group.requestId}</span>
                        )}
                      </div>
                      <div className="grid min-w-0 gap-tight">
                        {group.items.map((item) => {
                          const isSelected = captureState.selection.selected?.entryId === item.id;
                          const outcome = outcomeBadge(describeAttemptOutcome(item));
                          const exportable = isExportableAttempt(item);
                          const selectedExport = exportState.selected[item.id];
                          const isExportChecked = Object.hasOwn(exportState.selected, item.id);
                          return (
                            <div
                              key={item.id}
                              className={
                                'grid min-w-0 gap-1 rounded-control border p-tight text-caption ' +
                                (isSelected
                                  ? 'border-primary bg-selection text-foreground'
                                  : 'border-border bg-card')
                              }
                            >
                              <div className="flex min-w-0 items-start gap-tight">
                                <Input
                                  type="checkbox"
                                  className="mt-0.5"
                                  checked={isExportChecked}
                                  disabled={!exportable || exportState.exporting}
                                  aria-label={text('exportSelectAttemptLabel', { attempt: item.attempt })}
                                  onChange={() => captureController.toggleExportAttempt(item)}
                                />
                                <button
                                  type="button"
                                  aria-pressed={isSelected}
                                  onClick={() =>
                                    void captureController.selectAttempt({
                                      batchId: item.batchId,
                                      requestId: item.requestId,
                                      entryId: item.id,
                                    })
                                  }
                                  className="grid min-w-0 flex-1 gap-1 rounded-control text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-tight">
                                    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono font-medium">
                                      <span className="whitespace-nowrap">
                                        {text('captureAttemptLabel', { attempt: item.attempt })}
                                      </span>
                                      {' '}
                                      <span className="whitespace-nowrap">{item.method}</span>
                                      {' '}
                                      <span className="break-words">{item.routeCategory}</span>
                                      {typeof item.status === 'number' && (
                                        <>
                                          {' '}
                                          <span className="whitespace-nowrap tabular-nums">{item.status}</span>
                                        </>
                                      )}
                                    </span>
                                    {' '}
                                    <Badge variant={outcome.variant}>{text(outcome.key)}</Badge>
                                  </div>
                                  <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground">
                                    <span className="whitespace-nowrap tabular-nums">
                                      {new Date(item.startedAt).toLocaleTimeString(i18n.language, { hour12: false })}
                                    </span>
                                    {(item.characterId || item.operation) && (
                                      <>
                                        {' '}
                                        <span className="min-w-0 break-all">
                                          {[item.characterId, item.operation].filter(Boolean).join(' / ')}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </button>
                              </div>
                              {isExportChecked && selectedExport && (
                                <div className="flex flex-wrap items-center gap-control pl-6">
                                  {(['request', 'response'] as const).map((side) => {
                                    const available = side === 'request' ? item.requestAvailable : item.responseAvailable;
                                    const unsafe = side === 'request' ? item.requestUnsafe : item.responseUnsafe;
                                    const sideChecked = available && selectedExport.sides.includes(side);
                                    return (
                                      <label
                                        key={side}
                                        className={
                                          'inline-flex items-center gap-1.5 ' +
                                          (available
                                            ? 'cursor-pointer text-foreground'
                                            : 'cursor-not-allowed text-muted-foreground')
                                        }
                                      >
                                        <Input
                                          type="checkbox"
                                          checked={sideChecked}
                                          disabled={!available || exportState.exporting}
                                          onChange={() => captureController.toggleExportSide(item, side)}
                                        />
                                        <span>{text(side === 'request' ? 'exportSideRequest' : 'exportSideResponse')}</span>
                                        {!available && (
                                          <span className="text-muted-foreground">
                                            ({text(unsafe ? 'exportSideUnsafe' : 'exportSideEmpty')})
                                          </span>
                                        )}
                                      </label>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
                <CaptureSelectionPreview
                  selection={captureState.selection}
                  selectedAttempt={selectedAttempt}
                  onRetry={() => void captureController.retrySelected()}
                  onCopyStatus={(next) => captureController.setCopyStatus(next)}
                  text={text}
                  maxHeightClass="max-h-[55vh]"
                />
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={captureDialogOpen && exportState.confirmOpen}
        onOpenChange={(open) => {
          if (!open && !exportState.exporting) {
            captureController.closeExportConfirm();
          }
        }}
      >
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{text('exportModelBodiesConfirmTitle')}</DialogTitle>
            <DialogDescription>{text('exportModelBodiesConfirmDesc')}</DialogDescription>
          </DialogHeader>
          <div className="grid min-w-0 gap-field">
            <Notice tone="warning">{text('exportModelBodiesPrivacyWarning')}</Notice>
            {exportSummary.invalidEntryIds.length > 0 && (
              <Notice tone="error">{text('exportSelectionInvalidated')}</Notice>
            )}
            {exportFeedbackNotice && <Notice tone={exportFeedbackNotice.tone}>{exportFeedbackNotice.text}</Notice>}
            <p className="text-body font-medium tabular-nums">
              {text('exportSelectedCount', { count: exportSummary.totalCount })}
            </p>
            <div className="grid min-w-0 gap-panel md:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
              <div className="grid max-h-[45vh] min-w-0 content-start gap-tight overflow-auto pr-1">
                {exportSummary.items.map((item) => {
                  const isPreviewSelected = captureState.selection.selected?.entryId === item.entryId;
                  return (
                    <button
                      key={item.entryId}
                      type="button"
                      aria-pressed={isPreviewSelected}
                      onClick={() =>
                        void captureController.selectAttempt({
                          batchId: item.batchId,
                          requestId: item.requestId,
                          entryId: item.entryId,
                        })
                      }
                      className={
                        'grid min-w-0 gap-1 rounded-control border p-tight text-left text-caption focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ' +
                        (isPreviewSelected
                          ? 'border-primary bg-selection text-foreground'
                          : 'border-border bg-card hover:bg-accent')
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-tight">
                        <span className="font-medium break-all">
                          {item.characterId || item.operation || item.routeCategory}
                        </span>
                        <span className="font-mono whitespace-nowrap">
                          {text('captureAttemptLabel', { attempt: item.attempt })}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground">
                        <span className="whitespace-nowrap tabular-nums">
                          {new Date(item.startedAt).toLocaleString(i18n.language, { hour12: false })}
                        </span>
                        <span className="font-mono">{item.method} {item.routeCategory}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-tight">
                        {item.sides.map((side) => (
                          <Badge key={side} variant="secondary">
                            {text(side === 'request' ? 'exportSideRequest' : 'exportSideResponse')}
                          </Badge>
                        ))}
                        {item.hasPartial && <Badge variant="warning">{text('partialBody')}</Badge>}
                      </div>
                    </button>
                  );
                })}
              </div>
              <CaptureSelectionPreview
                selection={
                  isConfirmPreviewValid
                    ? captureState.selection
                    : { selected: null, loading: false, readSeq: 0, result: null, error: false }
                }
                selectedAttempt={isConfirmPreviewValid ? selectedAttempt : undefined}
                onRetry={() => void captureController.retrySelected()}
                onCopyStatus={(next) => captureController.setCopyStatus(next)}
                text={text}
                maxHeightClass="max-h-[45vh]"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={exportState.exporting}
              onClick={() => captureController.closeExportConfirm()}
            >
              {text('back')}
            </Button>
            <Button
              type="button"
              disabled={!exportSummary.valid || exportState.exporting}
              onClick={() => void exportModelBodies()}
            >
              <Download />
              {text('exportChooseSaveLocation')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detail && eventTitle(detail)}</DialogTitle>
            <DialogDescription>
              {detail?.module} / {detail && new Date(detail.utcTime).toLocaleString(i18n.language)}
            </DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[60vh] min-w-0 gap-field overflow-auto">
            {detailMatch?.kind === 'turn-ready' && <Notice>{text('turnReadyDetailHint')}</Notice>}
            {detailMatch?.kind === 'summary-unknown' && (
              <Notice tone="warning" className="flex flex-wrap items-center justify-between gap-tight">
                <span>{text('captureSummaryUnknownNotice')}</span>
                <Button size="sm" variant="outline" onClick={() => void captureController.pollOnce()}>
                  {text('captureRetry')}
                </Button>
              </Notice>
            )}
            {detailMatch?.kind === 'inactive' && (
              <Notice>
                {text(
                  detailMatch.stopReason === 'stopped'
                    ? 'captureStoppedNotice'
                    : detailMatch.stopReason === 'expired'
                      ? 'captureExpiredNotice'
                      : 'captureGenericUnavailableNotice',
                )}
              </Notice>
            )}
            {detailMatch?.kind === 'pre-capture' && <Notice>{text('capturePreCaptureNotice')}</Notice>}
            {detailMatch?.kind === 'not-captured' && <Notice>{text('captureNotCapturedNotice')}</Notice>}
            {detailMatch?.kind === 'evicted' && <Notice tone="warning">{text('captureEvictedNotice')}</Notice>}
            {detailMatch?.kind === 'matched' && (
              <div className="grid min-w-0 gap-field">
                {detailSlots.length > 1 && (
                  <div className="flex flex-wrap gap-tight" role="group" aria-label={text('capturedRequestsTitle')}>
                    {detailSlots.map((slot) => {
                      const isSelected =
                        slot.kind === 'retained'
                          ? detailSelection.selected?.entryId === slot.item.id
                          : detailEvictedAttempt === slot.attempt && detailSelection.unavailableReason === 'evicted';
                      const badge =
                        slot.kind === 'retained'
                          ? timelineOutcomeMeta(describeAttemptOutcome(slot.item))
                          : { key: 'timelineBodyEvicted' as const, variant: 'warning' as const };
                      return (
                        <Button
                          key={slot.kind === 'retained' ? slot.item.id : `evicted-${slot.evicted.id}`}
                          type="button"
                          size="sm"
                          variant={isSelected ? 'secondary' : 'outline'}
                          aria-pressed={isSelected}
                          onClick={() => {
                            if (slot.kind === 'evicted') {
                              setDetailEvictedAttempt(slot.attempt);
                              captureController.markDetailEvicted();
                            } else {
                              setDetailEvictedAttempt(null);
                              void captureController.selectDetailAttempt({
                                batchId: slot.item.batchId,
                                requestId: slot.item.requestId,
                                entryId: slot.item.id,
                              });
                            }
                          }}
                        >
                          <span>#{slot.attempt}</span>
                          {' '}
                          <Badge variant={badge.variant}>{text(badge.key)}</Badge>
                        </Button>
                      );
                    })}
                  </div>
                )}
                {detailSelection.unavailableReason === 'evicted' ? (
                  <Notice tone="warning">{text('captureEvictedNotice')}</Notice>
                ) : detailSelection.unavailableReason === 'not-found' ? (
                  <Notice tone="warning">{text('captureNotFoundNotice')}</Notice>
                ) : detailSelection.loading ? (
                  <p className="text-body text-muted-foreground">{text('captureLoadingBody')}</p>
                ) : detailSelection.error ? (
                  <Notice tone="error" className="flex flex-wrap items-center justify-between gap-tight">
                    <span>{text('captureReadError')}</span>
                    <Button size="sm" variant="outline" onClick={() => void captureController.retryDetailSelected()}>
                      {text('captureRetry')}
                    </Button>
                  </Notice>
                ) : detailSelection.result?.found && !detailSelection.result.attempt ? (
                  <Notice className="flex flex-wrap items-center justify-between gap-tight">
                    <span>{text('captureInProgressNotice')}</span>
                    <Button size="sm" variant="outline" onClick={() => void captureController.retryDetailSelected()}>
                      {text('refresh')}
                    </Button>
                  </Notice>
                ) : detailAttempt ? (
                  <>
                    {describeAttemptOutcome(detailAttempt) === 'no-body' && (
                      <Notice>{text('captureNoBodyNotice')}</Notice>
                    )}
                    <CapturedAttemptViewer
                      item={detailAttempt}
                      copyStatus={detailSelection.copyStatus as DiagnosticsKey | undefined}
                      onCopyStatus={(next) => captureController.setDetailCopyStatus(next)}
                      text={text}
                    />
                  </>
                ) : null}
              </div>
            )}
            <pre className="whitespace-pre-wrap break-all rounded-control bg-muted p-field text-caption select-text">
              {JSON.stringify(detail, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
