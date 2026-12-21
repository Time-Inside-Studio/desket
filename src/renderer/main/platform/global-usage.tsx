import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, History, Server } from 'lucide-react';
import { useSettingsText } from '../../shared/settings-text';
import { Notice, PageToolbar } from '../../shared/ui/page-layout';
import { Card } from '../../shared/ui/card';
import { Button } from '../../shared/ui/button';
import { settings } from './api';

type Usage = { provider: string; model: string; calls: number; input: number; output: number; total: number; unknown: number; durationMs: number };
type RequestUsage = Pick<Usage, 'provider' | 'model' | 'durationMs'> & {
  time: number; character: string; feature: string; inputLength: number; outputLength: number; status: string;
  total: number | null; input: number | null; output: number | null;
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
    'stage-faces': `${t(($) => $['core-platform-multi-chat'])} · ${text(($) => $['settings-character-presentation'])}`,
    memory: text(($) => $['settings-memory-summary']),
    'shared-memory': `${t(($) => $['core-platform-multi-chat'])} · ${text(($) => $['settings-memory-summary'])}`,
    probe: text(($) => $['settings-test-api']),
    embedding: text(($) => $['settings-vector-memory']),
    image: text(($) => $['settings-image-generation']),
  };
  const [data, setData] = useState<{ rows: Usage[]; unsaved: boolean; requests: RequestUsage[]; page: number; pages: number }>();
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    settings('model-usage', { page }).then(result => { if (active) setData(result); }, reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [revision, page]);
  const rows: Usage[] = data?.rows ?? [];
  const number = new Intl.NumberFormat(i18n.language);
  function summary(items: Usage[]) {
    const calls = items.reduce((total, item) => total + item.calls, 0);
    const ms = calls ? number.format(Math.round(items.reduce((total, item) => total + item.durationMs, 0) / calls)) : '—';
    const sum = (key: 'input' | 'output' | 'total' | 'calls' | 'unknown') => number.format(items.reduce((total, item) => total + item[key], 0));
    return <div className="tabular-nums">
      <strong>{sum('total')} Token</strong>
      <p className="text-body text-muted-foreground">{t(($) => $['platform-extra-usage-summary'], {
        input: sum('input'), output: sum('output'), calls: sum('calls'), unknown: sum('unknown'), ms,
      })}</p>
    </div>;
  }
  return (
    <section id="page-usage" className="page platform-enter mx-auto grid min-w-0 max-w-[920px] gap-panel pb-8">
      <PageToolbar>
        <div className="space-y-control">
          <h2 className="flex items-center gap-compact">
            <BarChart3 className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['platform-extra-usage-scope'])}</span>
          </h2>
          {data && summary(rows)}
        </div>
        <Button variant="outline" onClick={() => refresh(value => value + 1)}>{t(($) => $['platform-extra-pocket-refresh'])}</Button>
      </PageToolbar>
      {error && <Notice tone="error">{error}</Notice>}
      {data?.unsaved && <Notice tone="warning" role="alert">{t(($) => $['platform-extra-usage-unsaved'])}</Notice>}
      {Array.from(Map.groupBy(rows, row => row.provider), ([provider, entries]) => (
        <Card key={provider} className="min-w-0 gap-0 divide-y px-section py-0 [overflow-wrap:anywhere]">
          <header className="flex flex-wrap items-center justify-between gap-control py-panel">
            <h3 className="flex items-center gap-compact font-semibold">
              <Server className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{provider}</span>
            </h3>
            {summary(entries)}
          </header>
          {entries.map(row => <div key={row.model} className="flex flex-wrap items-center justify-between gap-control py-field">
            <span className="font-mono text-body">{row.model}</span>{summary([row])}
          </div>)}
        </Card>
      ))}
      {data && data.requests.length > 0 && <Card className="min-w-0 gap-0 divide-y px-section py-0 [overflow-wrap:anywhere]">
        <header className="flex flex-wrap items-center justify-between gap-field py-panel">
          <h3 className="flex items-center gap-compact font-semibold">
            <History className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['platform-extra-usage-detail'])}</span>
          </h3>
          <div className="flex items-center gap-control">
            <Button variant="outline" disabled={!data.page} onClick={() => setPage(data.page - 1)}>←</Button>
            {data.page + 1} / {data.pages}
            <Button variant="outline" disabled={data.page + 1 >= data.pages} onClick={() => setPage(data.page + 1)}>→</Button>
          </div>
        </header>
        {data.requests.map((row, index) => <div key={index} className="grid gap-tight py-field text-body tabular-nums">
          <strong>{row.character || '—'} / {features[row.feature] ?? row.feature} / {row.model} · {row.provider}</strong>
          <p>{new Date(row.time).toLocaleString(i18n.language)} · {row.status === 'success' ? t(($) => $['platform-extra-usage-success']) : row.status === 'cancelled' ? t(($) => $['platform-extra-usage-cancelled']) : t(($) => $['platform-extra-usage-failed'])} · {number.format(row.durationMs)} ms</p>
          <p className="text-muted-foreground">{t(($) => $['platform-extra-usage-length'], { input: row.inputLength, output: row.outputLength })}
            {' · '}↑ {row.input ?? '—'} ↓ {row.output ?? '—'} · {row.total ?? '—'} Token</p>
        </div>)}
      </Card>}
    </section>
  );
}
