import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, ExternalLink } from 'lucide-react';
import snapshot from '../../../../shared/core/snapshot.json';
import { DesketWordmark } from '../../../shared/ui/brand-mark';
import { command } from '../api';
import {
  ABOUT_AFDIAN_SUPPORTERS,
  ABOUT_AUTHORS,
  ABOUT_DEEP_TESTERS,
  ABOUT_OPEN_SOURCE_PROJECTS,
  ABOUT_REPOSITORIES,
  ABOUT_SPECIAL_THANKS,
  getCachedPersonAvatar,
  resolvePersonAvatar,
  type AboutPerson,
} from './about-credits';
import type { WorkspaceView } from './model';

function handleExternalLink(url: string) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    void command('open-external', { url }).catch(() => {});
  };
}

function PersonAvatar({ person }: { person: AboutPerson }) {
  const [src, setSrc] = useState<string | null>(() => getCachedPersonAvatar(person));

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    resolvePersonAvatar(person, controller.signal)
      .then((resolved) => {
        if (active && resolved) setSrc(resolved);
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [person]);

  const initial = Array.from(person.name)[0] ?? '?';

  if (src) {
    return (
      <img
        src={src}
        alt={person.name}
        draggable={false}
        className="size-10 shrink-0 rounded-full border border-border bg-muted object-cover"
        onError={() => setSrc(null)}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-body font-medium text-muted-foreground"
    >
      {initial}
    </span>
  );
}

function PersonRow({ person, compact }: { person: AboutPerson; compact?: boolean }) {
  const showEmail = person.showEmail !== false && Boolean(person.email);
  return (
    <a
      href={person.profileUrl}
      onClick={handleExternalLink(person.profileUrl)}
      className={`flex items-center gap-control py-inset transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${compact ? '' : 'px-section'}`}
    >
      <PersonAvatar person={person} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium text-foreground">{person.name}</span>
          <span className="font-mono text-micro text-muted-foreground">@{person.github}</span>
        </div>
        {person.role && <div className="text-micro text-muted-foreground">{person.role}</div>}
        {showEmail && <div className="truncate font-mono text-micro text-muted-foreground">{person.email}</div>}
      </div>
      <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </a>
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return <h3 className="px-1 text-micro font-medium text-muted-foreground">{children}</h3>;
}

type AboutPageProps = Pick<WorkspaceView, 'version' | 'buildId' | 'bunVersion'> & { onDataUsage: () => void };

export function AboutPage({ version, buildId, bunVersion, onDataUsage }: AboutPageProps) {
  const { t } = useTranslation();
  const commit = 'commit' in snapshot && typeof snapshot.commit === 'string' ? snapshot.commit.slice(0, 7) : '';
  const rows = [
    [t(($) => $['core-about-version']), version],
    [t(($) => $['core-about-build']), buildId],
    ['Desket Core', [snapshot.version, commit].filter(Boolean).join(' / ')],
    ['Bun', bunVersion],
  ];
  return (
    <section id="page-about" className="page platform-enter mx-auto grid w-full max-w-xl content-start gap-panel pb-8">
      <header className="flex items-center gap-panel py-section">
        <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl border border-border bg-muted/60 p-2">
          <img src="/assets/icon.png" className="size-full object-contain" alt="" draggable={false} />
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
        {rows.map(
          ([label, value]) =>
            value && (
              <div className="flex flex-wrap items-baseline justify-between gap-control py-inset" key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-mono [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ),
        )}
      </dl>

      <section className="grid gap-2" aria-labelledby="about-license-heading">
        <h3 id="about-license-heading" className="px-1 text-micro font-medium text-muted-foreground">
          {t(($) => $['core-about-license'])}
        </h3>
        <div className="grid gap-1 rounded-panel border border-border bg-card px-section py-inset text-body select-text">
          <a
            href="https://github.com/Time-Inside-Studio/desket/blob/master/LICENSE"
            onClick={handleExternalLink('https://github.com/Time-Inside-Studio/desket/blob/master/LICENSE')}
            className="inline-flex w-fit items-center gap-1 font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t(($) => $['core-about-license-name'])}
            <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </a>
          <p className="m-0 text-caption leading-relaxed text-muted-foreground">
            {t(($) => $['core-about-license-notice'])}
          </p>
        </div>
      </section>

      <section className="grid gap-2" aria-labelledby="about-repositories-heading">
        <h3 id="about-repositories-heading" className="px-1 text-micro font-medium text-muted-foreground">
          {t(($) => $['core-about-repositories'])}
        </h3>
        <div className="divide-y divide-border overflow-hidden rounded-panel border border-border bg-card text-body select-text">
          {ABOUT_REPOSITORIES.map((repo) => (
            <a
              key={repo.id}
              href={repo.url}
              onClick={handleExternalLink(repo.url)}
              className="flex items-center gap-control px-section py-inset transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium text-foreground">{repo.label}</div>
                <div className="truncate font-mono text-micro text-muted-foreground">{repo.display}</div>
              </div>
              <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </a>
          ))}
        </div>
      </section>

      <section className="grid gap-2" aria-labelledby="about-authors-heading">
        <h3 id="about-authors-heading" className="px-1 text-micro font-medium text-muted-foreground">
          {t(($) => $['core-about-authors'])}
        </h3>
        <div className="divide-y divide-border overflow-hidden rounded-panel border border-border bg-card text-body select-text">
          {ABOUT_AUTHORS.map((author) => (
            <div key={author.github}>
              <PersonRow person={author} />
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-2" aria-labelledby="about-acknowledgments-heading">
        <h3 id="about-acknowledgments-heading" className="px-1 text-micro font-medium text-muted-foreground">
          {t(($) => $['core-about-acknowledgments'])}
        </h3>
        <div className="grid gap-panel rounded-panel border border-border bg-card p-section text-body select-text">
          <div className="grid gap-1">
            <SectionHeading>{t(($) => $['core-about-special-thanks'])}</SectionHeading>
            <div className="divide-y divide-border">
              {ABOUT_SPECIAL_THANKS.map((person) => (
                <div key={person.github}>
                  <PersonRow person={person} compact />
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-2 border-t border-border pt-control">
            <SectionHeading>{t(($) => $['core-about-deep-testers'])}</SectionHeading>
            <ul className="flex flex-wrap gap-2">
              {ABOUT_DEEP_TESTERS.map((name) => (
                <li
                  key={name}
                  className="rounded-full border border-border bg-muted/50 px-3 py-1 text-micro text-foreground"
                >
                  {name}
                </li>
              ))}
            </ul>
          </div>

          <div className="grid gap-2 border-t border-border pt-control">
            <SectionHeading>{t(($) => $['core-about-afdian-supporters'])}</SectionHeading>
            <ul className="flex flex-wrap gap-2">
              {ABOUT_AFDIAN_SUPPORTERS.map((name) => (
                <li
                  key={name}
                  className="rounded-full border border-border bg-muted/50 px-3 py-1 text-micro text-foreground"
                >
                  {name}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="grid gap-2" aria-labelledby="about-open-source-heading">
        <h3 id="about-open-source-heading" className="px-1 text-micro font-medium text-muted-foreground">
          {t(($) => $['core-about-open-source'])}
        </h3>
        <div className="flex flex-wrap gap-2 rounded-panel border border-border bg-card p-section text-body select-text">
          {ABOUT_OPEN_SOURCE_PROJECTS.map((project) => (
            <a
              key={project.name}
              href={project.url}
              onClick={handleExternalLink(project.url)}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-3 py-1 text-micro text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{project.name}</span>
              <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            </a>
          ))}
        </div>
      </section>

      <button
        type="button"
        data-return-focus="about-data-usage"
        className="flex items-center justify-between gap-control rounded-panel border border-border bg-card px-section py-inset text-start text-body font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onDataUsage}
      >
        {t(($) => $['core-data-usage-title'])}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </section>
  );
}

export function DataUsagePage() {
  const { t } = useTranslation();
  const sections = [
    [t(($) => $['core-data-usage-local']), t(($) => $['core-data-usage-local-body'])],
    [t(($) => $['core-data-usage-ai']), t(($) => $['core-data-usage-ai-body'])],
    [t(($) => $['core-data-usage-memory']), t(($) => $['core-data-usage-memory-body'])],
    [t(($) => $['core-data-usage-daily']), t(($) => $['core-data-usage-daily-body'])],
    [t(($) => $['core-data-usage-sync']), t(($) => $['core-data-usage-sync-body'])],
    [t(($) => $['core-data-usage-integrations']), t(($) => $['core-data-usage-integrations-body'])],
    [t(($) => $['core-data-usage-network']), t(($) => $['core-data-usage-network-body'])],
    [t(($) => $['core-data-usage-manage']), t(($) => $['core-data-usage-manage-body'])],
  ];
  return (
    <article id="page-data-usage" className="page platform-enter mx-auto w-full max-w-xl divide-y divide-border pb-8 select-text">
      {sections.map(([title, body]) => (
        <section key={title} className="grid gap-2 py-section">
          <h2 className="font-medium text-foreground">{title}</h2>
          <p className="m-0 text-body leading-relaxed text-muted-foreground">{body}</p>
        </section>
      ))}
    </article>
  );
}
