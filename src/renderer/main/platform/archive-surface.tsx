import { Input } from '../../shared/ui/input';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { Button } from '../../shared/ui/button';
import { Search } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { archivePresentation, ArchiveContent, ArchiveDetail, ArchiveNavigation } from '../character-archive-view';
import { useArchiveTranslation } from '../../shared/archive-text';

window.renderCharacterArchive = archivePresentation;

// The same scoped browser is used in role notebooks and this management surface.
export function ArchiveSurface({ target, active, navigate, notify }: any) {
  const { t } = useArchiveTranslation();
  const host = useRef<HTMLDivElement>(null),
    callbacks = useRef({ navigate, notify });
  callbacks.current = { navigate, notify };
  useEffect(() => {
    if (!active || !target || !host.current) return;
    const identity = { characterId: target.characterId, version: target.version };
    const panel = window.CharacterArchivePanel.create({
      root: host.current,
      api: {
        platformManaged: true,
        archive: (command: string, id: string, options: any) =>
          window.platform.archive(command, { ...identity, id, ...options }),
        archiveOpen: (id: string, action: string, options: any) =>
          window.platform.archive(action, { ...identity, id, ...options }),
        openManagement: (next: any) => callbacks.current.navigate('role', { ...identity, section: next.section }),
        openGraph: () => callbacks.current.navigate('graph', { ...identity }),
      },
    });
    panel.init({ toast: (...args: any[]) => callbacks.current.notify(...args), tab: () => {} });
    panel.activate(true);
    return () => panel.dispose();
  }, [active, target?.characterId, target?.version]);
  return (
    <div
      ref={host}
      aria-busy="true"
      className="character-archive-surface grid gap-(--panel-gap) leading-[1.7] text-foreground"
      key={target?.characterId + '|' + target?.version + '|' + active}
    >
      <PageSkeleton layout="article" label={t(($) => $['archive-loading-local-archive'])} />
      <header className="ba-header platform-surface archive-heading [column-gap:var(--panel-gap)] [row-gap:var(--control-gap)] [margin:0] p-(--panel-padding) min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground flex justify-between gap-[18px] mb-[18px] items-center">
        <div>
          <h2 data-archive-title />
          <p className="ba-kicker text-[10px] tracking-[2px] text-primary" />
        </div>
        <Button type="button" size="sm" variant="outline" data-bunji-target="settings">
          {t(($) => $['archive-adjust-relationship'])}
        </Button>
      </header>
      <section
        className="platform-surface archive-premise gap-x-(--panel-gap) gap-y-(--control-gap) px-(--panel-padding) py-2.5 min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground"
        aria-labelledby="archive-premise-title"
      >
        <h3 id="archive-premise-title">{t(($) => $['archive-default-relationship-settings'])}</h3>
        <p id="ba-premise-text" className="select-text" />
      </section>
      <div className="platform-surface archive-tools gap-(--control-gap) px-(--panel-padding) py-2.5 min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground">
        <div className="platform-search relative min-w-0 flex-[1_1_205px]">
          <Search aria-hidden="true" />
          <Input
            id="ba-search"
            type="search"
            aria-label={t(($) => $['archive-search-label'])}
            maxLength={100}
            placeholder={t(($) => $['archive-search-placeholder'])}
          />
        </div>
        <ArchiveNavigation />
      </div>
      <p id="ba-status" className="help m-0 text-xs empty:hidden" role="status" />
      <div
        id="ba-browser"
        className="ba-workspace grid grid-cols-[minmax(0,1fr)] [align-items:start] gap-(--panel-gap)"
      >
        <ArchiveContent />
        <ArchiveDetail />
      </div>
      <div id="ba-settings" hidden />
    </div>
  );
}
