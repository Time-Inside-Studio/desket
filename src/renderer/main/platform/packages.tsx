import { NativeSelect } from '../../shared/ui/native-select';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { packageCommand as call } from './api';
import { packageTypes, packageStates, packagePluginErrors, translateKnown } from '../../shared/dynamic-selectors';
import { registerPackageUIResources, packageUIResources } from '../../shared/locales/package-ui';
import { registerPackageDiagnosticsResources } from '../../shared/locales/package-diagnostics';
import { registerPackageMaintenanceResources } from '../../shared/locales/package-maintenance';
import { registerPackageSecurityResources } from '../../shared/locales/package-security';
import { registerPackageInventoryResources } from '../../shared/locales/package-inventory';
import { Button } from '../../shared/ui/button';
import { ActionRow, EmptyState, PageToolbar } from '../../shared/ui/page-layout';
import { Input, SearchInput } from '../../shared/ui/input';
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
import {
  getPackageListSelection,
  packageKey,
  runPackageBatch,
  selectPackageRows,
  usePackageInventory,
  type PackageManifest,
  type PackageRecord,
} from './package-management/inventory';
import { PackageRecordCard } from './package-management/record';
import { PluginSettingsDialog, type PluginDraft } from './package-management/plugin-settings';
import { GrantDialog, usePackageGrant } from './package-management/permissions';
import { OwnerConfirmation, useOwnerConfirmation } from './package-management/owner';
import { PluginBackupExport, PluginBackupPending } from './package-management/backup';
import { Author } from './package-management/author';
registerPackageUIResources();
registerPackageDiagnosticsResources();
registerPackageMaintenanceResources();
registerPackageSecurityResources();
registerPackageInventoryResources();
const defaults = (
  selectors: Record<string, (catalog: Record<string, string>) => string>,
  catalog: Record<string, string>,
) => Object.fromEntries(Object.entries(selectors).map(([id, selector]) => [id, selector(catalog)]));
const { 'engine-update': _retired, ...types } = defaults(packageTypes, packageUIResources['zh-CN']);
const states = defaults(packageStates, packageUIResources['zh-CN']);

type PublisherPreview = { publisherId: string; keyId: string; fingerprint: string; token: string };
type StoragePreview = { token: string; bytes: number; items: unknown[] };
type SnapshotPreview = {
  missing: { contentHash: string; packageId: string; version: string }[];
  actions: { hash: string; packageId: string; requiresAuthorization?: boolean; requiresRestart?: boolean }[];
};

