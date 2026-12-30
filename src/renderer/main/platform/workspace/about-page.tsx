import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronRight,
  Compass,
  ExternalLink,
  GitFork,
  HeartHandshake,
  Info,
  Package,
  Scale,
  Users,
} from 'lucide-react';
import snapshot from '../../../../shared/core/snapshot.json';
import { DesketWordmark } from '../../../shared/ui/brand-mark';
import { Button } from '../../../shared/ui/button';
import { UpdatePanel } from './app-update';
import { command } from '../api';
import {
  ABOUT_AFDIAN_SUPPORTERS,
  ABOUT_AUTHORS,
  ABOUT_DEEP_TESTERS,
  ABOUT_TESTERS,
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

function PersonRow({ person }: { person: AboutPerson }) {
  const showEmail = person.showEmail !== false && Boolean(person.email);
  return (
    <a
      href={person.profileUrl}
      onClick={handleExternalLink(person.profileUrl)}
      className="-mx-control flex items-center gap-control rounded-control px-control py-row transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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

function SubHeading({ children }: { children: ReactNode }) {
  return <h4 className="text-caption font-medium text-muted-foreground">{children}</h4>;
}

export function AboutPage({
  version,
  buildId,
  bunVersion,
  onOpenTutorials,
  onDataUsage,
}: Pick<WorkspaceView, 'version' | 'buildId' | 'bunVersion'> & {
  onDataUsage: () => void;
  onOpenTutorials?: () => void;
}) {
  const { t } = useTranslation();
  const commit = 'commit' in snapshot && typeof snapshot.commit === 'string' ? snapshot.commit.slice(0, 7) : '';
  const rows = [
    [t(($) => $['core-about-version']), version],
    [t(($) => $['core-about-build']), buildId],
    ['Desket Core', [snapshot.version, commit].filter(Boolean).join(' / ')],
    ['Bun', bunVersion],
  ];
  return (
    <section id="page-about" className="page platform-enter grid w-full max-w-[920px] content-start gap-panel pb-8">
      <section className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised">
        <div className="flex flex-wrap items-center justify-between gap-field pb-field">
          <div className="flex items-center gap-panel">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-border bg-muted/60 p-2">
              <img src="/assets/icon.png" className="size-full object-contain" alt="" draggable={false} />
            </div>
            <div className="grid gap-1">
              <h2 className="leading-none">
                <DesketWordmark className="h-6 w-auto text-foreground" />
                <span className="sr-only">Desket</span>
              </h2>
              <p className="m-0 text-caption text-muted-foreground">临时小组 / Time Inside Studio</p>
            </div>
          </div>

          {onOpenTutorials && (
            <Button
              id="open-tutorials"
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenTutorials}
              className="gap-compact"
            >
              <Compass className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{t(($) => $['core-nav-tutorials'])}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Button>
          )}
        </div>

        <dl className="m-0 divide-y divide-border/75 border-t border-border/75 pt-control text-body select-text">
          {rows.map(
            ([label, value]) =>
              value && (
                <div className="flex flex-wrap items-baseline justify-between gap-control py-row last:pb-0" key={label}>
                  <dt className="inline-flex items-center gap-compact text-muted-foreground">
                    <Info className="size-3.5 shrink-0 opacity-65" aria-hidden="true" />
                    <span>{label}</span>
                  </dt>
                  <dd className="m-0 font-mono text-foreground [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ),
          )}
        </dl>
        <UpdatePanel />
      </section>

      <section
        className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
        aria-labelledby="about-license-heading"
      >
        <div className="settings-section-heading mb-control">
          <h3
            id="about-license-heading"
            className="flex items-center gap-compact text-heading font-semibold tracking-tight"
          >
            <Scale className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['core-about-license'])}</span>
          </h3>
        </div>
        <div className="grid gap-1.5 text-body select-text">
          <a
            href="https://github.com/Time-Inside-Studio/desket/blob/master/LICENSE"
            onClick={handleExternalLink('https://github.com/Time-Inside-Studio/desket/blob/master/LICENSE')}
            className="inline-flex w-fit items-center gap-compact font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>{t(($) => $['core-about-license-name'])}</span>
            <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </a>
          <p className="m-0 text-caption leading-relaxed text-muted-foreground">
            {t(($) => $['core-about-license-notice'])}
          </p>
        </div>
      </section>

      <section
        className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
        aria-labelledby="about-repositories-heading"
      >
        <div className="settings-section-heading mb-control">
          <h3
            id="about-repositories-heading"
            className="flex items-center gap-compact text-heading font-semibold tracking-tight"
          >
            <GitFork className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['core-about-repositories'])}</span>
          </h3>
        </div>
        <div className="divide-y divide-border/75 text-body select-text">
          {ABOUT_REPOSITORIES.map((repo) => (
            <a
              key={repo.id}
              href={repo.url}
              onClick={handleExternalLink(repo.url)}
              className="-mx-control flex items-center gap-control rounded-control px-control py-row transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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

      <section
        className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
        aria-labelledby="about-authors-heading"
      >
        <div className="settings-section-heading mb-control">
          <h3
            id="about-authors-heading"
            className="flex items-center gap-compact text-heading font-semibold tracking-tight"
          >
            <Users className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['core-about-authors'])}</span>
          </h3>
        </div>
        <div className="divide-y divide-border/75 text-body select-text">
          {ABOUT_AUTHORS.map((author) => (
            <div key={author.github}>
              <PersonRow person={author} />
            </div>
          ))}
        </div>
      </section>

      <section
        className="settings-section-card grid min-w-0 gap-field rounded-panel border border-border bg-card p-inset shadow-raised text-body select-text"
        aria-labelledby="about-acknowledgments-heading"
      >
        <div className="settings-section-heading">
          <h3
            id="about-acknowledgments-heading"
            className="flex items-center gap-compact text-heading font-semibold tracking-tight"
          >
            <HeartHandshake className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['core-about-acknowledgments'])}</span>
          </h3>
        </div>

        <div className="grid gap-compact">
          <SubHeading>{t(($) => $['core-about-special-thanks'])}</SubHeading>
          <div className="divide-y divide-border/75">
            {ABOUT_SPECIAL_THANKS.map((person) => (
              <div key={person.github}>
                <PersonRow person={person} />
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-control border-t border-border/75 pt-field">
          <SubHeading>{t(($) => $['core-about-deep-testers'])}</SubHeading>
          <ul className="m-0 flex flex-wrap gap-compact p-0 list-none">
            {ABOUT_DEEP_TESTERS.map((name) => (
              <li
                key={name}
                className="rounded-full border border-border bg-surface-subtle px-3 py-1 text-micro text-foreground"
              >
                {name}
              </li>
            ))}
          </ul>
        </div>

        <div className="grid gap-control border-t border-border/75 pt-field">
          <SubHeading>{t(($) => $['core-about-testers'])}</SubHeading>
          <ul className="m-0 flex flex-wrap gap-compact p-0 list-none">
            {ABOUT_TESTERS.map((name) => (
              <li
                key={name}
                className="rounded-full border border-border bg-surface-subtle px-3 py-1 text-micro text-foreground"
              >
                {name}
              </li>
            ))}
          </ul>
        </div>

        <div className="grid gap-control border-t border-border/75 pt-field">
          <SubHeading>{t(($) => $['core-about-afdian-supporters'])}</SubHeading>
          <ul className="m-0 flex flex-wrap gap-compact p-0 list-none">
            {ABOUT_AFDIAN_SUPPORTERS.map((name) => (
              <li
                key={name}
                className="rounded-full border border-border bg-surface-subtle px-3 py-1 text-micro text-foreground"
              >
                {name}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
        aria-labelledby="about-open-source-heading"
      >
        <div className="settings-section-heading mb-field">
          <h3
            id="about-open-source-heading"
            className="flex items-center gap-compact text-heading font-semibold tracking-tight"
          >
            <Package className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['core-about-open-source'])}</span>
          </h3>
        </div>
        <div className="flex flex-wrap gap-compact text-body select-text">
          {ABOUT_OPEN_SOURCE_PROJECTS.map((project) => (
            <a
              key={project.name}
              href={project.url}
              onClick={handleExternalLink(project.url)}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-3 py-1 text-micro text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
    [t(($) => $['app-update-check']), t(($) => $['app-update-privacy'])],
    [t(($) => $['core-data-usage-network']), t(($) => $['core-data-usage-network-body'])],
    [t(($) => $['core-data-usage-manage']), t(($) => $['core-data-usage-manage-body'])],
  ];
  return (
    <article
      id="page-data-usage"
      className="page platform-enter mx-auto w-full max-w-xl divide-y divide-border pb-8 select-text"
    >
      {sections.map(([title, body]) => (
        <section key={title} className="grid gap-2 py-section">
          <h2 className="font-medium text-foreground">{title}</h2>
          <p className="m-0 text-body leading-relaxed text-muted-foreground">{body}</p>
        </section>
      ))}
    </article>
  );
}
