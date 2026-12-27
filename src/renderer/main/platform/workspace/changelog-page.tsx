import { useTranslation } from 'react-i18next';
import { CHANGELOG, localizedChangelog } from './changelog';

function kindClass(kind: string) {
  return kind === '新增'
    ? 'text-success'
    : kind === '优化'
      ? 'text-primary'
      : kind === '修复'
        ? 'text-warning'
        : 'text-destructive';
}

export function ChangelogPage() {
  const { i18n, t } = useTranslation();
  const language = i18n.language;
  return (
    <section
      id="page-changelog"
      className="page platform-enter mx-auto grid w-full max-w-2xl content-start gap-panel pb-8"
    >
      <header className="grid gap-1 py-section">
        <h2>{t(($) => $['core-nav-changelog'])}</h2>
        <p className="m-0 text-caption leading-relaxed text-muted-foreground">{t(($) => $['core-changelog-intro'])}</p>
      </header>
      <div className="divide-y divide-border overflow-hidden rounded-panel border border-border bg-card">
        {CHANGELOG.map((release) => (
          <section key={release.range} className="grid gap-2 p-section" aria-labelledby={`changelog-${release.range}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-control">
              <h3 id={`changelog-${release.range}`} className="text-body font-medium">
                {release.version}
              </h3>
              <span className="text-micro text-muted-foreground">
                {release.range} · {release.date}
              </span>
            </div>
            <ul className="m-0 grid gap-tight p-0 text-body">
              {release.entries.map((entry, index) => (
                <li key={`${release.range}-${index}`} className="flex gap-control py-0.5">
                  <span className={`shrink-0 font-medium ${kindClass(entry.kind['zh-CN'])}`}>
                    {localizedChangelog(entry.kind, language)}
                  </span>
                  <span className="min-w-0 text-foreground">{localizedChangelog(entry.text, language)}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}
