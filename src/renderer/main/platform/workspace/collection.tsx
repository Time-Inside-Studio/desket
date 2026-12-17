import React, { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../../shared/ui/badge';
import { PageSkeleton } from '../../../shared/ui/skeleton';
import { command } from '../api';
import { CollectionScene } from '../scene';
import { ThemeScope } from '../theme';

interface CollectionResult {
  requestKey: string;
  warning?: string;
  theme: { scene?: unknown } | null;
  layers?: unknown;
}

interface CollectionProps {
  key?: string;
  group: { id: string; name: string };
  rows: { characterId: string }[][];
  selection: (versions: { characterId: string }[]) => string;
  renderCards: (rows: { characterId: string }[][]) => React.ReactNode;
  launch: (characterId: string, version?: string, actionKey?: string) => Promise<unknown>;
  notify: (message: string, error?: boolean) => void;
  busy: boolean;
  revision: number;
}

const collectionThemes = new Map<string, CollectionResult>();

export function Collection({ group, rows, selection, renderCards, launch, notify, busy, revision }: CollectionProps) {
  const { t } = useTranslation();
  const roleSelection = JSON.stringify(rows.slice(0, 24).map((versions) => ({
    characterId: versions[0].characterId,
    version: selection(versions),
  })));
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
    return () => { live = false; };
  }, [group.id, roleSelection, requestKey]);
  const current = result;
  if (!current) return <PageSkeleton layout="cards" label={group.name} />;
  const theme = current === brokenScene ? null : current.theme;
  return (
    <ThemeScope theme={theme} className="collection-panel mb-[30px]" data-collection-id={group.id}>
      {current?.warning && (
        <p className="theme-warning mb-[16px] rounded-[6px] border border-[color-mix(in_srgb,var(--warning)_24%,var(--border))]! bg-(--warning-soft) px-[14px] py-[10px] text-[12px] text-[color:var(--warning)]" role="status">
          {current.warning}
        </p>
      )}
      <div className="collection-heading flex justify-between items-center mb-[15px]">
        <h2>{group.name}</h2>
        <Badge variant="outline">{t(($) => $['core-platform-installed-count'], { count: rows.length })}</Badge>
      </div>
      {theme?.scene && (
        <CollectionScene key={current.requestKey} layers={current.layers} onLaunch={launch}
          busy={busy || current.requestKey !== requestKey} onResourceError={() => {
            setBrokenScene(current);
            notify(t(($) => $['platform-extra-theme-failed']), true);
          }} />
      )}
      <div className="character-grid grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-[16px]">{renderCards(rows)}</div>
    </ThemeScope>
  );
}
