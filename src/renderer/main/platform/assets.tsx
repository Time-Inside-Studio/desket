import { NativeSelect } from '../../shared/ui/native-select';
import React, { useEffect, useState } from 'react';
import { settings, command } from './api';
import { useRoleTheme, ThemeScope, ActionButton, ThemeCard } from './theme';
import { CardContent, CardHeader, CardTitle, CardDescription } from '../../shared/ui/card';
import { Tabs, TabsList, TabsTrigger } from '../../shared/ui/tabs';
import { Input } from '../../shared/ui/input';
import { Label } from '../../shared/ui/label';
import { Button } from '../../shared/ui/button';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { Badge } from '../../shared/ui/badge';
import { Collapsible } from '../../shared/ui/collapsible';
import { SegmentedControl } from '../../shared/ui/segmented-control';
import { useTranslation } from 'react-i18next';
import { roleAssetsMessages, translateKnown } from '../../shared/dynamic-selectors';
import { localizedRoleName } from '../../shared/i18n';
import { registerRoleAssetsResources } from '../../shared/locales/role-assets';

registerRoleAssetsResources();

export function RoleAssets({ owner, notify, identify }: any) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<any>(null),
    [filter, setFilter] = useState('all'),
    [name, setName] = useState(''),
    [shared, setShared] = useState(false),
    [pending, setPending] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const { theme, warning } = useRoleTheme(owner, revision);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let active = true;
    setLoadError('');
    Promise.all([settings('assets'), command('view')])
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
        {library.items
          .filter((r: any) => r.characterId === owner.characterId)
          .map((r: any) => (
            <Badge key={r.version} variant="outline">
              {r.packageVersion}
              {r.builtin ? ' · ' + t(($) => $['role-assets-bundled']) : ''}
              {r.version === owner.version ? ' · ' + t(($) => $['role-assets-current']) : ''}
            </Badge>
          ))}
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
      <ThemeCard className="asset-import mt-[22px] shadow-none">
        <CardHeader>
          <CardTitle>{t(($) => $['role-assets-add'], { name: ownerName })}</CardTitle>
          <CardDescription>{t(($) => $['role-assets-add-help'])}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="form-grid grid gap-[16px] m-[18px_0] grid-cols-[repeat(2,minmax(0,1fr))]">
            <div>
              <Label htmlFor="asset-name">{t(($) => $['role-assets-name'])}</Label>
              <Input
                id="asset-name"
                name="asset-name"
                maxLength={80}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setPending(null);
                }}
              />
            </div>
            <div>
              <Label htmlFor="asset-binding">{t(($) => $['role-assets-scope'])}</Label>
              <NativeSelect
                id="asset-binding"
                name="asset-binding"
                value={shared ? 'group' : 'role'}
                onChange={(e) => {
                  setShared(e.target.value === 'group');
                  setPending(null);
                }}
              >
                <option value="role">{t(($) => $['role-assets-only-this-role'])}</option>
                <option value="group">{t(($) => $['role-assets-group-shared'])}</option>
              </NativeSelect>
            </div>
          </div>
          <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
            <ActionButton
              variant="outline"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  setPending(null);
                  const preview = await settings('asset-preview', {
                    name,
                    scope: shared ? 'group' : 'role',
                    characterId: owner.characterId,
                    version: owner.version,
                    groupId: group,
                  });
                  if (!preview.cancelled) setPending(preview);
                })
              }
            >
              {t(($) => $['role-assets-choose-preview'])}
            </ActionButton>
            <ActionButton
              disabled={busy || !pending}
              onClick={() =>
                act(async () => {
                  await settings('asset-install', { token: pending.token });
                  setPending(null);
                  setRevision((r) => r + 1);
                  notify(t(($) => $['role-assets-installed']));
                })
              }
            >
              {t(($) => $['role-assets-install'])}
            </ActionButton>
            <ActionButton variant="ghost" onClick={identify}>
              {t(($) => $['role-assets-identify'])}
            </ActionButton>
          </div>
          {pending && (
            <p className="small muted text-[12px]">
              {t(($) => $['role-assets-preview'], {
                name: pending.name,
                count: pending.files,
                scope: shared
                  ? t(($) => $['role-assets-shared'])
                  : t(($) => $['role-assets-specific-to'], { name: ownerName }),
              })}
            </p>
          )}
        </CardContent>
      </ThemeCard>
    </ThemeScope>
  );
}
