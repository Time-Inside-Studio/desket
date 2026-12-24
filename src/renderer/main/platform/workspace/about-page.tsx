import { useTranslation } from 'react-i18next';
import snapshot from '../../../../shared/core/snapshot.json';
import { DesketWordmark } from '../../../shared/ui/brand-mark';
import type { WorkspaceView } from './model';

export function AboutPage({ version, buildId, bunVersion }: Pick<WorkspaceView, 'version' | 'buildId' | 'bunVersion'>) {
  const { t } = useTranslation();
  const commit = 'commit' in snapshot && typeof snapshot.commit === 'string' ? snapshot.commit.slice(0, 7) : '';
  const rows = [
    [t(($) => $['core-about-version']), version],
    [t(($) => $['core-about-build']), buildId],
    ['Desket Core', [snapshot.version, commit].filter(Boolean).join(' / ')],
    ['Bun', bunVersion],
  ];
  return (
    <section id="page-about" className="page platform-enter mx-auto grid w-full max-w-xl content-start gap-panel">
      <header className="flex items-center gap-panel py-section">
        <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl border border-border bg-muted/60 p-2">
          <img src="/assets/icon.png" className="size-full object-contain" alt="" />
        </div>
        <div className="grid gap-1">
          <h2 className="leading-none">
            <DesketWordmark className="h-7 w-auto text-foreground" />
            <span className="sr-only">Desket</span>
          </h2>
          <p className="text-body text-muted-foreground">临时小组 · Time Inside Studio</p>
        </div>
      </header>
      <dl className="divide-y divide-border rounded-panel border border-border bg-card px-section text-body select-text">
        {rows.map(([label, value]) => value && (
          <div className="flex flex-wrap items-baseline justify-between gap-control py-inset" key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-mono [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
