import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, RefreshCw } from 'lucide-react';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../shared/ui/dialog';
import { Button } from '../../shared/ui/button';
import { EmptyState, Notice, PageToolbar } from '../../shared/ui/page-layout';
import { SearchInput } from '../../shared/ui/input';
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
  details?: Record<string, unknown>;
  error?: { code?: string; type?: string };
};
type CapturedAttempt = {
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

export default function Diagnostics({
  initialTrace = '',
  initialIncident = '',
}: {
  initialTrace?: string;
  initialIncident?: string;
}) {
  const { t, i18n } = useTranslation('diagnostics');
  const text = useCallback((key: DiagnosticsKey, options?: { count: number }) => t(($) => $[key], options), [t]);
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [level, setLevel] = useState('');
  const [module, setModule] = useState('');
  const [search, setSearch] = useState(initialTrace || initialIncident);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [health, setHealth] = useState<Record<string, any>>({});

  const [detail, setDetail] = useState<LogEvent | null>(null);
  const request = useRef(0);
  const [bodies, setBodies] = useState<CapturedAttempt[] | null>(null);
  const [copyStatus, setCopyStatus] = useState<DiagnosticsKey>();
  const captureUntil = health.captureUntil || 0;
  useEffect(() => {
    if (!captureUntil) return;
    const timer = window.setTimeout(
      () => {
        setBodies(null);
        setHealth((current) => ({ ...current, captureUntil: 0 }));
      },
      Math.max(0, captureUntil - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [captureUntil]);
  useEffect(() => {
    setBodies(null);
    setCopyStatus(undefined);
    const requestId = detail?.details?.requestId;
    if (detail?.code !== 'model.request.finished' || typeof requestId !== 'string' || !captureUntil) return;
    let current = true;
    void logger('model-bodies', { requestId })
      .then((result) => {
        if (current && result.until > Date.now()) setBodies(result.attempts);
      })
      .catch(() => {
        if (current) setBodies([]);
      });
    return () => {
      current = false;
    };
  }, [detail, captureUntil]);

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

  const switchCapture = async () => {
    setBusy(true);
    try {
      const { until } = await logger('model-capture', { enabled: !captureUntil });
      setBodies(null);
      setHealth((current) => ({ ...current, captureUntil: until }));
      await load();
    } catch {
      setMessage(text('settingsUnavailable'));
    } finally {
      setBusy(false);
    }
  };
  const eventTitle = (row: LogEvent) => {
    const label = Object.hasOwn(diagnosticEvents, row.code) ? diagnosticEvents[row.code] : undefined;
    return label ? text(label) : row.code;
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
          <div className="flex flex-wrap items-center gap-field rounded-control bg-muted p-field">
            <div className="min-w-0 flex-1 basis-64 text-caption text-muted-foreground">
              {!!captureUntil && (
                <p className="font-medium text-foreground" role="status">
                  {text('captureHelp')}
                </p>
              )}
              <p>{text('capturePrivacy')}</p>
            </div>
            <Button
              size="sm"
              variant={captureUntil ? 'secondary' : 'outline'}
              disabled={busy}
              onClick={() => void switchCapture()}
            >
              {text(captureUntil ? 'captureStop' : 'captureStart')}
            </Button>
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
            {visible.map((row) => (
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
              </button>
            ))}
          </div>
        ) : busy ? (
          <PageSkeleton layout="logs" label={text('loading')} />
        ) : (
          <EmptyState className="border-0 text-body">{text('empty')}</EmptyState>
        )}
      </div>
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
            {bodies?.length === 0 && <Notice>{text('captureMissing')}</Notice>}
            {bodies && copyStatus && (
              <p role="status" className="text-caption">
                {text(copyStatus)}
              </p>
            )}
            {bodies?.map((item) => (
              <section key={item.attempt} className="grid min-w-0 gap-tight">
                <h4 className="font-mono text-caption">
                  #{item.attempt} {item.method} {item.route} {item.status}
                </h4>
                {(['request', 'response'] as const).map((side) => (
                  <details key={side} open={side === 'response'}>
                    <summary className="cursor-pointer text-body font-medium">
                      {text(side === 'request' ? 'requestBody' : 'responseBody')}
                      {item[side === 'request' ? 'requestTruncated' : 'responseTruncated'] &&
                        ' / ' + text('partialBody')}
                    </summary>
                    {item[side] && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(item[side]);
                            setCopyStatus('bodyCopied');
                          } catch {
                            setCopyStatus('copyManually');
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
                      {item[side] || text('noBody')}
                    </pre>
                  </details>
                ))}
              </section>
            ))}
            <pre className="whitespace-pre-wrap break-all rounded-control bg-muted p-field text-caption select-text">
              {JSON.stringify(detail, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
