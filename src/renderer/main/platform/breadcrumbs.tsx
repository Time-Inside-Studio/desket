import { ChevronRight } from 'lucide-react';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../shared/ui/button';
import type { LibraryItem } from './workspace/library-model';

export type PageLocation = {
  page: string;
  target?: { characterId?: string; version?: string; section?: string };
};

export const morePages = ['graph', 'pocket', 'plugins'];
export const settingsTabs = ['shortcuts', 'diagnostics', 'changelog', 'about'];
export const settingsPages = ['usage', ...settingsTabs, 'tutorials', 'data-usage'];

export function nextBreadcrumbs(trail: PageLocation[], destination: PageLocation): PageLocation[] {
  if (destination.page === 'home') return [destination];
  if (settingsPages.includes(destination.page)) {
    const settings =
      destination.page === 'usage'
        ? { page: 'settings', target: { section: 'links' } }
        : (trail.find((entry) => entry.page === 'settings') ?? { page: 'settings' });
    if (destination.page === 'tutorials' || destination.page === 'data-usage')
      return [{ page: 'home' }, settings, { page: 'about' }, destination];
    return [{ page: 'home' }, settings, destination];
  }
  if (destination.page === 'settings') {
    const settingsEntry = { page: 'settings' };
    const leaf = { page: 'settings', target: { section: destination.target?.section ?? 'general' } };
    if (destination.target?.section === 'connections' && trail.at(-1)?.page === 'role') {
      return [...trail, settingsEntry, leaf];
    }
    return [{ page: 'home' }, settingsEntry, leaf];
  }
  if (destination.page === 'graph' && ['archive', 'library'].includes(trail.at(-1)?.page ?? ''))
    return [...trail, destination];
  if (morePages.includes(destination.page)) return [{ page: 'home' }, { page: 'more' }, destination];
  if (destination.page !== 'role' && destination.page !== 'archive') return [{ page: 'home' }, destination];

  const previous = trail.findIndex(
    ({ page, target }) =>
      page === destination.page &&
      target?.characterId === destination.target?.characterId &&
      target?.version === destination.target?.version,
  );
  if (previous >= 0) return [...trail.slice(0, previous), destination];

  const parent = trail.at(-1);
  if (!parent || !['home', 'library', 'runtime', 'role', 'archive'].includes(parent.page)) {
    return [{ page: 'home' }, { page: 'library' }, destination];
  }
  if (
    (parent.page === 'role' || parent.page === 'archive') &&
    (parent.target.characterId !== destination.target?.characterId ||
      parent.target.version !== destination.target?.version)
  ) {
    return [...trail.filter((entry) => entry.page !== 'role' && entry.page !== 'archive'), destination];
  }
  return [...trail, destination];
}

type BreadcrumbsProps = {
  entries: PageLocation[];
  labels: Record<string, string>;
  sectionLabels?: Record<string, string>;
  characters?: Pick<LibraryItem, 'characterId' | 'version' | 'name'>[];
  headingRef?: Ref<HTMLHeadingElement>;
  onNavigate: (index: number) => void;
};

export function Breadcrumbs({ entries, labels, sectionLabels, characters, headingRef, onNavigate }: BreadcrumbsProps) {
  const { t } = useTranslation();
  const current = entries.at(-1);
  if (!current) return null;

  // The archive and settings can refer to the same character. Show its name once.
  const owner = entries.findLast(({ page }) => page === 'role' || page === 'archive');
  const name =
    owner &&
    characters?.find((item) => item.characterId === owner.target?.characterId && item.version === owner.target?.version)
      ?.name;
  const label = (entry: PageLocation) => {
    const text =
      entry === current && entry.page === 'settings' && entry.target?.section
        ? (sectionLabels?.[entry.target.section] ?? labels[entry.page])
        : labels[entry.page];
    return entry === owner && name ? text + ' / ' + name : text;
  };
  const title = (
    <h1
      id="page-title"
      ref={headingRef}
      tabIndex={-1}
      aria-current={entries.length > 1 ? 'page' : undefined}
      className="min-h-small-control content-center truncate text-foreground"
      title={label(current)}
    >
      {label(current)}
    </h1>
  );
  if (entries.length === 1) return title;

  return (
    <nav
      className="platform-breadcrumbs -ms-compact min-w-0 flex-1 text-muted-foreground"
      aria-label={t(($) => $['core-view-breadcrumb'])}
    >
      <ol className="flex items-center gap-tight">
        {entries.map((entry, index) => (
          <li
            key={`${entry.page}:${entry.target?.section ?? ''}`}
            className="flex min-w-0 items-center gap-tight last:gap-control"
            data-with-character={entry === owner && name ? '' : undefined}
          >
            {index > 0 && <ChevronRight className="size-4 shrink-0" aria-hidden="true" />}
            {entry === current ? (
              title
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="compact"
                className="block min-w-0 max-w-56 shrink truncate px-compact text-body text-muted-foreground hover:text-foreground"
                title={label(entry)}
                onClick={() => onNavigate(index)}
              >
                {label(entry)}
              </Button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
