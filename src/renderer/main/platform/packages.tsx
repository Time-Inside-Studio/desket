import { NativeSelect } from '../../shared/ui/native-select';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { packageCommand as call } from './api';
import {
  packageTypes,
  packageStates,
  packagePluginErrors,
  translateKnown,
} from '../../shared/dynamic-selectors';
import { registerPackageUIResources, packageUIResources } from '../../shared/locales/package-ui';
import { registerPackageDiagnosticsResources } from '../../shared/locales/package-diagnostics';
import { registerPackageMaintenanceResources } from '../../shared/locales/package-maintenance';
import { registerPackageAuthorResources } from '../../shared/locales/package-author';
import { registerPackageSecurityResources } from '../../shared/locales/package-security';
import { registerPackageInventoryResources } from '../../shared/locales/package-inventory';
import { Button } from '../../shared/ui/button';
import { ActionRow, PageToolbar } from '../../shared/ui/page-layout';
import { Input } from '../../shared/ui/input';
import { Badge } from '../../shared/ui/badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../shared/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../shared/ui/dialog';
import { RecordViewToggle, type RecordView } from './record-view';
import { SegmentedControl } from '../../shared/ui/segmented-control';
import { PageSkeleton, Skeleton } from '../../shared/ui/skeleton';
import { ExternalLink } from 'lucide-react';
import { useEditorText } from './character-editor-translation';
import { DiagnosticsDialog, usePackageDiagnostics } from './package-management/diagnostics';
import { dependencyOrder, isActive, packageKey, usePackageInventory } from './package-management/inventory';
import { GrantDialog, usePackageGrant } from './package-management/permissions';
import { OwnerConfirmation, useOwnerConfirmation } from './package-management/owner';
import { PluginBackupExport, PluginBackupPending } from './package-management/backup';
import { Author } from './package-management/author';
registerPackageUIResources();
registerPackageDiagnosticsResources();
registerPackageMaintenanceResources();
registerPackageAuthorResources();
registerPackageSecurityResources();
registerPackageInventoryResources();
const defaults = (
  selectors: Record<string, (catalog: Record<string, string>) => string>,
  catalog: Record<string, string>,
) => Object.fromEntries(Object.entries(selectors).map(([id, selector]) => [id, selector(catalog)]));
const { 'engine-update': _retired, ...types } = defaults(packageTypes, packageUIResources['zh-CN']);
const states = defaults(packageStates, packageUIResources['zh-CN']);

