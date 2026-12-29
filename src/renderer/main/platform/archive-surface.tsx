import { PageToolbar } from '../../shared/ui/page-layout';
import { SearchInput } from '../../shared/ui/input';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { Button } from '../../shared/ui/button';
import React, { useEffect, useRef } from 'react';
import { archivePresentation, ArchiveContent, ArchiveDetail, ArchiveNavigation } from '../character-archive-view';
import { useArchiveTranslation } from '../../shared/archive-text';

window.renderCharacterArchive = archivePresentation;

// The same scoped browser is used in role notebooks and this management surface.
export function ArchiveSurface({ target, active, navigate, notify, canOpenGraph, restoring }: any) {
  const previous = useRef<{ characterId: string; version: string; location: unknown } | null>(null);
  const { t } = useArchiveTranslation();
  const host = useRef<HTMLDivElement>(null),
    callbacks = useRef({ navigate, notify });
  callbacks.current = { navigate, notify };
  useEffect(() => {
    if (!active || !target || !host.current) return;
    const identity = { characterId: target.characterId, version: target.version };
    const saved = previous.current;
    const matches = saved?.characterId === target.characterId && saved?.version === target.version;
    const panel = window.CharacterArchivePanel.create({
      restore: restoring && matches ? saved.location : undefined,
      root: host.current,
      api: {
        platformManaged: true,
        archive: (command: string, id: string, options: any) =>
          window.platform.archive(command, { ...identity, id, ...options }),
        archiveOpen: (id: string, action: string, options: any) =>
          window.platform.archive(action, { ...identity, id, ...options }),
        openManagement: (next: any) => callbacks.current.navigate('role', { ...identity, section: next.section }),
        openGraph: canOpenGraph ? () => callbacks.current.navigate('graph', { ...identity }) : undefined,
      },
    });
    panel.init({ toast: (...args: any[]) => callbacks.current.notify(...args), tab: () => {} });
    panel.activate(true);
    return () => {
      previous.current = { ...identity, location: panel.location() };
      panel.dispose();
    };
  }, [active, target?.characterId, target?.version, canOpenGraph, restoring]);
  return (
    <div
      ref={host}
      aria-busy="true"
      className="character-archive-surface grid gap-panel leading-[1.7] text-foreground"
      key={target?.characterId + '|' + target?.version + '|' + active}
    >
      <PageSkeleton layout="article" label={t(($) => $['archive-loading-local-archive'])} />
      <header className="ba-header platform-surface archive-heading min-w-0 gap-x-panel gap-y-control rounded-panel border border-border bg-card p-inset text-card-foreground">
        <div>
          <h2 data-archive-title />
          <p className="ba-kicker" />
        </div>
        <Button type="button" size="sm" variant="outline" data-character-target="settings">
          {t(($) => $['archive-adjust-relationship'])}
        </Button>
      </header>
      <section
        className="platform-surface archive-premise gap-x-panel gap-y-control px-inset py-row min-w-0 rounded-panel border border-border bg-card text-card-foreground"
        aria-labelledby="archive-premise-title"
      >
        <h3 id="archive-premise-title">{t(($) => $['archive-default-relationship-settings'])}</h3>
        <p id="ba-premise-text" className="select-text" />
      </section>
      <PageToolbar className="archive-tools">
        <SearchInput
          wrapperClassName="min-w-0 flex-[1_1_205px]"
          id="ba-search"
          aria-label={t(($) => $['archive-search-label'])}
          maxLength={100}
          placeholder={t(($) => $['archive-search-placeholder'])}
        />
        <ArchiveNavigation />
      </PageToolbar>
      <p id="ba-status" className="help m-0 text-caption empty:hidden" role="status" />
      <div id="ba-browser" className="ba-workspace grid grid-cols-[minmax(0,1fr)] [align-items:start] gap-panel">
        <ArchiveContent />
        <ArchiveDetail />
      </div>
      <div id="ba-settings" hidden />
    </div>
  );
}
