import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../shared/ui/button';

export type PageLocation = {
  page: string;
  target?: { characterId?: string; version?: string; section?: string };
};

export const morePages = ['graph', 'pocket', 'plugins'];
export const settingsPages = ['usage', 'shortcuts', 'diagnostics', 'about'];

export function nextBreadcrumbs(trail: PageLocation[], destination: PageLocation): PageLocation[] {
  if (destination.page === 'home') return [destination];
  if (settingsPages.includes(destination.page)) {
    const settings = destination.page === 'usage'
      ? { page: 'settings', target: { section: 'links' } }
      : trail.find((entry) => entry.page === 'settings') ?? { page: 'settings' };
    return [{ page: 'home' }, settings, destination];
  }
  if (destination.page === 'settings' && destination.target?.section === 'connections' && trail.at(-1)?.page === 'role') {
    return [...trail, destination];
  }
  if (destination.page === 'graph' && ['archive','library'].includes(trail.at(-1)?.page ?? '')) return [...trail, destination];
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

export function Breadcrumbs({ entries, onNavigate }: { entries: string[]; onNavigate: (index: number) => void }) {
  const { t } = useTranslation();
  if (entries.length < 2) return null;
  return (
    <nav
      className="platform-breadcrumbs max-w-full min-w-0 text-muted-foreground"
      aria-label={t(($) => $['core-view-breadcrumb'])}
    >
      <ol className="flex min-w-0 items-center gap-tight">
        {entries.map((label, index) => (
          <li key={index} className="flex min-w-0 items-center gap-tight">
            {index > 0 && <ChevronRight className="size-3 shrink-0" aria-hidden="true" />}
            {index === entries.length - 1 ? (
              <span aria-current="page" title={label}>
                {label}
              </span>
            ) : (
              <Button type="button" variant="ghost" size="sm" title={label} onClick={() => onNavigate(index)}>
                {label}
              </Button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