export default function Packages({
  notify,
  onImport,
  onDefaultVersion,
  recordView,
  onRecordViewChange,
  characterName,
  openAllDiagnostics,
}: {
  notify: (text: string, error?: boolean) => void;
  onImport: (origin: HTMLElement) => void;
  onDefaultVersion?: (id: string, version: string) => void;
  recordView: RecordView;
  onRecordViewChange: (view: RecordView) => void;
  characterName: (manifest: any) => string;
  openAllDiagnostics?: () => void;
}) {
  const { t } = useTranslation();
  const editor = useEditorText();
  const { view, busy, loadError, act } = usePackageInventory<any>(notify);
  const [filter, setFilter] = useState(''),
    [query, setQuery] = useState(''),
    [tab, setTab] = useState('installed'),
    [publisher, setPublisher] = useState<any>(null),
    [versions, setVersions] = useState<Record<string, string>>({}),
    [selected, setSelected] = useState<string[]>([]),
    [details, setDetails] = useState<{ hash: string; text: string } | null>(null),
    [confirm, setConfirm] = useState<any[] | null>(null);
  const diagnostics = usePackageDiagnostics(notify);
  const grant = usePackageGrant();
  const [gc, setGc] = useState<any>(null),
    [snapshot, setSnapshot] = useState<any>(null),
    [pluginSettings, setPluginSettings] = useState<any>(null);
  const owner = useOwnerConfirmation();
  const change = (command: string, r: any) =>
    act(async () => {
      await call(command, { hash: r.contentHash, generation: view.generation });
      if (command === 'activate' && r.manifest.packageType === 'character') {
        onDefaultVersion?.(r.manifest.packageId, r.manifest.version);
      }
      notify(
        command === 'verify'
            ? t(($) => $['package-ui-checked'])
            : t(($) => $['package-ui-updated']),
      );
    });
  const grouped = Map.groupBy<string, any>(view?.records || [], packageKey);
  const rows = [...grouped.values()].map((records) =>
    records.find((record) => record.contentHash === versions[packageKey(record)]) ||
    records.find(isActive) || records.at(-1),
  ).filter(
    (r: any) =>
      (!filter || r.manifest.packageType === filter) &&
      (!query ||
        (
          (r.manifest.packageType === 'character' ? characterName(r.manifest) : r.manifest.name) +
          ' ' +
          r.manifest.packageId
        )
          .toLowerCase()
          .includes(query.trim().toLowerCase())),
  );
  const checked = rows.filter((record) => selected.includes(record.contentHash));
  const enabled = checked.filter(isActive);
  const disabled = checked.filter((record) => !isActive(record));
  const batch = (command: 'activate' | 'deactivate' | 'uninstall', records: any[]) =>
    act(async () => {
      setConfirm(null);
      const ordered = dependencyOrder(records);
      if (command !== 'activate') ordered.reverse();
      let generation = view.generation;
      const failed: string[] = [];
      for (const record of ordered) {
        const hash = record.contentHash;
        try {
          const result = await call(command, { hash, generation });
          generation = result.generation;
          if (command === 'activate' && record.manifest.packageType === 'character') {
            onDefaultVersion?.(record.manifest.packageId, record.manifest.version);
          }
          if (command === 'uninstall') setSelected((previous) => previous.filter((item) => item !== hash));
        } catch (error) {
          failed.push(`${record.manifest.name} ${record.manifest.version}: ${(error as Error).message}`);
        }
      }
      if (failed.length) notify(failed.join('\n'), true);
      else notify(t(($) => $['package-ui-updated']));
    });
  return (
    <div className="package-manager grid gap-panel" id="package-manager">
      <PageToolbar className="package-toolbar justify-start">
        <Button id="packages-import" disabled={busy || view?.readOnly} onClick={(event) => onImport(event.currentTarget)}>
          {t(($) => $['package-ui-import-file'])}
        </Button>
        <Button variant="outline" onClick={diagnostics.open}>
          {t(($) => $['package-ui-log'])}
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            act(async () => {
              const r = await call('deliver');
              if (!r.cancelled) notify(t(($) => $['package-ui-delivered']));
            })
          }
        >
          {t(($) => $['package-ui-deliver'])}
        </Button>
      </PageToolbar>
      <SegmentedControl value={tab} role="group" aria-label={t(($) => $['package-ui-category'])}>
        {[
          ['installed', t(($) => $['package-ui-installed'])],
          ['author', t(($) => $['package-ui-author'])],
          ['trust', t(($) => $['package-ui-trust'])],
          ['maintenance', t(($) => $['package-ui-maintenance'])],
        ].map(([id, title]) => (
          <Button key={id} size="sm" variant="ghost" aria-pressed={tab === id} onClick={() => setTab(id)}>
            {title}
          </Button>
        ))}
      </SegmentedControl>
      <div key={tab} className="platform-enter grid min-w-0 gap-panel">
        {view?.readOnly && <p role="alert">{t(($) => $['package-ui-readonly'], { error: view.error })}</p>}
        {tab === 'installed' && (
          <>
            {(view?.plugin?.errors || []).map((error: any) => (
              <p role="alert" key={error.id || error.reason}>
                {t(($) => $['package-diagnostics-latest-error'], {
                  id: error.id || t(($) => $['package-diagnostics-plugin-host']),
                  error: translateKnown(
                    t,
                    packagePluginErrors,
                    error.reason,
                    t(($) => $['package-diagnostics-plugin-failure'], { reason: error.reason }),
                  ),
                })}
              </p>
            ))}
          </>
        )}
        {tab === 'maintenance' && <PluginBackupExport view={view} act={act} busy={busy} notify={notify} />}
        {tab === 'maintenance' && <PluginBackupPending act={act} busy={busy} notify={notify} />}
        {tab === 'maintenance' && (
          <Card>
            <CardHeader>
              <CardTitle>{t(($) => $['package-security-owner-title'])}</CardTitle>
              <CardDescription>{t(($) => $['package-security-owner-help'])}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    const r = await call('plugin-owner-preview');
                    if (!r.cancelled) {
                      owner.setAcknowledged(false);
                      owner.setPlan(r);
                    }
                  })
                }
              >
                {t(($) => $['package-security-owner-select'])}
              </Button>
            </CardContent>
          </Card>
        )}
        {tab === 'author' && <>
          <Button className="mb-4" disabled={busy} onClick={() => void act(() => call('open-character-editor', { title: editor.title }))}>
            <ExternalLink />{editor.title}
          </Button>
          <Author act={act} busy={busy} notify={notify} types={types} />
        </>}
        {tab === 'maintenance' && (
          <>
            <Card>
              <CardHeader>
                <CardTitle>{t(($) => $['package-inventory-snapshot-title'])}</CardTitle>
                <CardDescription>{t(($) => $['package-inventory-snapshot-help'])}</CardDescription>
              </CardHeader>
              <CardContent>
                <ActionRow>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      act(async () => {
                        const r = await call('snapshot-export');
                        if (!r.cancelled) notify(t(($) => $['package-inventory-snapshot-exported']));
                      })
                    }
                  >
                    {t(($) => $['package-inventory-export'])}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      act(async () => {
                        const r = await call('snapshot-preview');
                        if (!r.cancelled) setSnapshot(r);
                      })
                    }
                  >
                    {t(($) => $['package-inventory-preview-restore'])}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => act(async () => setGc(await call('gc-preview', { generation: view.generation })))}
                  >
                    {t(($) => $['package-inventory-preview-gc'])}
                  </Button>
                </ActionRow>
                {snapshot && (
                  <div>
                    <p>
                      {t(($) => $['package-inventory-summary'], {
                        missing: snapshot.missing.length,
                        actions: snapshot.actions.length,
                      })}
                    </p>
                    {snapshot.missing.map((r: any) => (
                      <p key={r.contentHash}>
                        {t(($) => $['package-inventory-import'], { id: r.packageId, version: r.version })}
                      </p>
                    ))}
                    {snapshot.actions.map((r: any) => (
                      <ActionRow key={r.hash}>
                        <span>
                          {r.packageId}
                          {r.requiresAuthorization
                            ? ' · ' + t(($) => $['package-inventory-needs-authorization-status'])
                            : r.requiresRestart
                              ? ' · ' + t(($) => $['package-inventory-needs-updater'])
                              : ''}
                        </span>
                        <Button
                          disabled={busy || r.requiresRestart}
                          onClick={() =>
                            act(async () => {
                              await call('activate', { hash: r.hash, generation: view.generation });
                              setSnapshot(null);
                              notify(t(($) => $['package-inventory-enabled']));
                            })
                          }
                        >
                          {t(($) => $['package-inventory-restore'])}
                        </Button>
                      </ActionRow>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
        {tab === 'installed' && (
          <>
            <PageToolbar className="package-filters" summary={view
              ? t(($) => $['package-ui-count'], { count: rows.length, total: grouped.size })
              : loadError || <Skeleton label={t(($) => $['package-ui-loading'])} />}>
              <NativeSelect
                aria-label={t(($) => $['package-ui-filter'])}
                value={filter}
                onChange={(e) => { setFilter(e.target.value); setSelected([]); }}
              >
                <option value="">{t(($) => $['package-ui-all-types'])}</option>
                {Object.entries(types).map(([id, title]) => (
                  <option key={id} value={id}>
                    {translateKnown(t, packageTypes, id, title)}
                  </option>
                ))}
              </NativeSelect>
              <Input
                aria-label={t(($) => $['package-ui-search-label'])}
                placeholder={t(($) => $['package-ui-search'])}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setSelected([]); }}
              />
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(async () => {})}>
                {t(($) => $['package-ui-refresh'])}
              </Button>
              <RecordViewToggle value={recordView} onChange={onRecordViewChange} controls="installed-package-items" />
            </PageToolbar>
            {!!rows.length && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="mr-auto flex items-center gap-2">
                  <input type="checkbox" disabled={busy} checked={checked.length === rows.length}
                    ref={(element) => { if (element) element.indeterminate = !!checked.length && checked.length < rows.length; }}
                    onChange={(event) => setSelected(event.target.checked ? rows.map((record) => record.contentHash) : [])} />
                  {t(($) => $['package-ui-select-all'])} · {checked.length}
                </label>
                <Button size="sm" variant="outline" disabled={busy || !disabled.length || disabled.some((record) => record.inUse.length)}
                  onClick={() => batch('activate', disabled)}>{t(($) => $['package-ui-enable-selected'])}</Button>
                <Button size="sm" variant="outline" disabled={busy || !enabled.length || enabled.some((record) => record.inUse.length)}
                  onClick={() => batch('deactivate', enabled)}>{t(($) => $['package-ui-disable'])}</Button>
                <Button size="sm" variant="outline" disabled={busy || !checked.length || !!enabled.length || checked.some((record) => record.inUse.length)}
                  onClick={() => setConfirm(checked)}>{t(($) => $['package-ui-uninstall'])}</Button>
              </div>
            )}
            <div id="installed-package-items" className="record-collection package-records" data-view={recordView}>
              {!view ? (
                !loadError && <PageSkeleton layout={recordView === 'cards' ? 'cards' : 'records'} label={t(($) => $['package-ui-loading'])} />
              ) : !rows.length ? (
                <div className="empty-state col-span-full flex flex-col items-center gap-control rounded-panel border border-border bg-card p-wide text-center text-muted-foreground">
                  <h3>{view.records.length ? t(($) => $['package-ui-no-match']) : t(($) => $['package-ui-empty'])}</h3>
                  {view.records.length > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setFilter('');
                        setQuery('');
                      }}
                    >
                      {t(($) => $['core-common-clear-filter'])}
                    </Button>
                  )}
                </div>
              ) : (
                rows.map((r: any) => {
                  const m = r.manifest,
                    active = isActive(r),
                    key = packageKey(r),
                    available = grouped.get(key)!,
                    runtime = view.plugin.runtime.find((v: any) => v.contentHash === r.contentHash);
                  return (
                    <Card
                      key={key}
                      className="package-record"
                      data-package-id={m.packageId}
                      data-package-version={m.version}
                    >
                      <CardHeader>
                        <div className="platform-record-title flex min-w-0 flex-wrap items-center gap-(--control-gap)">
                          <input type="checkbox" aria-label={`${m.name} ${m.version}`} disabled={busy}
                            checked={selected.includes(r.contentHash)}
                            onChange={(event) => setSelected(event.target.checked
                              ? [...selected, r.contentHash] : selected.filter((hash) => hash !== r.contentHash))} />
                          <CardTitle>{m.packageType === 'character' ? characterName(m) : m.name}</CardTitle>
                          {available.length > 1 && (
                            <NativeSelect className="h-8 text-xs" disabled={busy} value={r.contentHash}
                              aria-label={t(($) => $['core-platform-resource-version'], { name: m.name })}
                              onChange={(event) => {
                                setVersions({ ...versions, [key]: event.target.value });
                                setSelected(selected.filter((hash) => hash !== r.contentHash));
                              }}>
                              {available.map((record) => (
                                <option key={record.contentHash} value={record.contentHash}>
                                  {record.manifest.version}{isActive(record) ? ` · ${t(($) => $['package-ui-state-active'])}` : ''}
                                </option>
                              ))}
                            </NativeSelect>
                          )}
                          <Badge variant="outline">
                            {translateKnown(t, packageTypes, m.packageType, types[m.packageType] || m.packageType)}
                          </Badge>
                          <Badge variant={active ? 'success' : 'secondary'}>
                            {translateKnown(t, packageStates, r.activation, states[r.activation] || r.activation)}
                          </Badge>
                        </div>
                        <CardDescription>
                          {m.packageId} · {available.length === 1 && `${m.version} · `}{m.publisherId}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="package-record-body">
                        <p className="package-record-meta text-[12px] text-muted-foreground [overflow-wrap:anywhere]">
                          {translateKnown(t, packageStates, r.availability, states[r.availability] || r.availability)} ·{' '}
                          {r.trust.status === 'trusted'
                            ? t(($) => $['package-ui-signed'])
                            : t(($) => $['package-ui-unsigned'])}
                          {r.inUse.length
                            ? ' · ' +
                              t(($) => $['package-ui-in-use'], {
                                names: r.inUse.map((u: any) => u.instanceId).join('、'),
                              })
                            : ''}
                        </p>
                        <ActionRow>
                          <Button
                            disabled={busy || active || r.inUse.length > 0}
                            onClick={() => change('activate', r)}
                          >
                            {m.packageType === 'character'
                              ? t(($) => $['package-ui-default'])
                              : t(($) => $['package-ui-enable'])}
                          </Button>
                          <Button
                            variant="outline"
                            disabled={busy || !active || r.inUse.length > 0}
                            onClick={() => change('deactivate', r)}
                          >
                            {t(($) => $['package-ui-disable'])}
                          </Button>
                          <Button
                            variant="outline"
                            disabled={busy || active || r.inUse.length > 0}
                            onClick={() => setConfirm([r])}
                          >
                            {t(($) => $['package-ui-uninstall'])}
                          </Button>
                          {m.packageType === 'function-plugin' && (
                            <>
                              <Button
                                variant="outline"
                                disabled={busy}
                                onClick={() => {
                                      grant.open(r);
                                }}
                              >
                                {t(($) => $['package-ui-review-permissions'])}
                              </Button>
                              <Button variant="outline" disabled={busy} onClick={() => change('revoke', r)}>
                                {t(($) => $['package-ui-revoke-permissions'])}
                              </Button>
                              {(runtime?.settings || []).map((c: any) => (
                                <Button
                                  key={c.id}
                                  variant="outline"
                                  disabled={busy || r.activation !== 'running'}
                                  onClick={() =>
                                    act(async () => {
                                      const draft = await call('plugin-settings-read', {
                                        hash: r.contentHash,
                                        id: c.id,
                                      });
                                      setPluginSettings({ ...draft, hash: r.contentHash, title: c.title });
                                    })
                                  }
                                >
                                  {t(($) => $['package-ui-plugin-setting'], { title: c.title })}
                                </Button>
                              ))}
                              {[...(runtime?.commands || []), ...(runtime?.menus || [])].map((c: any) => (
                                <Button
                                  key={c.id}
                                  disabled={busy || r.activation !== 'running'}
                                  onClick={() =>
                                    act(async () => {
                                      const result = await call('plugin-command', {
                                        hash: r.contentHash,
                                        command: c.id,
                                      });
                                      notify(typeof result === 'string' ? result : JSON.stringify(result));
                                    })
                                  }
                                >
                                  {c.kind === 'menu'
                                    ? t(($) => $['package-ui-plugin-menu'], { title: c.title || c.id })
                                    : c.title || c.id}
                                </Button>
                              ))}
                            </>
                          )}
                          <Button variant="outline" disabled={busy} onClick={() => change('verify', r)}>
                            {t(($) => $['package-ui-verify'])}
                          </Button>
                        </ActionRow>
                        {r.diagnostic && (
                          <p role="alert">{t(($) => $['package-ui-diagnostic'], { code: r.diagnostic.code })}</p>
                        )}
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(async () => {
                          setDetails(await call('package-details', { hash: r.contentHash }));
                        })}>{t(($) => $['package-ui-dependencies'])}</Button>
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </div>
          </>
        )}
        {tab === 'trust' && (
          <Card>
            <CardHeader>
              <CardTitle>{t(($) => $['package-security-publisher-title'])}</CardTitle>
              <CardDescription>{t(($) => $['package-security-publisher-help'])}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    const r = await call('publisher-preview');
                    if (!r.cancelled) setPublisher(r);
                  })
                }
              >
                {t(($) => $['package-security-import-key'])}
              </Button>
              {view?.plugin.publishers.map((p: any) => (
                <ActionRow key={p.keyId}>
                  <span>
                    {p.publisherId} · {p.keyId}
                    {p.revoked ? ` · ${t(($) => $['package-security-revoked'])}` : ''}
                  </span>
                  <Button
                    variant="outline"
                    disabled={busy || p.revoked}
                    onClick={() =>
                      act(async () => {
                        const ok = await window.platform.settings('confirm', {
                          message: t(($) => $['package-security-revoke-confirm']),
                        });
                        if (ok.approved) await call('publisher-revoke', { keyId: p.keyId });
                      })
                    }
                  >
                    {t(($) => $['package-security-revoke'])}
                  </Button>
                </ActionRow>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
      <DiagnosticsDialog {...diagnostics} openAll={openAllDiagnostics} />
      <OwnerConfirmation state={owner} busy={busy} act={act} notify={notify} />
      <GrantDialog state={grant} view={view} busy={busy} act={act} notify={notify} />
      <Dialog
        open={!!pluginSettings}
        onOpenChange={(v) => {
          if (!v && !busy) setPluginSettings(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pluginSettings?.title}</DialogTitle>
            <DialogDescription>{t(($) => $['package-security-settings-help'])}</DialogDescription>
          </DialogHeader>
          {pluginSettings?.invalidKeys?.length > 0 && (
            <p role="alert">{t(($) => $['package-security-invalid-settings'])}</p>
          )}
          {pluginSettings?.fields.map((field: any) => (
            <label className="setting-field flex flex-col gap-[8px] min-w-0 m-[12px_0] text-[12px]" key={field.key}>
              {field.title}
              {field.type === 'boolean' ? (
                <Input
                  type="checkbox"
                  checked={pluginSettings.values[field.key]}
                  onChange={(e) =>
                    setPluginSettings((d: any) => ({ ...d, values: { ...d.values, [field.key]: e.target.checked } }))
                  }
                />
              ) : (
                <Input
                  type={field.type === 'integer' ? 'number' : 'text'}
                  maxLength={field.type === 'string' ? 200 : undefined}
                  value={pluginSettings.values[field.key]}
                  onChange={(e) => {
                    const value = e.target.value;
                    setPluginSettings((d: any) => ({ ...d, values: { ...d.values, [field.key]: value } }));
                  }}
                />
              )}
            </label>
          ))}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setPluginSettings(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const values = { ...pluginSettings.values };
                  for (const field of pluginSettings.fields)
                    if (field.type === 'integer') {
                      if (String(values[field.key]).trim() === '') throw Error(t(($) => $['package-security-integer']));
                      values[field.key] = Number(values[field.key]);
                    }
                  await call('plugin-settings-save', {
                    hash: pluginSettings.hash,
                    id: pluginSettings.id,
                    revision: pluginSettings.revision,
                    values,
                  });
                  setPluginSettings(null);
                  notify(t(($) => $['package-security-settings-saved']));
                })
              }
            >
              {t(($) => $['package-security-settings-save'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!publisher}
        onOpenChange={(v) => {
          if (!v && !busy) setPublisher(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-security-trust-title'])}</DialogTitle>
            <DialogDescription>{t(($) => $['package-security-trust-help'])}</DialogDescription>
          </DialogHeader>
          <p>
            {publisher?.publisherId} · {publisher?.keyId}
          </p>
          <code className="package-fingerprint select-text [overflow-wrap:anywhere] whitespace-normal">
            {publisher?.fingerprint}
          </code>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setPublisher(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await call('publisher-trust', { token: publisher.token });
                  setPublisher(null);
                  notify(t(($) => $['package-security-trusted']));
                })
              }
            >
              {t(($) => $['package-security-confirm-trust'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!details} onOpenChange={(open) => { if (!open) setDetails(null); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-ui-dependencies'])}</DialogTitle>
            <DialogDescription className="break-all font-mono text-xs">{details?.hash}</DialogDescription>
          </DialogHeader>
          <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs select-text">{details?.text}</pre>
          <DialogFooter>
            <Button disabled={busy} onClick={() => act(async () => {
              await call('copy-package-details', details);
              notify(t(($) => $['package-ui-copied']));
            })}>{t(($) => $['package-ui-copy'])}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!confirm}
        onOpenChange={(v) => {
          if (!v && !busy) setConfirm(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t(($) => $['package-security-remove-title'], {
                action: t(($) => $['package-ui-uninstall']),
                name: confirm?.length === 1 ? confirm[0].manifest.name : `${confirm?.length ?? 0}`,
              })}
            </DialogTitle>
            <DialogDescription>{t(($) => $['package-security-remove-package'])}</DialogDescription>
          </DialogHeader>
          <ul className="max-h-[40vh] divide-y divide-border overflow-auto text-sm">
            {confirm?.map(({ manifest, contentHash }) => (
              <li key={contentHash} className="flex justify-between gap-4 py-2">
                <span className="break-all">{manifest.packageType === 'character' ? characterName(manifest) : manifest.name}</span>
                <span className="text-muted-foreground">{manifest.version}</span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy}
              onClick={() => confirm && batch('uninstall', confirm)}
            >
              {t(($) => $['package-security-confirm-remove'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!gc}
        onOpenChange={(v) => {
          if (!v && !busy) setGc(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-security-gc-title'])}</DialogTitle>
            <DialogDescription>{t(($) => $['package-security-gc-help'])}</DialogDescription>
          </DialogHeader>
          <p>
            {t(($) => $['package-security-gc-count'], {
              count: gc?.items.length || 0,
              size: ((gc?.bytes || 0) / 1048576).toFixed(1),
            })}
          </p>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setGc(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy || !gc?.items.length}
              onClick={() =>
                act(async () => {
                  await call('gc', { token: gc.token });
                  setGc(null);
                  notify(t(($) => $['package-security-gc-done']));
                })
              }
            >
              {t(($) => $['package-security-gc-confirm'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
