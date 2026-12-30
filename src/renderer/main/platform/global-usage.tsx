import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, ChevronLeft, ChevronRight, History, RefreshCw, Server } from 'lucide-react';
import { useSettingsText } from '../../shared/settings-text';
import { Notice } from '../../shared/ui/page-layout';
import { Button } from '../../shared/ui/button';
import { IconTooltipButton } from '../../shared/ui/tooltip';
import { settings } from './api';

type Usage = {
  provider: string;
  model: string;
  calls: number;
  input: number;
  output: number;
  total: number;
  unknown: number;
  durationMs: number;
};
type RequestUsage = Pick<Usage, 'provider' | 'model' | 'durationMs'> & {
  time: number;
  character: string;
  feature: string;
  inputLength: number;
  outputLength: number;
  status: string;
  total: number | null;
  input: number | null;
  output: number | null;
};

export function GlobalUsage() {
  const { t, i18n } = useTranslation();
  const text = useSettingsText();
  const features: Record<string, string> = {
    'chat-assist:title': t(($) => $['core-chat-assist-title']),
    'chat-assist:suggest': t(($) => $['core-chat-assist-suggest']),
    'chat-assist:complete': t(($) => $['core-chat-assist-complete']),
    chat: t(($) => $['core-chat-dialogue']),
    'shared-chat': t(($) => $['core-platform-multi-chat']),
    scene: t(($) => $['core-panel-identity-scene']),
    care: t(($) => $['core-settings-tabs-role-proactive']),
    presentation: text(($) => $['settings-character-presentation']),
    'stage-faces': `${t(($) => $['core-platform-multi-chat'])} / ${text(($) => $['settings-character-presentation'])}`,
    memory: text(($) => $['settings-memory-summary']),
    'shared-memory': `${t(($) => $['core-platform-multi-chat'])} / ${text(($) => $['settings-memory-summary'])}`,
    probe: text(($) => $['settings-test-api']),
    embedding: text(($) => $['settings-vector-memory']),
    image: text(($) => $['settings-image-generation']),
  };
  const [data, setData] = useState<{
    rows: Usage[];
    unsaved: boolean;
    requests: RequestUsage[];
    page: number;
    pages: number;
  }>();
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    settings('model-usage', { page }).then(
      (result) => {
        if (active) setData(result);
      },
      (reason) => {
        if (active) setError(reason.message);
      },
    );
    return () => {
      active = false;
    };
  }, [revision, page]);
  const rows: Usage[] = data?.rows ?? [];
  const number = new Intl.NumberFormat(i18n.language);
  function summary(items: Usage[]) {
    const calls = items.reduce((total, item) => total + item.calls, 0);
    const ms = calls
      ? number.format(Math.round(items.reduce((total, item) => total + item.durationMs, 0) / calls))
      : '—';
    const sum = (key: 'input' | 'output' | 'total' | 'calls' | 'unknown') =>
      number.format(items.reduce((total, item) => total + item[key], 0));
    return (
      <div className="tabular-nums">
        <strong className="text-body font-semibold text-foreground">{sum('total')} Token</strong>
        <p className="m-0 text-caption text-muted-foreground">
          {t(($) => $['platform-extra-usage-summary'], {
            input: sum('input'),
            output: sum('output'),
            calls: sum('calls'),
            unknown: sum('unknown'),
            ms,
          })}
        </p>
      </div>
    );
  }
  return (
    <section id="page-usage" className="page platform-enter grid min-w-0 content-start gap-panel pb-8">
      <section className="settings-section-card flex flex-wrap items-start justify-between gap-field rounded-panel border border-border bg-card p-inset shadow-raised">
        <div className="grid min-w-0 gap-control">
          <h2 className="flex items-center gap-compact text-heading font-semibold tracking-tight">
            <BarChart3 className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['platform-extra-usage-scope'])}</span>
          </h2>
          {data && summary(rows)}
        </div>
        <Button variant="outline" size="sm" onClick={() => refresh((value) => value + 1)}>
          <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t(($) => $['platform-extra-pocket-refresh'])}</span>
        </Button>
      </section>
      {error && <Notice tone="error">{error}</Notice>}
      {data?.unsaved && (
        <Notice tone="warning" role="alert">
          {t(($) => $['platform-extra-usage-unsaved'])}
        </Notice>
      )}
      {Array.from(
        Map.groupBy(rows, (row) => row.provider),
        ([provider, entries]) => (
          <section
            key={provider}
            className="settings-section-card min-w-0 divide-y divide-border/75 rounded-panel border border-border bg-card p-inset shadow-raised [overflow-wrap:anywhere]"
          >
            <header className="flex flex-wrap items-center justify-between gap-control pb-field">
              <h3 className="flex items-center gap-compact text-heading font-semibold tracking-tight">
                <Server className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{provider}</span>
              </h3>
              {summary(entries)}
            </header>
            {entries.map((row) => (
              <div key={row.model} className="flex flex-wrap items-center justify-between gap-control py-row last:pb-0">
                <span className="font-mono text-body text-foreground">{row.model}</span>
                {summary([row])}
              </div>
            ))}
          </section>
        ),
      )}
      {data && data.requests.length > 0 && (
        <section className="settings-section-card min-w-0 divide-y divide-border/75 rounded-panel border border-border bg-card p-inset shadow-raised [overflow-wrap:anywhere]">
          <header className="flex flex-wrap items-center justify-between gap-field pb-field">
            <h3 className="flex items-center gap-compact text-heading font-semibold tracking-tight">
              <History className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{t(($) => $['platform-extra-usage-detail'])}</span>
            </h3>
            <div className="inline-flex items-center gap-control text-caption tabular-nums">
              <IconTooltipButton
                variant="outline"
                size="icon-compact"
                disabled={!data.page}
                tooltip={text(($) => $['settings-previous-page'])}
                ariaLabel={text(($) => $['settings-previous-page'])}
                onClick={() => setPage(data.page - 1)}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </IconTooltipButton>
              <span>
                {data.page + 1} / {data.pages}
              </span>
              <IconTooltipButton
                variant="outline"
                size="icon-compact"
                disabled={data.page + 1 >= data.pages}
                tooltip={text(($) => $['settings-next-page'])}
                ariaLabel={text(($) => $['settings-next-page'])}
                onClick={() => setPage(data.page + 1)}
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </IconTooltipButton>
            </div>
          </header>
          {data.requests.map((row, index) => (
            <div key={index} className="grid gap-tight py-row text-body tabular-nums last:pb-0">
              <strong>
                {row.character || '—'} / {features[row.feature] ?? row.feature} / {row.model} / {row.provider}
              </strong>
              <p className="m-0 text-caption text-foreground">
                {new Date(row.time).toLocaleString(i18n.language)} /{' '}
                {row.status === 'success'
                  ? t(($) => $['platform-extra-usage-success'])
                  : row.status === 'cancelled'
                    ? t(($) => $['platform-extra-usage-cancelled'])
                    : t(($) => $['platform-extra-usage-failed'])}{' '}
                / {number.format(row.durationMs)} ms
              </p>
              <p className="m-0 text-caption text-muted-foreground">
                {t(($) => $['platform-extra-usage-length'], { input: row.inputLength, output: row.outputLength })}
                {' / '}↑ {row.input ?? '—'} ↓ {row.output ?? '—'} / {row.total ?? '—'} Token
              </p>
            </div>
          ))}
        </section>
      )}
    </section>
  );
}
