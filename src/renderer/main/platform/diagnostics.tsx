import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, Download, FileSearch, RefreshCw } from 'lucide-react';
import { Badge } from '../../shared/ui/badge';
import { Action, Button } from '../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/dialog';
import { EmptyState, Notice, PageToolbar } from '../../shared/ui/page-layout';
import { Input, SearchInput } from '../../shared/ui/input';
import { NativeSelect } from '../../shared/ui/native-select';
import { registerNamespacedResources } from '../../shared/i18n';
import { diagnosticEvents, diagnosticsCatalogs, type DiagnosticsKey } from './diagnostics-text';

registerNamespacedResources('diagnostics', diagnosticsCatalogs);

type LogEvent = {
  eventId: string;
  utcTime: string;
  code: string;
  module: string;
  level: string;
  status: string;
  process?: string;
  buildId?: string;
  traceId?: string;
  incidentId?: string;
  instanceId?: string;
  characterId?: string;
  packageId?: string;
  packageVersion?: string;
  details?: Record<string, unknown>;
  error?: { code?: string; type?: string; stack?: string[]; fileHash?: string; reference?: string };
};
type CapturedAttempt = {
  attempt: number; method: string; route: string; status?: number;
  request: string; response: string; requestTruncated: boolean; responseTruncated: boolean;
};
type LogResult = { events: LogEvent[]; next?: string | null; gaps?: string[]; health?: Record<string, any> };
type Run = { runId: string; startedAt: string; lastAt: string; errors: number; stopped: boolean; outcome: string };
type Overview = { runId: string; runs: Run[]; incidents: LogEvent[]; health: Record<string, any>; gaps: string[] };
type Selection = {
  runId?: string;
  level?: string;
  module?: string;
  code?: string;
  characterId?: string;
  packageId?: string;
  instanceId?: string;
  from?: string;
  to?: string;
  traceId?: string;
  incidentId?: string;
};
type ExportReport = {
  token: string;
  createdAt: string;
  events: LogEvent[];
  gaps: string[];
  incidentId?: string;
  traceId?: string;
};

async function diagnostics(command: string, input: unknown = {}) {
  const result = await window.platform.diagnostics(command, input);
  if (result?.error) throw Error(result.error);
  return result;
}

