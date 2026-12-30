import React, { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { Badge } from '../../../shared/ui/badge';
import { PageSkeleton } from '../../../shared/ui/skeleton';
import { command } from '../api';
import { CollectionScene } from '../scene';
import { ThemeScope, ThemeWarning, type PlatformTheme } from '../theme';
import type { LibraryItem } from './library-model';

interface CollectionResult {
  requestKey: string;
  warning?: string;
  theme: PlatformTheme | null;
  layers?: unknown;
}

interface CollectionProps {
  key?: string;
  group: { id: string; name: string };
  openGraph?: (id: string, version: string) => void;
  rows: LibraryItem[][];
  selection: (versions: LibraryItem[]) => string;
  renderCards: (rows: LibraryItem[][]) => React.ReactNode;
  launch: (characterId: string, version?: string, actionKey?: string) => Promise<unknown>;
  notify: (message: string, error?: boolean) => void;
  busy: boolean;
  revision: number;
}

const collectionThemes = new Map<string, CollectionResult>();

export function Collection({
  group,
  openGraph,
  rows,
  selection,
  renderCards,
  launch,
  notify,
  busy,
  revision,
}: CollectionProps) {
  const { t } = useTranslation();
  const roleSelection = JSON.stringify(
    rows.slice(0, 24).map((versions) => ({
      characterId: versions[0].characterId,
      version: selection(versions),
    })),
  );
  const requestKey = JSON.stringify([group.id, revision, roleSelection]);
  const [result, setResult] = useState<CollectionResult | undefined>(() => collectionThemes.get(requestKey));
  const [brokenScene, setBrokenScene] = useState<CollectionResult | null>(null);
  useLayoutEffect(() => {
    const cached = collectionThemes.get(requestKey);
    if (cached) {
      setResult(cached);
      return;
    }
    let live = true;
    command('collection-theme', { groupId: group.id, roles: JSON.parse(roleSelection) })
      .then((data) => {
        if (!live) return;
        const loaded = { ...data, requestKey };
        if (!data.warning) {
          if (collectionThemes.size >= 4) collectionThemes.delete(collectionThemes.keys().next().value!);
          collectionThemes.set(requestKey, loaded);
        }
        setResult(loaded);
      })
      .catch(() => {
        if (live) setResult({ requestKey, theme: null });
      });
    return () => {
      live = false;
    };
  }, [group.id, roleSelection, requestKey]);
  const member = rows
    .map((versions) => versions.find((item) => item.version === selection(versions)))
    .find((item) => item?.presentation?.collectionId === group.id);
  const current = result;
  if (!current) return <PageSkeleton layout="cards" label={group.name} />;
  const theme = current === brokenScene ? null : current.theme;
  return (
    <ThemeScope theme={theme} className="collection-panel mb-panel" data-collection-id={group.id}>
      <ThemeWarning>{current.warning}</ThemeWarning>
      <div className="collection-heading flex justify-between items-center gap-control mb-row">
        <h2>{group.name}</h2>
        {member && openGraph && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            className="ms-auto"
            onClick={() => openGraph(member.characterId, member.version)}
          >
            {t(($) => $['core-nav-graph'])}
          </Button>
        )}
        <Badge variant="outline">{t(($) => $['core-platform-installed-count'], { count: rows.length })}</Badge>
      </div>
      {theme?.scene && (
        <CollectionScene
          key={current.requestKey}
          layers={current.layers}
          onLaunch={launch}
          busy={busy || current.requestKey !== requestKey}
          onResourceError={() => {
            setBrokenScene(current);
            notify(
              t(($) => $['platform-extra-theme-failed']),
              true,
            );
          }}
        />
      )}
      <div className="character-grid grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-panel">
        {renderCards(rows)}
      </div>
    </ThemeScope>
  );
}
