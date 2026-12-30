import { useTranslation } from 'react-i18next';
import { History } from 'lucide-react';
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
      className="page platform-enter grid w-full max-w-[920px] content-start gap-panel pb-8"
    >
      <section className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised">
        <header className="settings-section-heading mb-field">
          <h2 className="flex items-center gap-compact text-heading font-semibold tracking-tight">
            <History className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['core-nav-changelog'])}</span>
          </h2>
          <p className="mt-1 mb-0 text-caption leading-relaxed text-muted-foreground">
            {t(($) => $['core-changelog-intro'])}
          </p>
        </header>
        <div className="divide-y divide-border/75">
          {CHANGELOG.map((release) => (
            <section
              key={release.range}
              className="grid gap-control py-field first:pt-0 last:pb-0"
              aria-labelledby={`changelog-${release.range}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-control">
                <h3 id={`changelog-${release.range}`} className="text-body font-semibold text-foreground">
                  {release.version}
                </h3>
                <span className="font-mono text-micro text-muted-foreground">
                  {release.range} / {release.date}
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
    </section>
  );
}