function EventList({ events, children }: { events: LogEvent[]; children: (event: LogEvent) => ReactNode }) {
  const rowHeight = 48;
  const viewport = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(480);
  const [first, setFirst] = useState(0);
  useLayoutEffect(() => {
    viewport.current!.scrollTop = 0;
    setFirst(0);
  }, [events[0]?.eventId]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);
  const start = Math.max(0, first - 6);
  const end = Math.min(events.length, first + Math.ceil(height / rowHeight) + 6);
  return (
    <div ref={viewport} className="max-h-[55vh] overflow-auto" onScroll={(event) => setFirst(Math.floor(event.currentTarget.scrollTop / rowHeight))}>
      <ol style={{ paddingTop: start * rowHeight, paddingBottom: (events.length - end) * rowHeight }}>
        {events.slice(start, end).map((row, index) => (
          <li key={row.eventId} aria-posinset={start + index + 1} aria-setsize={events.length}
            style={{ height: rowHeight }} className="border-b border-border last:border-b-0">
            {children(row)}
          </li>
        ))}
      </ol>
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
    (key: DiagnosticsKey, options?: { count: number }) => t(($) => $[key], options),
    [t],
  );
  const [overview, setOverview] = useState<Overview>();
  const [result, setResult] = useState<LogResult>({ events: [] });
  const [selection, setSelection] = useState<Selection>(
    initialIncident ? { incidentId: initialIncident } : initialTrace ? { traceId: initialTrace } : {},
  );
  const [search, setSearch] = useState('');
  const [identityType, setIdentityType] = useState<'characterId' | 'packageId' | 'instanceId'>('characterId');
  const [identity, setIdentity] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<ExportReport | null>(null);
  const [detail, setDetail] = useState<LogEvent | null>(null);
  const request = useRef(0);
  const [bodies, setBodies] = useState<CapturedAttempt[] | null>(null);
  const [copyStatus, setCopyStatus] = useState<DiagnosticsKey>();
  const captureUntil = overview?.health.captureUntil || 0;
  useEffect(() => {
    if (!captureUntil) return;
    const timer = window.setTimeout(() => {
      setBodies(null);
      setOverview(current => current && { ...current, health: { ...current.health, captureUntil: 0 } });
    }, Math.max(0, captureUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [captureUntil]);
  useEffect(() => {
    setBodies(null);
    setCopyStatus(undefined);
    const requestId = detail?.details?.requestId;
    if (detail?.code !== 'model.request.finished' || typeof requestId !== 'string' || !captureUntil) return;
    let current = true;
    void diagnostics('model-bodies', { requestId }).then(result => {
      if (current && result.until > Date.now()) setBodies(result.attempts);
    }).catch(() => { if (current) setBodies([]); });
    return () => { current = false; };
  }, [detail, captureUntil]);

  const load = useCallback(async () => {
    const generation = ++request.current;
    setBusy(true);
    try {
      let summary: Overview, rows: LogResult;
      if (selection.incidentId || selection.traceId) {
        [summary, rows] = await Promise.all([
          diagnostics('overview'),
          selection.incidentId
            ? diagnostics('incident', { incidentId: selection.incidentId })
            : diagnostics('trace', { traceId: selection.traceId }),
        ]);
      } else {
        const snapshot = await diagnostics('snapshot', { ...selection, limit: 200 });
        summary = snapshot.overview;
        rows = snapshot;
      }
      if (generation === request.current) {
        setOverview(summary);
        setResult(rows);
        setMessage('');
      }
    } catch (error) {
      if (generation === request.current)
        setMessage(
          error instanceof Error ? error.message : text('unavailable'),
        );
    } finally {
      if (generation === request.current) setBusy(false);
    }
  }, [selection, text]);
  useEffect(() => {
    void load();
    if (selection.incidentId || selection.traceId) return () => { request.current++; };
    const timer = window.setInterval(() => void load(), 2000);
    return () => { request.current++; window.clearInterval(timer); };
  }, [load, selection.incidentId, selection.traceId]);

  const exportFilter = useMemo(() => {
    if (selection.incidentId) return { incidentId: selection.incidentId };
    if (selection.traceId) return { traceId: selection.traceId };
    const { runId, level, module, from, to, code, characterId, packageId, instanceId } = selection;
    return {
      ...(runId ? { runId } : {}),
      ...(level ? { level } : {}),
      ...(module ? { module } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(code ? { code } : {}),
      ...(characterId ? { characterId } : {}),
      ...(packageId ? { packageId } : {}),
      ...(instanceId ? { instanceId } : {}),
    };
  }, [selection]);
  const date = useCallback(
    (value: string) => {
      const parsed = new Date(value);
      return Number.isNaN(parsed.valueOf()) ? value : parsed.toLocaleString(i18n.language, { hour12: false });
    },
    [i18n.language],
  );
  const openSearch = (event: FormEvent) => {
    event.preventDefault();
    const value = search.trim();
    if (/^DSK-[A-Z0-9]{8}$/i.test(value)) setSelection({ incidentId: value.toUpperCase() });
    else if (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
      setSelection({ traceId: value.toLowerCase() });
    else if (/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(value)) setSelection({ code: value });
    else
      setMessage(
        text('searchHelp'),
      );
  };
  const filterIdentity = (event: FormEvent) => {
    event.preventDefault();
    const raw = identity.trim(),
      value = identityType === 'instanceId' ? raw.toLowerCase() : raw;
    if (
      value &&
      !(
        identityType === 'instanceId'
          ? /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
          : /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/
      ).test(value)
    ) {
      setMessage(text('invalidId'));
      return;
    }
    setSelection({
      ...selection,
      incidentId: undefined,
      traceId: undefined,
      characterId: undefined,
      packageId: undefined,
      instanceId: undefined,
      [identityType]: value || undefined,
    });
  };
  const createPreview = async () => {
    setBusy(true);
    try {
      setPreview(await diagnostics('export-preview', exportFilter));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : text('exportUnavailable'));
    } finally {
      setBusy(false);
    }
  };
  const exportReport = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const saved = await diagnostics('export', { token: preview.token });
      if (!saved.cancelled) {
        setPreview(null);
        setMessage(text('exported'));
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : text('exportUnavailable'));
    } finally {
      setBusy(false);
    }
  };
  const loadMore = async () => {
    if (!result.next || selection.incidentId || selection.traceId) return;
    const generation = ++request.current;
    setBusy(true);
    try {
      const next: LogResult = await diagnostics('query', { ...selection, before: result.next, limit: 200 });
      if (generation !== request.current) return;
      setResult((previous) => ({ ...next, events: [...previous.events, ...next.events] }));
    } catch (error) {
      if (generation === request.current) setMessage(error instanceof Error ? error.message : text('unavailable'));
    } finally {
      if (generation === request.current) setBusy(false);
    }
  };
  const clearHistory = async () => {
    setBusy(true);
    try {
      const cleared = await diagnostics('clear', selection.runId ? { runId: selection.runId } : {});
      if (!cleared.cancelled) {
        setSelection({});
        setMessage(
          text('cleared', { count: cleared.deleted }),
        );
        await load();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : text('clearUnavailable'));
    } finally {
      setBusy(false);
    }
  };
  const switchCapture = async () => {
    setBusy(true);
    try {
      const { until } = await diagnostics('model-capture', { enabled: !captureUntil });
      setBodies(null);
      setOverview(current => current && { ...current, health: { ...current.health, captureUntil: until } });
      await load();
    } catch {
      setMessage(text('settingsUnavailable'));
    } finally {
      setBusy(false);
    }
  };
  const switchLevel = async () => {
    setBusy(true);
    try {
      await diagnostics('settings', { level: overview?.health.debugUntil ? 'info' : 'debug' });
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : text('settingsUnavailable'));
    } finally {
      setBusy(false);
    }
  };
  const copyIncident = async () => {
    if (!selection.incidentId) return;
    try {
      await diagnostics('copy-incident', { incidentId: selection.incidentId });
      setMessage(text('copied'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : text('copyUnavailable'));
    }
  };
  const eventTitle = (row: LogEvent) => {
    const label = Object.hasOwn(diagnosticEvents, row.code) ? diagnosticEvents[row.code] : undefined;
    return label ? text(label) : row.code;
  };
  const gaps = [...new Set([...(overview?.gaps || []), ...(result.gaps || [])])];
  const previousRun = overview?.runs.find((run) => run.runId !== overview.runId);

  return (
    <section className="page platform-enter mx-auto grid min-w-0 max-w-[1180px] grid-cols-1 gap-panel pb-8" id="page-diagnostics">
      <PageToolbar className="justify-start text-caption text-muted-foreground">
        <span className={`size-2 rounded-full ${gaps.length ? 'bg-warning' : 'bg-success'}`} />
        <span>{text('sessions')} / {overview?.runs.length ?? '–'}</span>
        <span className="mr-auto">{text('recentIssues')} / {overview?.incidents.length ?? '–'}</span>
        <Button size="sm" onClick={() => void createPreview()} disabled={busy}>
          <Download />
          {text('export')}
        </Button>
      </PageToolbar>

      {!!overview?.incidents.length && !selection.incidentId && !selection.traceId && (
        <div className="rounded-panel border border-border bg-card p-panel">
          <h3 className="mb-field text-body font-semibold">{text('recentHeading')}</h3>
          <div className="flex flex-wrap gap-control">
            {overview.incidents.slice(0, 6).map((row) => (
              <Button
                key={row.eventId}
                size="sm"
                variant="outline"
                onClick={() => setSelection({ incidentId: row.incidentId })}
              >
                <AlertTriangle className="size-3.5" />
                {row.incidentId}
              </Button>
            ))}
          </div>
        </div>
      )}
      {previousRun && ['failed', 'interrupted'].includes(previousRun.outcome) && (
        <Notice tone="warning" className="flex flex-wrap items-center justify-between gap-field">
          <span className="flex items-center gap-control">
            <AlertTriangle className="size-4" />
            {previousRun.outcome === 'failed'
              ? text('previousFailure')
              : text('previousInterrupted')}
          </span>
          <Button size="sm" variant="outline" onClick={() => setSelection({ runId: previousRun.runId })}>
            {text('viewSession')}
          </Button>
        </Notice>
      )}
      {!!gaps.length && (
        <Notice tone="warning">
          {text('missingEvidence')}
          {gaps.join(', ')}
        </Notice>
      )}
      {message && (
        <Notice>
          {message}
        </Notice>
      )}

      <div className="platform-surface min-w-0 rounded-panel border border-border bg-card">
        <div className="grid gap-control border-b border-border p-inset">
          <div className="flex flex-wrap items-center justify-between gap-control">
            <div>
              <h3 className="font-semibold">{text('timeline')}</h3>
            </div>
            <div className="flex flex-wrap gap-tight">
              <Button size="sm" variant="ghost" onClick={() => void load()} disabled={busy}>
                <RefreshCw />
                {text('refresh')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void switchLevel()} disabled={busy}>
                {overview?.health.debugUntil
                  ? text('endDebug')
                  : text('startDebug')}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-field rounded-control bg-muted p-field">
            <div className="min-w-0 flex-1 basis-64 text-caption text-muted-foreground">
              {!!captureUntil && <p className="font-medium text-foreground" role="status">{text('captureHelp')}</p>}
              <p>{text('capturePrivacy')}</p>
            </div>
            <Button size="sm" variant={captureUntil ? 'secondary' : 'outline'} disabled={busy || !overview} onClick={() => void switchCapture()}>
              {text(captureUntil ? 'captureStop' : 'captureStart')}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-tight" role="group" aria-label={text('issue')}>
            {([['chat','noReply'],['model','wrongModel'],['render','noPicture'],['package','cannotInstall'],['bot','noBot']] as const).map(([module,label]) => (
              <Button key={module} size="sm" variant={selection.module===module?'secondary':'outline'} disabled={busy}
                aria-pressed={selection.module===module} onClick={() => {
                  setSearch(''); setIdentity(''); setSelection(selection.module===module ? {} : {module});
                }}>{text(label)}</Button>
            ))}
          </div>
          <form onSubmit={openSearch} className="flex flex-wrap gap-control">
            <SearchInput
              wrapperClassName="min-w-[180px] flex-1"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={text('searchPlaceholder')}
              aria-label={text('searchPlaceholder')}
            />
            <Button type="submit" variant="outline">
              {text('find')}
            </Button>
            <NativeSelect
              aria-label={text('session')}
              value={selection.runId || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  runId: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            >
              <option value="">{text('allSessions')}</option>
              {overview?.runs.map((run) => (
                <option key={run.runId} value={run.runId}>
                  {date(run.startedAt)}
                  {run.runId === overview.runId ? ` / ${text('current')}` : ''}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label={text('severity')}
              value={selection.level || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  level: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            >
              <option value="">{text('allLevels')}</option>
              <option value="error">ERROR</option>
              <option value="fatal">FATAL</option>
              <option value="warn">WARN</option>
              <option value="info">INFO</option>
              <option value="debug">DEBUG</option>
            </NativeSelect>
            <NativeSelect
              aria-label={text('module')}
              value={selection.module || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  module: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            >
              <option value="">{text('allModules')}</option>
              {[
                'host',
                'runtime',
                'platform',
                'package',
                'instance',
                'render',
                'interaction',
                'storage',
                'plugin',
                'settings',
                'chat',
                'model',
                'bot',
                'task',
                'rpc',
                'renderer',
              ].map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </NativeSelect>
            <Input
              className="w-auto"
              type="datetime-local"
              aria-label={text('from')}
              value={selection.from || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  from: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            />
            <Input
              className="w-auto"
              type="datetime-local"
              aria-label={text('to')}
              value={selection.to || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  to: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            />
          </form>
          <form onSubmit={filterIdentity} className="flex flex-wrap gap-control">
            <NativeSelect
              aria-label={text('identifierType')}
              value={identityType}
              onChange={(event) => setIdentityType(event.target.value as typeof identityType)}
            >
              <option value="characterId">{text('characterId')}</option>
              <option value="packageId">{text('packageId')}</option>
              <option value="instanceId">{text('instanceId')}</option>
            </NativeSelect>
            <Input
              className="min-w-[180px] flex-1"
              value={identity}
              onChange={(event) => setIdentity(event.target.value)}
              aria-label={text('identifier')}
              placeholder={text('filterPlaceholder')}
            />
            <Button type="submit" variant="outline">
              {text('filter')}
            </Button>
            {(selection.code || selection.characterId || selection.packageId || selection.instanceId) && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setSelection({});
                  setIdentity('');
                  setSearch('');
                }}
              >
                {text('clearFilters')}
              </Button>
            )}
          </form>
          {(selection.traceId || selection.incidentId) && (
            <div className="flex flex-wrap items-center gap-control">
              <Button size="sm" variant="outline" onClick={() => setSelection({})}>
                <ArrowLeft />
                {text('allEvents')}
              </Button>
              <span className="break-all font-mono text-caption text-muted-foreground">
                {selection.incidentId || selection.traceId}
              </span>
              {selection.incidentId && (
                <Button size="sm" variant="ghost" onClick={() => void copyIncident()}>
                  {text('copyIncident')}
                </Button>
              )}
            </div>
          )}
        </div>
        {result.events.length ? (
          <EventList events={result.events}>
            {(row) => (
                  <Action className="flex h-full w-full min-w-0 items-center gap-field px-inset text-left text-body hover:bg-accent" onClick={() => setDetail(row)}>
                    <span
                      className={`size-2 shrink-0 rounded-full ${row.level === 'error' || row.level === 'fatal' ? 'bg-destructive' : row.level === 'warn' ? 'bg-warning' : 'bg-success'}`}
                    />
                    <span className="truncate font-medium">{eventTitle(row)}</span>
                    <Badge variant="outline">{row.module}</Badge>
                    {typeof row.details?.operation === 'string' && (
                      <span className="truncate font-mono text-caption text-muted-foreground">{row.details.operation}</span>
                    )}
                    {row.code === 'model.request.finished' && (
                      <span className="truncate font-mono text-caption">
                        {[row.details?.protocol, row.details?.httpStatus, row.error?.code, String(row.details?.durationMs ?? 0) + 'ms'].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    {row.incidentId && <span className="truncate font-mono text-caption text-destructive">{row.incidentId}</span>}
                    <time className="ms-auto shrink-0 text-caption tabular-nums text-muted-foreground">{date(row.utcTime)}</time>
                  </Action>
            )}
          </EventList>
        ) : busy ? (
          <PageSkeleton layout="logs" label={text('loading')} />
        ) : (
          <EmptyState className="border-0 text-body">{text('empty')}</EmptyState>
        )}
        {result.next && !selection.incidentId && !selection.traceId && (
          <div className="border-t border-border p-field text-center">
            <Button variant="outline" size="sm" onClick={() => void loadMore()} disabled={busy}>
              {text('older')}
            </Button>
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={() => void clearHistory()} disabled={busy}>
          {text('clearHistory')}
        </Button>
      </div>

      <Dialog open={!!detail} onOpenChange={(open) => { if (!open) setDetail(null); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detail && eventTitle(detail)}</DialogTitle>
            <DialogDescription>{detail?.module} / {detail && date(detail.utcTime)}</DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[60vh] min-w-0 gap-field overflow-auto">
            {bodies?.length === 0 && <Notice>{text('captureMissing')}</Notice>}
            {bodies && copyStatus && <p role="status" className="text-caption">{text(copyStatus)}</p>}
            {bodies?.map(item => (
              <section key={item.attempt} className="grid min-w-0 gap-tight">
                <h4 className="font-mono text-caption">#{item.attempt} {item.method} {item.route} {item.status}</h4>
                {(['request', 'response'] as const).map(side => (
                  <details key={side} open={side === 'response'}>
                    <summary className="cursor-pointer text-body font-medium">
                      {text(side === 'request' ? 'requestBody' : 'responseBody')}
                      {item[side === 'request' ? 'requestTruncated' : 'responseTruncated'] && ' · ' + text('partialBody')}
                    </summary>
                    {item[side] && (
                      <Button variant="ghost" size="sm" onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(item[side]);
                          setCopyStatus('bodyCopied');
                        } catch { setCopyStatus('copyManually'); }
                      }}>{text(side === 'request' ? 'copyRequest' : 'copyResponse')}</Button>
                    )}
                    <pre tabIndex={0} className="max-h-[32vh] overflow-auto whitespace-pre-wrap break-all rounded-control bg-muted p-field text-caption select-text">{item[side] || text('noBody')}</pre>
                  </details>
                ))}
              </section>
            ))}
            <pre className="whitespace-pre-wrap break-all rounded-control bg-muted p-field text-caption select-text">{JSON.stringify(detail, null, 2)}</pre>
          </div>
          {detail?.traceId && !selection.traceId && !selection.incidentId && (
            <DialogFooter>
              <Button size="sm" variant="outline" onClick={() => { setSelection({ traceId: detail.traceId }); setDetail(null); }}>
                <FileSearch />{text('viewTrace')}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{text('review')}</DialogTitle>
            <DialogDescription>
              {text('reviewDescription')}
            </DialogDescription>
          </DialogHeader>
          <p className="text-body">
            {text('eventCount', { count: preview?.events.length ?? 0 })}
            {preview?.gaps.length ? ` / ${preview.gaps.join(', ')}` : ''}
          </p>
          <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap break-all rounded-control bg-muted p-field text-caption">
            {JSON.stringify(preview?.events, null, 2)}
          </pre>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              {text('back')}
            </Button>
            <Button onClick={() => void exportReport()} disabled={busy}>
              <Download />
              {text('chooseExport')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
