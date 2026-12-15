import React, { useEffect, useState } from 'react';
import { settings, command } from './api';
import { useRoleTheme, ThemeScope, ActionButton, ThemeCard } from './theme';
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

registerRoleAssetsResources();

export function RoleAssets({ owner, notify, onImport, onVersion }: any) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<any>(null),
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
  const act = async (fn: any) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy(false);
    }
  };
  if (!state && loadError) return (
    <div role="alert">
      {loadError}
      <Button onClick={() => setRevision((value) => value + 1)}>{t(($) => $['core-common-retry'])}</Button>
    </div>
  );
  if (!state) return <PageSkeleton layout="cards" label={t(($) => $['role-assets-loading'])} />;
  const { view, library } = state;
  if (view.disabled) return <p className="muted">{t(($) => $['role-assets-disabled'])}</p>;
  const ownerItem = library.items.find(
    (item: any) => item.characterId === owner.characterId && item.version === owner.version,
  );
  const ownerName = localizedRoleName(ownerItem || owner, i18n.language);
  const group = view.roles.find((r: any) => r.characterId === owner.characterId)?.groupId;
  const assets = view.items
    .filter((a: any) => (a.scope === 'role' ? a.characterId === owner.characterId : a.groupId === group))
    .filter(
      (a: any) =>
        filter === 'all' ||
        (filter === 'shared'
          ? a.scope === 'group'
          : filter === 'role'
            ? a.scope === 'role' && a.kind === 'role'
            : filter === 'extension'
              ? a.kind === 'extension'
              : a.scope === 'role' && ['image', 'music', 'mixed'].includes(a.kind)),
    );
  return (
    <ThemeScope theme={theme} className="personal-assets mt-[12px]">
      {warning && (
        <p
          role="status"
          className="theme-warning mb-[16px] rounded-[6px] border border-[color-mix(in_srgb,var(--warning)_24%,var(--border))]! bg-(--warning-soft) px-[14px] py-[10px] text-[12px] text-[color:var(--warning)]"
        >
          {warning}
        </p>
      )}
      <div className="asset-heading">
        <h3>{t(($) => $['role-assets-title'], { name: ownerName })}</h3>
        <p>{t(($) => $['role-assets-intro'])}</p>
      </div>
      <div className="asset-version-strip flex items-center flex-wrap gap-[8px] text-[11px] text-muted-foreground m-[20px_0]">
        <span>{t(($) => $['role-assets-version'])}</span>
        <NativeSelect aria-label={t(($) => $['role-assets-version'])} disabled={busy} value={owner.version}
          onChange={(event) => onVersion(event.target.value)}>
          {library.items.filter((row: any) => row.characterId === owner.characterId).map((row: any) => (
            <option key={row.version} value={row.version}>
              {row.packageVersion}{row.builtin ? ' · ' + t(($) => $['role-assets-bundled']) : ''}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList asChild className="!h-auto justify-start" aria-label={t(($) => $['role-assets-categories'])}>
          <SegmentedControl value={filter}>
            {[
              ['all', 'all'],
              ['role', 'role'],
              ['extension', 'extension'],
              ['media', 'media'],
              ['shared', 'shared'],
            ].map(([id, key]) => (
              <TabsTrigger key={id} value={id} className="h-8 flex-none px-3">
                {translateKnown(t, roleAssetsMessages, key, key)}
              </TabsTrigger>
            ))}
          </SegmentedControl>
        </TabsList>
      </Tabs>
      <div
        key={filter}
        className="asset-grid platform-enter my-[20px] grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-[16px]"
      >
        {assets.map((a: any) => {
          const extension = library.extensions.find((e: any) => 'extension:' + e.packageId === a.id && e.current);
          return (
            <ThemeCard key={a.id} data-asset-id={a.id}>
              <CardHeader>
                <Badge variant={a.scope === 'group' ? 'secondary' : 'outline'}>
                  {t(a.scope === 'group' ? ($) => $['role-assets-shared'] : ($) => $['role-assets-role-only'])}
                </Badge>
                <CardTitle>{a.name}</CardTitle>
                <CardDescription>
                  {a.kind === 'extension'
                    ? t(($) => $['role-assets-extension-version'], { version: a.version })
                    : t(($) => $['role-assets-count'], {
                        type: translateKnown(
                          t,
                          roleAssetsMessages,
                          a.kind === 'music'
                            ? 'music'
                            : a.kind === 'image'
                              ? 'image'
                              : a.kind === 'mixed'
                                ? 'mixed'
                                : 'characterMedia',
                          a.kind,
                        ),
                        count: a.count,
                      })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="muted small text-[12px]">
                  {t(a.builtin ? ($) => $['role-assets-included'] : ($) => $['role-assets-imported'])}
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
                        setRevision((r) => r + 1);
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
                {a.files?.length > 0 && (
                  <Collapsible label={t(($) => $['role-assets-files'], { count: a.files.length })}>
                    {a.files.map((f: any) => (
                      <p key={f.path}>{f.path}</p>
                    ))}
                  </Collapsible>
                )}
              </CardContent>
            </ThemeCard>
          );
        })}
        {!assets.length && (
          <div className="empty-state text-center col-span-full rounded-[9px] border border-border bg-card p-[35px] text-muted-foreground flex flex-col items-center gap-[9px]">
            {t(($) => $['role-assets-empty'])}
          </div>
        )}
      </div>
      <ActionButton variant="outline" disabled={busy} onClick={onImport}>
        {t(($) => $['core-platform-import-resources'])} · .petpkg
      </ActionButton>
    </ThemeScope>
  );
}