export default function Packages({
  initialTab,
  notify,
  onImport,
  onDefaultVersion,
  recordView,
  onRecordViewChange,
  characterName,
  openAllDiagnostics,
}: {
  initialTab?: string;
  notify: (text: string, error?: boolean) => void;
  onImport: (origin: HTMLElement, paths?: string[]) => void;
  onDefaultVersion?: (id: string, version: string) => void;
  recordView: RecordView;
  onRecordViewChange: (view: RecordView) => void;
  characterName: (manifest: PackageManifest) => string;
  openAllDiagnostics?: () => void;
}) {
  const { t } = useTranslation();
  const editor = useEditorText();
  const { view, busy, loadError, act } = usePackageInventory(notify);
  const [keyAcknowledged, setKeyAcknowledged] = useState(false);
  const [filter, setFilter] = useState(''),
    [query, setQuery] = useState(''),
    [tab, setTab] = useState(initialTab === 'author' ? initialTab : 'installed'),
    [publisher, setPublisher] = useState<PublisherPreview | null>(null),
    [versions, setVersions] = useState<Record<string, string>>({}),
    [selected, setSelected] = useState<string[]>([]),
    [details, setDetails] = useState<{ hash: string; text: string } | null>(null),
    [confirm, setConfirm] = useState<PackageRecord[] | null>(null);
  const diagnostics = usePackageDiagnostics(notify);
  const grant = usePackageGrant();
  const [gc, setGc] = useState<StoragePreview | null>(null),
    [snapshot, setSnapshot] = useState<SnapshotPreview | null>(null),
    [pluginSettings, setPluginSettings] = useState<PluginDraft | null>(null);
  const owner = useOwnerConfirmation();
  const change = (command: 'activate' | 'deactivate' | 'verify' | 'revoke', record: PackageRecord) =>
    act(async () => {
      await call(command, { hash: record.contentHash, generation: view!.generation });
      if (command === 'activate' && record.manifest.packageType === 'character') {
        onDefaultVersion?.(record.manifest.packageId, record.manifest.version);
      }
      notify(command === 'verify' ? t(($) => $['package-ui-checked']) : t(($) => $['package-ui-updated']));
    });
  const { grouped, rows } = selectPackageRows(view?.records || [], versions, filter, query, characterName);
  const { checked, enabled, disabled } = getPackageListSelection(rows, selected);
  const batch = (command: 'activate' | 'deactivate' | 'uninstall', records: PackageRecord[]) =>
    act(async () => {
      setConfirm(null);
      const failed = await runPackageBatch(
        command,
        records,
        view!.generation,
        async (action, record, generation) => {
          const result = await call(action, { hash: record.contentHash, generation });
          return result.generation;
        },
        (record) => {
          if (record.manifest.packageType === 'character') {
            onDefaultVersion?.(record.manifest.packageId, record.manifest.version);
          }
        },
        (record) => setSelected((previous) => previous.filter((item) => item !== record.contentHash)),
      );
      if (failed.length) notify(failed.join('\n'), true);
      else notify(t(($) => $['package-ui-updated']));
    });
  const setRecordSelected = (hash: string, checked: boolean) =>
    setSelected((current) =>
      checked ? (current.includes(hash) ? current : [...current, hash]) : current.filter((item) => item !== hash),
    );
  const openPluginSetting = (record: PackageRecord, setting: { id: string; title: string }) =>
    act(async () => {
      const draft = await call('plugin-settings-read', { hash: record.contentHash, id: setting.id });
      setPluginSettings({ ...draft, hash: record.contentHash, title: setting.title });
    });
  const runPluginAction = (record: PackageRecord, action: { id: string }) =>
    act(async () => {
      const result = await call('plugin-command', { hash: record.contentHash, command: action.id });
      notify(typeof result === 'string' ? result : JSON.stringify(result));
    });
  const openRecordDetails = (record: PackageRecord) =>
    act(async () => setDetails(await call('package-details', { hash: record.contentHash })));
  return (
    <div className="package-manager grid gap-panel" id="package-manager">
      <PageToolbar className="package-toolbar justify-start">
        <Button
          id="packages-import"
          disabled={busy || view?.readOnly}
          onClick={(event) => onImport(event.currentTarget)}
        >
          {t(($) => $['package-ui-import-file'])}
        </Button>
        {!!view?.pendingCount && (
          <>
            <Button
              variant="outline"
              disabled={busy || view.readOnly}
              onClick={(event) => {
                const origin = event.currentTarget;
                void act(async () => {
                  const { paths } = await call('pending-imports');
                  if (paths.length) onImport(origin, paths);
                });
              }}
            >
              {t(($) => $['package-ui-pending-sync'], { count: view.pendingCount })}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await call('discard-pending');
                })
              }
            >
              {t(($) => $['package-ui-discard-sync'])}
            </Button>
          </>
        )}
        {tab === 'maintenance' && (
          <Button variant="outline" onClick={diagnostics.open}>
            {t(($) => $['package-ui-log'])}
          </Button>
        )}
        {tab === 'author' && (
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
        )}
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
        {tab === 'maintenance' && (
          <p className="text-caption text-muted-foreground">{t(($) => $['package-ui-maintenance-scope'])}</p>
        )}
        {view?.readOnly && <p role="alert">{t(($) => $['package-ui-readonly'], { error: view.error })}</p>}
        {tab === 'installed' && (
          <>
            {(view?.plugin?.errors || []).map((error) => (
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
        {tab === 'author' && (
          <>
            <p className="text-caption text-muted-foreground">{t(($) => $['package-ui-make-help'])}</p>
            <Button
              className="mb-panel"
              disabled={busy}
              onClick={() => void act(() => call('open-character-editor', { title: editor.title }))}
            >
              <ExternalLink />
              {editor.title}
            </Button>
            <Author act={act} busy={busy} notify={notify} types={types} />
          </>
        )}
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
                    disabled={busy || !view}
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
                    {snapshot.missing.map((r) => (
                      <p key={r.contentHash}>
                        {t(($) => $['package-inventory-import'], { id: r.packageId, version: r.version })}
                      </p>
                    ))}
                    {snapshot.actions.map((r) => (
                      <ActionRow key={r.hash}>
                        <span>
                          {r.packageId}
                          {r.requiresAuthorization
                            ? ' / ' + t(($) => $['package-inventory-needs-authorization-status'])
                            : r.requiresRestart
                              ? ' / ' + t(($) => $['package-inventory-needs-updater'])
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
            <PageToolbar
              className="package-filters"
              summary={
                view
                  ? t(($) => $['package-ui-count'], { count: rows.length, total: grouped.size })
                  : loadError || <Skeleton label={t(($) => $['package-ui-loading'])} />
              }
            >
              <NativeSelect
                aria-label={t(($) => $['package-ui-filter'])}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setSelected([]);
                }}
              >
                <option value="">{t(($) => $['package-ui-all-types'])}</option>
                {Object.entries(types).map(([id, title]) => (
                  <option key={id} value={id}>
                    {translateKnown(t, packageTypes, id, title)}
                  </option>
                ))}
              </NativeSelect>
              <SearchInput
                wrapperClassName="flex-[1_1_170px]"
                aria-label={t(($) => $['package-ui-search-label'])}
                placeholder={t(($) => $['package-ui-search'])}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected([]);
                }}
              />
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(async () => {})}>
                {t(($) => $['package-ui-refresh'])}
              </Button>
              <RecordViewToggle value={recordView} onChange={onRecordViewChange} controls="installed-package-items" />
            </PageToolbar>
            {!!rows.length && (
              <div className="flex flex-wrap items-center gap-control text-caption">
                <label className="mr-auto flex items-center gap-control">
                  <Input
                    type="checkbox"
                    disabled={busy}
                    checked={checked.length === rows.length}
                    ref={(element) => {
                      if (element) element.indeterminate = !!checked.length && checked.length < rows.length;
                    }}
                    onChange={(event) =>
                      setSelected(event.target.checked ? rows.map((record) => record.contentHash) : [])
                    }
                  />
                  {t(($) => $['package-ui-select-all'])} / {checked.length}
                </label>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !disabled.length || disabled.some((record) => record.inUse.length)}
                  onClick={() => batch('activate', disabled)}
                >
                  {t(($) => $['package-ui-enable-selected'])}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !enabled.length || enabled.some((record) => record.inUse.length)}
                  onClick={() => batch('deactivate', enabled)}
                >
                  {t(($) => $['package-ui-disable'])}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    busy || !checked.length || !!enabled.length || checked.some((record) => record.inUse.length)
                  }
                  onClick={() => setConfirm(checked)}
                >
                  {t(($) => $['package-ui-uninstall'])}
                </Button>
              </div>
            )}
            <div id="installed-package-items" className="record-collection package-records" data-view={recordView}>
              {!view ? (
                !loadError && (
                  <PageSkeleton
                    layout={recordView === 'cards' ? 'cards' : 'records'}
                    label={t(($) => $['package-ui-loading'])}
                  />
                )
              ) : !rows.length ? (
                <EmptyState>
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
                </EmptyState>
              ) : (
                rows.map((record) => {
                  const key = packageKey(record);
                  return (
                    <PackageRecordCard
                      key={key}
                      record={record}
                      available={grouped.get(key)!}
                      runtime={view.plugin.runtime.find((item) => item.contentHash === record.contentHash)}
                      selected={selected.includes(record.contentHash)}
                      busy={busy}
                      types={types}
                      states={states}
                      characterName={characterName}
                      onSelect={setRecordSelected}
                      onVersion={(current, hash) => {
                        setVersions((previous) => ({ ...previous, [packageKey(current)]: hash }));
                        setSelected((previous) => previous.filter((item) => item !== current.contentHash));
                      }}
                      onChange={change}
                      onReviewPermissions={grant.open}
                      onSetting={openPluginSetting}
                      onPluginAction={runPluginAction}
                      onDetails={openRecordDetails}
                      onUninstall={(current) => setConfirm([current])}
                    />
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
                    if (!r.cancelled) {
                      setKeyAcknowledged(false);
                      setPublisher(r);
                    }
                  })
                }
              >
                {t(($) => $['package-security-import-key'])}
              </Button>
              {view?.plugin.publishers.map((p) => (
                <ActionRow key={p.keyId}>
                  <span>
                    {p.publisherId} / {p.keyId}
                    {p.revoked ? ` / ${t(($) => $['package-security-revoked'])}` : ''}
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
      {pluginSettings && (
        <PluginSettingsDialog
          draft={pluginSettings}
          close={() => setPluginSettings(null)}
          act={act}
          busy={busy}
          notify={notify}
        />
      )}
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
            {publisher?.publisherId} / {publisher?.keyId}
          </p>
          <code className="package-fingerprint select-text [overflow-wrap:anywhere] whitespace-normal">
            {publisher?.fingerprint}
          </code>
          <label className="flex items-center gap-control text-body">
            <input
              type="checkbox"
              checked={keyAcknowledged}
              onChange={(event) => setKeyAcknowledged(event.target.checked)}
            />
            {t(($) => $['package-ui-review-ack'])}
          </label>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setPublisher(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy || !keyAcknowledged}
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
      <Dialog
        open={!!details}
        onOpenChange={(open) => {
          if (!open) setDetails(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-ui-dependencies'])}</DialogTitle>
            <DialogDescription className="break-all font-mono text-caption">{details?.hash}</DialogDescription>
          </DialogHeader>
          <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-all rounded-control bg-muted p-field text-caption select-text">
            {details?.text}
          </pre>
          <DialogFooter>
            <Button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await call('copy-package-details', details);
                  notify(t(($) => $['package-ui-copied']));
                })
              }
            >
              {t(($) => $['package-ui-copy'])}
            </Button>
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
          <ul className="max-h-[40vh] divide-y divide-border overflow-auto text-body">
            {confirm?.map(({ manifest, contentHash }) => (
              <li key={contentHash} className="flex justify-between gap-panel py-control">
                <span className="break-all">
                  {manifest.packageType === 'character' ? characterName(manifest) : manifest.name}
                </span>
                <span className="text-muted-foreground">{manifest.version}</span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button disabled={busy} onClick={() => confirm && batch('uninstall', confirm)}>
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
