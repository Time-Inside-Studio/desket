import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { settings, command } from './api';
import { useRoleTheme, ThemeScope, ActionButton, ThemeCard, ThemeWarning } from './theme';
import { EmptyState } from '../../shared/ui/page-layout';
import { CardContent, CardHeader, CardTitle, CardDescription } from '../../shared/ui/card';
import { Tabs, TabsList, TabsTrigger } from '../../shared/ui/tabs';
import { Button } from '../../shared/ui/button';
import { NativeSelect } from '../../shared/ui/native-select';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { Badge } from '../../shared/ui/badge';
import { Collapsible } from '../../shared/ui/collapsible';
import { SegmentedControl } from '../../shared/ui/segmented-control';
import { useTranslation } from 'react-i18next';
import { roleAssetsMessages, translateKnown } from '../../shared/dynamic-selectors';
import { localizedRoleName } from '../../shared/i18n';
import { registerRoleAssetsResources } from '../../shared/locales/role-assets';
import type { RoleTarget, WorkspaceView } from './workspace/model';

registerRoleAssetsResources();

type AssetItem = {
  id: string;
  name: string;
  kind: 'role' | 'extension' | 'image' | 'music' | 'mixed';
  count: number;
  version?: string;
  builtin: boolean;
  files?: { path: string }[];
} & ({ scope: 'role'; characterId: string } | { scope: 'group'; groupId: string });
type AssetState = {
  view: { disabled?: boolean; roles: { characterId: string; groupId: string }[]; items: AssetItem[] };
  library: Pick<WorkspaceView, 'items' | 'extensions' | 'canStart'>;
};

