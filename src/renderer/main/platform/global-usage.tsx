import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettingsText } from '../../shared/settings-text';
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
      <p className="text-sm text-muted-foreground">{t(($) => $['platform-extra-usage-summary'], {
        input: sum('input'), output: sum('output'), calls: sum('calls'), unknown: sum('unknown'), ms,
      })}</p>
    </div>;
  }
  return (
    <section id="page-usage" className="page platform-enter mx-auto grid min-w-0 max-w-[920px] gap-panel pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-surface border bg-card p-section">
        <div className="space-y-2">
          <h2>{t(($) => $['platform-extra-usage-scope'])}</h2>
          {data && summary(rows)}
        </div>
        <Button variant="outline" onClick={() => refresh(value => value + 1)}>{t(($) => $['platform-extra-pocket-refresh'])}</Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {data?.unsaved && <p role="alert">{t(($) => $['platform-extra-usage-unsaved'])}</p>}
      {Array.from(Map.groupBy(rows, row => row.provider), ([provider, entries]) => (
        <section key={provider} className="min-w-0 divide-y rounded-surface border bg-card px-section [overflow-wrap:anywhere]">
          <header className="flex flex-wrap items-center justify-between gap-2 py-4">
            <h3 className="font-semibold">{provider}</h3>{summary(entries)}
          </header>
          {entries.map(row => <div key={row.model} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span className="font-mono text-sm">{row.model}</span>{summary([row])}
          </div>)}
        </section>
      ))}
      {data && data.requests.length > 0 && <section className="min-w-0 divide-y rounded-surface border bg-card px-section [overflow-wrap:anywhere]">
        <header className="flex flex-wrap items-center justify-between gap-3 py-4">
          <h3>{t(($) => $['platform-extra-usage-detail'])}</h3>
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled={!data.page} onClick={() => setPage(data.page - 1)}>←</Button>
            {data.page + 1} / {data.pages}
            <Button variant="outline" disabled={data.page + 1 >= data.pages} onClick={() => setPage(data.page + 1)}>→</Button>
          </div>
        </header>
        {data.requests.map((row, index) => <div key={index} className="grid gap-1 py-3 text-sm tabular-nums">
          <strong>{row.character || '—'} / {features[row.feature] ?? row.feature} / {row.model} · {row.provider}</strong>
          <p>{new Date(row.time).toLocaleString(i18n.language)} · {row.status === 'success' ? t(($) => $['platform-extra-usage-success']) : row.status === 'cancelled' ? t(($) => $['platform-extra-usage-cancelled']) : t(($) => $['platform-extra-usage-failed'])} · {number.format(row.durationMs)} ms</p>
          <p className="text-muted-foreground">{t(($) => $['platform-extra-usage-length'], { input: row.inputLength, output: row.outputLength })}
            {' · '}↑ {row.input ?? '—'} ↓ {row.output ?? '—'} · {row.total ?? '—'} Token</p>
        </div>)}
      </section>}
    </section>
  );
}
