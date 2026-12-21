import { useTranslation } from 'react-i18next';
import snapshot from '../../../../shared/core/snapshot.json';
import type { WorkspaceView } from './model';

export function AboutPage({ version, buildId, bunVersion }: Pick<WorkspaceView, 'version' | 'buildId' | 'bunVersion'>) {
  const { t } = useTranslation();
  const commit = 'commit' in snapshot && typeof snapshot.commit === 'string' ? snapshot.commit.slice(0, 7) : '';
  const rows = [
    [t(($) => $['core-about-version']), version],
    [t(($) => $['core-about-build']), buildId],
    ['Desket Core', [snapshot.version, commit].filter(Boolean).join(' · ')],
    ['Bun', bunVersion],
  ];
  return (
    <section id="page-about" className="page platform-enter mx-auto grid w-full max-w-xl content-start gap-panel">
      <header className="flex items-center gap-panel py-section">
        <img src="/assets/icon.png" className="size-16 object-contain" alt="" />
        <div>
          <h2 className="text-display font-semibold tracking-tight">Desket</h2>
          <p className="text-body text-muted-foreground">Time Inside Studio</p>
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