export function RoleAssets({
  owner,
  notify,
  onImport,
  onVersion,
}: {
  owner: RoleTarget;
  notify: (message: string, error?: boolean) => void;
  onImport: () => void;
  onVersion: (version: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<AssetState | null>(null),
    [filter, setFilter] = useState('all'),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const { theme, warning } = useRoleTheme(owner, revision);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let active = true;
    setLoadError('');
    Promise.all([settings('assets', { characterId: owner.characterId }), command('view')])
      .then(([view, library]) => {
        if (active) setState({ view, library });
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(error.message);
        notify(error.message, true);
      });
    return () => {
      active = false;
    };
  }, [owner.characterId, owner.version, revision]);
  const act = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true);
    } finally {
      setBusy(false);
    }
  };
  if (!state && loadError)
    return (
      <div role="alert">
        {loadError}
        <Button onClick={() => setRevision((value) => value + 1)}>{t(($) => $['core-common-retry'])}</Button>
      </div>
    );
  if (!state) return <PageSkeleton layout="cards" label={t(($) => $['role-assets-loading'])} />;
  const { view, library }: AssetState = state;
  if (view.disabled) return <p className="muted">{t(($) => $['role-assets-disabled'])}</p>;
  const ownerItem = library.items.find(
    (item) => item.characterId === owner.characterId && item.version === owner.version,
  );
  const ownerName = localizedRoleName(ownerItem || owner, i18n.language);
  const group = view.roles.find((role) => role.characterId === owner.characterId)?.groupId;
  const assets = view.items.filter((asset) => {
    if (asset.scope === 'role' ? asset.characterId !== owner.characterId : asset.groupId !== group) return false;
    switch (filter) {
      case 'shared':
        return asset.scope === 'group';
      case 'role':
        return asset.scope === 'role' && asset.kind === 'role';
      case 'extension':
        return asset.kind === 'extension';
      case 'media':
        return asset.scope === 'role' && ['image', 'music', 'mixed'].includes(asset.kind);
      default:
        return true;
    }
  });
  return (
    <ThemeScope
      theme={theme}
      className="personal-assets settings-section-card mt-panel rounded-panel border border-border bg-card p-inset shadow-raised"
    >
      <ThemeWarning>{warning}</ThemeWarning>
      <div className="asset-heading settings-section-heading mb-field">
        <h3 className="flex items-center gap-compact font-semibold tracking-tight">
          <Package className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>{t(($) => $['role-assets-title'], { name: ownerName })}</span>
        </h3>
        <p>{t(($) => $['role-assets-intro'])}</p>
      </div>
      <div className="asset-version-strip my-section flex flex-wrap items-center gap-control text-caption text-muted-foreground">
        <span>{t(($) => $['role-assets-version'])}</span>
        <NativeSelect
          aria-label={t(($) => $['role-assets-version'])}
          disabled={busy}
          value={owner.version}
          onChange={(event) => onVersion(event.target.value)}
        >
          {library.items
            .filter((row) => row.characterId === owner.characterId)
            .map((row) => (
              <option key={row.version} value={row.version}>
                {row.packageVersion}
                {row.builtin ? ' / ' + t(($) => $['role-assets-bundled']) : ''}
              </option>
            ))}
        </NativeSelect>
      </div>
      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList asChild className="!h-auto justify-start" aria-label={t(($) => $['role-assets-categories'])}>
          <SegmentedControl value={filter}>
            {['all', 'role', 'extension', 'media', 'shared'].map((id) => (
              <TabsTrigger key={id} value={id} className="h-8 flex-none px-field">
                {translateKnown(t, roleAssetsMessages, id, id)}
              </TabsTrigger>
            ))}
          </SegmentedControl>
        </TabsList>
      </Tabs>
      <div
        key={filter}
        className="asset-grid platform-enter my-section grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-panel"
      >
        {assets.map((asset) => {
          const extension = library.extensions.find(
            (entry) => 'extension:' + entry.packageId === asset.id && entry.current,
          );
          return (
            <ThemeCard key={asset.id} data-asset-id={asset.id}>
              <CardHeader>
                <Badge variant={asset.scope === 'group' ? 'secondary' : 'outline'}>
                  {t(asset.scope === 'group' ? ($) => $['role-assets-shared'] : ($) => $['role-assets-role-only'])}
                </Badge>
                <CardTitle>{asset.name}</CardTitle>
                <CardDescription>
                  {asset.kind === 'extension'
                    ? t(($) => $['role-assets-extension-version'], { version: asset.version })
                    : t(($) => $['role-assets-count'], {
                        type: translateKnown(
                          t,
                          roleAssetsMessages,
                          asset.kind === 'role' ? 'characterMedia' : asset.kind,
                          asset.kind,
                        ),
                        count: asset.count,
                      })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-caption text-muted-foreground">
                  {t(asset.builtin ? ($) => $['role-assets-included'] : ($) => $['role-assets-imported'])}
                </p>
                {extension && (
                  <ActionButton
                    variant="outline"
                    disabled={busy || !library.canStart}
                    onClick={() =>
                      act(async () => {
                        await settings('extension-toggle', {
                          characterId: owner.characterId,
                          packageId: extension.packageId,
                          enabled: !extension.enabled,
                        });
                        setRevision((previous) => previous + 1);
                        notify(t(($) => $['role-assets-extension-saved']));
                      })
                    }
                  >
                    {t(
                      extension.enabled
                        ? ($) => $['role-assets-disable-extension']
                        : ($) => $['role-assets-enable-extension'],
                    )}
                  </ActionButton>
                )}
                {asset.files?.length > 0 && (
                  <Collapsible label={t(($) => $['role-assets-files'], { count: asset.files.length })}>
                    {asset.files.map((file) => (
                      <p key={file.path}>{file.path}</p>
                    ))}
                  </Collapsible>
                )}
              </CardContent>
            </ThemeCard>
          );
        })}
        {!assets.length && <EmptyState>{t(($) => $['role-assets-empty'])}</EmptyState>}
      </div>
      <ActionButton variant="outline" disabled={busy} onClick={onImport}>
        {t(($) => $['core-platform-import-resources'])} / .petpkg
      </ActionButton>
    </ThemeScope>
  );
}
