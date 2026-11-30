import { Textarea } from '../../shared/ui/textarea';
import { NativeSelect } from '../../shared/ui/native-select';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from 'i18next';
import {
  packageTypes,
  packageStates,
  packageErrors as errorSelectors,
  packageMaintenanceReasons,
  packageIntegrity,
  packageAuthorFields,
  packageAuthorKinds,
  packagePluginErrors,
  packageCommands,
  packageStatuses,
  packageChecks,
  translateKnown,
} from '../../shared/dynamic-selectors';
import { registerPackageUIResources, packageUIResources } from '../../shared/locales/package-ui';
import { registerPackageErrorsResources, packageErrorsResources } from '../../shared/locales/package-errors';
import {
  registerPackageDiagnosticsResources,
  packageDiagnosticsResources,
} from '../../shared/locales/package-diagnostics';
import { registerPackageMaintenanceResources } from '../../shared/locales/package-maintenance';
import { registerPackageAuthorResources } from '../../shared/locales/package-author';
import { registerPackageSecurityResources } from '../../shared/locales/package-security';
import { registerPackageInventoryResources } from '../../shared/locales/package-inventory';
import { Button } from '../../shared/ui/button';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { Collapsible } from '../../shared/ui/collapsible';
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
import { ImportDialogContent, useImportLoading } from './import-dialog-content';
registerPackageUIResources();
registerPackageErrorsResources();
registerPackageDiagnosticsResources();
registerPackageMaintenanceResources();
registerPackageAuthorResources();
registerPackageSecurityResources();
registerPackageInventoryResources();
const defaults = (
  selectors: Record<string, (catalog: Record<string, string>) => string>,
  catalog: Record<string, string>,
) => Object.fromEntries(Object.entries(selectors).map(([id, selector]) => [id, selector(catalog)]));
const types = defaults(packageTypes, packageUIResources['zh-CN']);
const states = defaults(packageStates, packageUIResources['zh-CN']);
const reasons = defaults(errorSelectors, packageErrorsResources['zh-CN']);
async function call(command: string, input: any = {}) {
  const r = await window.platform.packages(command, input);
  if (r?.error) throw Error(r.code ? translateKnown(i18n.t, errorSelectors, r.code, r.error) : r.error);
  return r;
}
const diagnosticCommands = defaults(packageCommands, packageDiagnosticsResources['zh-CN']);
const diagnosticStatuses = defaults(packageStatuses, packageDiagnosticsResources['zh-CN']);
const diagnosticChecks = defaults(packageChecks, packageDiagnosticsResources['zh-CN']);
type ImportDiagnostic = {
  time: string;
  command: keyof typeof diagnosticCommands;
  status: keyof typeof diagnosticStatuses;
  durationMs: number;
  code?: string;
  check?: keyof typeof diagnosticChecks;
  packages?: { id: string; version: string; duplicate: boolean }[];
  duplicate?: boolean;
};

async function consumePreview(
  command: string,
  input: any,
  clear: () => void,
  retry = i18n.t(($) => $['package-maintenance-retry-hint']),
) {
  try {
    return await call(command, input);
  } catch (e: any) {
    throw Error(e.message + ' ' + retry);
  } finally {
    clear();
  }
}
function LegacyMedia({ view, act, busy, notify }: any) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t(($) => $['package-maintenance-legacy-title'])}</CardTitle>
        <CardDescription>{t(($) => $['package-maintenance-legacy-help'])}</CardDescription>
      </CardHeader>
      <CardContent>
        {!view?.legacyMedia?.length ? (
          <p>{t(($) => $['package-maintenance-legacy-empty'])}</p>
        ) : (
          view.legacyMedia.map((asset: any) => (
            <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]" key={asset.id}>
              <span>
                {asset.name} ·{' '}
                {asset.migrated
                  ? t(($) => $['package-maintenance-managed'])
                  : t(($) => $['package-maintenance-needs-check'])}
              </span>
              <Button
                variant="outline"
                disabled={busy || asset.migrated}
                onClick={() =>
                  act(async () => {
                    await call('migrate-media', { id: asset.id });
                    notify(t(($) => $['package-maintenance-migrated']));
                  })
                }
              >
                {t(($) => $['package-maintenance-migrate'])}
              </Button>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
function PluginBackupExport({ view, act, busy, notify }: any) {
  const { t } = useTranslation();
  const [hash, setHash] = useState(''),
    [plan, setPlan] = useState<any>(null),
    [ack, setAck] = useState(false);
  const plugins = (view?.records || []).filter((r: any) => r.manifest.packageType === 'function-plugin');
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t(($) => $['package-maintenance-backup-title'])}</CardTitle>
          <CardDescription>{t(($) => $['package-maintenance-backup-help'])}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
            <NativeSelect
              aria-label={t(($) => $['package-maintenance-choose-plugin'])}
              value={hash}
              disabled={busy}
              onChange={(e) => setHash(e.target.value)}
            >
              <option value="">{t(($) => $['package-maintenance-choose-version'])}</option>
              {plugins.map((r: any) => (
                <option key={r.contentHash} value={r.contentHash}>
                  {r.manifest.name} · {r.manifest.version}
                </option>
              ))}
            </NativeSelect>
            <Button
              variant="outline"
              disabled={busy || !plugins.some((r: any) => r.contentHash === hash)}
              onClick={() =>
                act(async () => {
                  const r = await call('plugin-data-export', { hash, generation: view.generation });
                  if (!r.cancelled) notify(t(($) => $['package-maintenance-exported']));
                })
              }
            >
              {t(($) => $['package-maintenance-export'])}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const r = await call('plugin-data-preview');
                  if (!r.cancelled) {
                    setAck(false);
                    setPlan(r);
                  }
                })
              }
            >
              {t(($) => $['package-maintenance-preview'])}
            </Button>
          </div>
        </CardContent>
      </Card>
      <Dialog
        open={!!plan}
        onOpenChange={(v) => {
          if (!v && !busy) setPlan(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-maintenance-restore-title'])}</DialogTitle>
            <DialogDescription>{t(($) => $['package-maintenance-restore-help'])}</DialogDescription>
          </DialogHeader>
          <div className="min-w-0">
            <p>{t(($) => $['package-maintenance-plugin'], { value: plan?.packageId })}</p>
            <p>{t(($) => $['package-maintenance-publisher'], { value: plan?.publisherId })}</p>
            <p>{t(($) => $['package-maintenance-data-version'], { value: plan?.dataVersion })}</p>
            {plan?.resetTaskSchedules ? (
              <p role="status">{t(($) => $['package-maintenance-reset-schedules'])}</p>
            ) : null}
            <p>
              {t(($) => $['package-maintenance-state'], {
                value: translateKnown(
                  t,
                  packageMaintenanceReasons,
                  plan?.reason,
                  t(($) => $['package-maintenance-cannot-restore']),
                ),
              })}
            </p>
            <label>
              <Input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />{' '}
              {t(($) => $['package-maintenance-ack'])}
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setPlan(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy || !ack || plan?.reason !== 'ready'}
              onClick={() =>
                act(async () => {
                  await consumePreview('plugin-data-restore', { token: plan.token, ack: true }, () => setPlan(null));
                  notify(t(($) => $['package-maintenance-restored']));
                })
              }
            >
              {t(($) => $['package-maintenance-confirm-restore'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
function TaskPermissions({ manifest, enabled }: any) {
  const { t } = useTranslation();
  const tasks = (manifest?.contributions || []).filter((c: any) => c.kind === 'task');
  if (!enabled || !tasks.length) return null;
  return (
    <fieldset className="package-task-permissions [overflow-wrap:anywhere]">
      <legend>{t(($) => $['package-maintenance-tasks'])}</legend>
      {tasks.map((task: any) => (
        <p key={task.id}>
          {t(($) => $['package-maintenance-interval'], {
            title: task.title,
            seconds: task.intervalMs / 1000,
            schedule: t(
              task.schedule === 'persistent'
                ? ($) => $['package-maintenance-persistent']
                : ($) => $['package-maintenance-session'],
            ),
          })}
          {task.retry
            ? t(($) => $['package-maintenance-retry'], {
                count: task.retry.maxAttempts,
                seconds: task.retry.delayMs / 1000,
              })
            : ''}
        </p>
      ))}
    </fieldset>
  );
}
function PluginBackupPending({ act, busy, notify }: any) {
  const { t } = useTranslation();
  const [items, setItems] = useState<any[] | null>(null),
    [unmarked, setUnmarked] = useState(0),
    [temporaryWrites, setTemporaryWrites] = useState(0),
    [selected, setSelected] = useState<any>(null),
    [ack, setAck] = useState(false);
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t(($) => $['package-maintenance-pending-title'])}</CardTitle>
          <CardDescription>{t(($) => $['package-maintenance-pending-help'])}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const result = await call('plugin-data-pending');
                setItems(result.items);
                setUnmarked(result.unmarked);
                setTemporaryWrites(result.temporaryWrites || 0);
              })
            }
          >
            {t(($) => $['package-maintenance-inspect'])}
          </Button>
          {items?.length === 0 && <p>{t(($) => $['package-maintenance-no-pending'])}</p>}
          {items !== null && (
            <p role="status">
              {temporaryWrites > 0
                ? t(($) => $['package-maintenance-temporary'], { count: temporaryWrites })
                : t(($) => $['package-maintenance-no-temporary'])}
            </p>
          )}
          {items !== null && unmarked > 0 && (
            <p role="status">{t(($) => $['package-maintenance-unmarked'], { count: unmarked })}</p>
          )}
          {items?.map((item: any) => (
            <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]" key={item.token}>
              <span>
                {item.packageId || t(($) => $['package-maintenance-unknown-plugin'])} ·{' '}
                {item.publisherId || t(($) => $['package-maintenance-unknown-publisher'])} ·{' '}
                {translateKnown(
                  t,
                  packageIntegrity,
                  item.integrity,
                  t(($) => $['package-maintenance-unknown-state']),
                )}{' '}
                ·{' '}
                {item.referenced
                  ? t(($) => $['package-maintenance-referenced'])
                  : t(($) => $['package-maintenance-unreferenced'])}
              </span>
              <Button
                variant="outline"
                disabled={busy || item.referenced || item.integrity === 'invalid'}
                onClick={() => {
                  setSelected(item);
                  setAck(false);
                }}
              >
                {t(($) => $['package-maintenance-review-retry'])}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
      <Dialog
        open={!!selected}
        onOpenChange={(v) => {
          if (!v && !busy) setSelected(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-maintenance-retry-title'])}</DialogTitle>
            <DialogDescription>{t(($) => $['package-maintenance-retry-help'])}</DialogDescription>
          </DialogHeader>
          <p>
            {selected?.packageId} · {selected?.publisherId}
          </p>
          {selected?.resetTaskSchedules ? (
            <p role="status">{t(($) => $['package-maintenance-retry-schedules'])}</p>
          ) : null}
          <label>
            <Input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />{' '}
            {t(($) => $['package-maintenance-retry-ack'])}
          </label>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setSelected(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy || !ack}
              onClick={() =>
                act(async () => {
                  await consumePreview('plugin-data-retry', { token: selected.token, ack: true }, () => {
                    setSelected(null);
                    setItems(null);
                  });
                  notify(t(($) => $['package-maintenance-retried']));
                })
              }
            >
              {t(($) => $['package-maintenance-confirm-retry'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
function initial(type: string) {
  return {
    packageType: type,
    packageId: 'local.example',
    publisherId: 'local.author',
    version: '1.0.0',
    name: '我的资源包',
    license: 'All rights reserved',
    host: '*',
    dependencies: [],
    contentKind: type === 'character' ? 'character' : type === 'function-plugin' ? 'plugin' : 'media',
    ...(type === 'character'
      ? { contentManifest: 'payload/character-pack.json' }
      : type === 'function-plugin'
        ? {
            sdk: '^0.1.0',
            entrypoint: 'payload/main.js',
            permissions: [],
            contributions: [],
            data: { readMin: 1, readMax: 1, write: 1 },
          }
        : { target: { groupId: 'ungrouped' } }),
  };
}
function EngineAuthor({ act, busy, notify }: any) {
  const { t } = useTranslation();
  const [source, setSource] = useState<any>(null),
    [target, setTarget] = useState<any>(null),
    [key, setKey] = useState<any>(null),
    [keyId, setKeyId] = useState('self-use.stable-v1'),
    [entrypoint, setEntrypoint] = useState('Desket.exe'),
    [checked, setChecked] = useState<any>(null),
    [built, setBuilt] = useState<any>(null);
  return (
    <div>
      <p>{t(($) => $['package-author-engine-help'])}</p>
      <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
        {[
          [t(($) => $['package-author-source']), setSource, source],
          [t(($) => $['package-author-target']), setTarget, target],
        ].map(([label, set, value]: any) => (
          <Button
            key={label}
            variant="outline"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const r = await call('engine-build');
                if (!r.cancelled) {
                  set(r);
                  setChecked(null);
                  setBuilt(null);
                }
              })
            }
          >
            {label}：{value?.name || t(($) => $['package-author-choose-folder'])}
          </Button>
        ))}
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            act(async () => {
              const r = await call('author-key');
              if (!r.cancelled) setKey(r);
            })
          }
        >
          {t(($) => $['package-author-key'], { name: key?.name || t(($) => $['package-author-choose-file']) })}
        </Button>
      </div>
      <label>
        {t(($) => $['package-author-key-id'])}
        <Input value={keyId} onChange={(e) => setKeyId(e.target.value)} />
      </label>
      <label>
        {t(($) => $['package-author-entry'])}
        <Input
          value={entrypoint}
          onChange={(e) => {
            setEntrypoint(e.target.value);
            setChecked(null);
          }}
        />
      </label>
      <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
        <Button
          disabled={busy || !source || !target}
          onClick={() =>
            act(async () =>
              setChecked(await call('engine-check', { sourceToken: source.token, targetToken: target.token })),
            )
          }
        >
          {t(($) => $['package-author-check-build'])}
        </Button>
        <Button
          disabled={busy || !checked || !key}
          onClick={() =>
            act(async () => {
              const r = await call('engine-pack', {
                sourceToken: source.token,
                targetToken: target.token,
                keyToken: key.token,
                keyId,
                entrypoint,
              });
              if (!r.cancelled) {
                setBuilt(r);
                notify(t(($) => $['package-author-engine-built']));
              }
            })
          }
        >
          {t(($) => $['package-author-build-update'])}
        </Button>
        {built && (
          <Button
            disabled={busy}
            onClick={() =>
              act(async () => {
                await call('deliver', { token: built.token });
                notify(t(($) => $['package-author-engine-delivered']));
              })
            }
          >
            {t(($) => $['package-author-deliver-update'])}
          </Button>
        )}
      </div>
      {checked && <p role="status">{t(($) => $['package-author-checked-build'], { version: checked.version })}</p>}
    </div>
  );
}
function Author({ act, busy, notify }: any) {
  const { t } = useTranslation();
  const [source, setSource] = useState<any>(null),
    [manifest, setManifest] = useState<any>(() => initial('character')),
    [raw, setRaw] = useState(''),
    [key, setKey] = useState<any>(null),
    [keyId, setKeyId] = useState('local.author.key'),
    [checked, setChecked] = useState<any>(null),
    [built, setBuilt] = useState<any>(null);
  const patch = (value: any) => {
    setManifest((m: any) => ({ ...m, ...value }));
    setRaw('');
    setChecked(null);
    setBuilt(null);
  };
  const value = () => (raw ? JSON.parse(raw) : manifest);
  const select = (project = false) =>
    act(async () => {
      const r = await call(project ? 'author-project' : 'author-folder');
      if (r.cancelled) return;
      setSource(r);
      setChecked(null);
      setBuilt(null);
      if (r.manifest) {
        setManifest(r.manifest);
        setRaw('');
      }
    });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t(($) => $['package-author-title'])}</CardTitle>
        <CardDescription>{t(($) => $['package-author-help'])}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
          <label>
            {t(($) => $['package-author-type'])}{' '}
            <NativeSelect
              aria-label={t(($) => $['package-author-type-label'])}
              value={manifest.packageType}
              disabled={busy}
              onChange={(e) => {
                setManifest(initial(e.target.value));
                setRaw('');
                setChecked(null);
                setBuilt(null);
              }}
            >
              {Object.entries(types).map(([id, title]: any) => (
                <option key={id} value={id}>
                  {translateKnown(t, packageTypes, id, title)}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
        {manifest.packageType === 'engine-update' ? (
          <EngineAuthor act={act} busy={busy} notify={notify} />
        ) : (
          <>
            <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
              <Button variant="outline" disabled={busy} onClick={() => select()}>
                {t(($) => $['package-author-content-folder'])}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => select(true)}>
                {t(($) => $['package-author-open-project'])}
              </Button>
              <span>{source?.sourceName || t(($) => $['package-author-no-project'])}</span>
            </div>
            <div className="package-fields grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-[12px] m-[16px_0]">
              {['packageId', 'publisherId', 'name', 'version', 'license', 'host'].map((id) => (
                <label key={id}>
                  {translateKnown(t, packageAuthorFields, id, id)}
                  <Input
                    aria-label={t(($) => $['package-author-field-label'], {
                      title: translateKnown(t, packageAuthorFields, id, id),
                    })}
                    value={manifest[id] || ''}
                    disabled={busy}
                    onChange={(e) => patch({ [id]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            {manifest.packageType === 'asset-extension' && (
              <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                <label>
                  {t(($) => $['package-author-kind'])}{' '}
                  <NativeSelect
                    value={manifest.contentKind}
                    onChange={(e) =>
                      patch({
                        contentKind: e.target.value,
                        ...(e.target.value === 'media'
                          ? { contentManifest: undefined }
                          : {
                              contentManifest:
                                e.target.value === 'appearance'
                                  ? 'payload/character-pack.json'
                                  : 'payload/content.json',
                            }),
                      })
                    }
                  >
                    {['media', 'appearance', 'theme', 'story'].map((id) => (
                      <option key={id} value={id}>
                        {translateKnown(t, packageAuthorKinds, id, id)}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <label>
                  {t(($) => $['package-author-target-scope'])}{' '}
                  <NativeSelect
                    value={manifest.target?.characterId ? 'characterId' : 'groupId'}
                    onChange={(e) =>
                      patch({
                        target: { [e.target.value]: e.target.value === 'groupId' ? 'ungrouped' : 'local.companion' },
                      })
                    }
                  >
                    <option value="groupId">{t(($) => $['package-author-collection'])}</option>
                    <option value="characterId">{t(($) => $['package-author-character'])}</option>
                  </NativeSelect>
                </label>
                <Input
                  aria-label={t(($) => $['package-author-target-id'])}
                  value={manifest.target?.characterId || manifest.target?.groupId || ''}
                  onChange={(e) =>
                    patch({ target: { [manifest.target?.characterId ? 'characterId' : 'groupId']: e.target.value } })
                  }
                />
              </div>
            )}
            {manifest.contentManifest && (
              <label>
                {t(($) => $['package-author-manifest'])}
                <Input value={manifest.contentManifest} onChange={(e) => patch({ contentManifest: e.target.value })} />
              </label>
            )}
            <Collapsible label={t(($) => $['package-author-full-manifest'])}>
              <label>
                {t(($) => $['package-author-json'])}
                <Textarea
                  aria-label={t(($) => $['package-author-metadata'])}
                  rows={14}
                  value={raw || JSON.stringify(manifest, null, 2)}
                  onChange={(e) => {
                    setRaw(e.target.value);
                    setChecked(null);
                    setBuilt(null);
                  }}
                />
              </label>
            </Collapsible>
            <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    const r = await call('author-key');
                    if (!r.cancelled) setKey(r);
                  })
                }
              >
                {t(($) => $['package-author-choose-key'])}
              </Button>
              <span>{key?.name || t(($) => $['package-author-key-hint'])}</span>
              <Input
                aria-label={t(($) => $['package-author-signing-key'])}
                value={keyId}
                onChange={(e) => setKeyId(e.target.value)}
              />
            </div>
            <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
              <Button
                id="package-author-check"
                disabled={busy || !source}
                onClick={() =>
                  act(async () => {
                    setChecked(await call('author-check', { token: source.token, manifest: value() }));
                    notify(t(($) => $['package-author-checked']));
                  })
                }
              >
                {t(($) => $['package-author-check'])}
              </Button>
              <Button
                id="package-author-pack"
                disabled={busy || !checked}
                onClick={() =>
                  act(async () => {
                    const r = await call('author-pack', {
                      token: source.token,
                      manifest: value(),
                      keyToken: key?.token,
                      keyId,
                    });
                    if (!r.cancelled) {
                      setBuilt(r);
                      notify(t(($) => $['package-author-built']));
                    }
                  })
                }
              >
                {t(($) => $['package-author-build'])}
              </Button>
              {built && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      const r = await call('deliver', { token: built.token });
                      if (!r.cancelled) notify(t(($) => $['package-author-delivered']));
                    })
                  }
                >
                  {t(($) => $['package-author-deliver'])}
                </Button>
              )}
            </div>
            {checked && (
              <p role="status">
                {t(($) => $['package-author-checked-summary'], {
                  count: checked.files,
                  size: (checked.bytes / 1048576).toFixed(1),
                })}
              </p>
            )}
            {built && <p role="status">{t(($) => $['package-author-built-summary'], { name: built.fileName })}</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
export default function Packages({
  notify,
  recordView,
  onRecordViewChange,
  characterName,
}: {
  notify: (text: string, error?: boolean) => void;
  recordView: RecordView;
  onRecordViewChange: (view: RecordView) => void;
  characterName: (manifest: any) => string;
}) {
  const { t, i18n: locale } = useTranslation();
  const { importStatus, withImportLoading } = useImportLoading();
  const [view, setView] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [filter, setFilter] = useState(''),
    [query, setQuery] = useState(''),
    [tab, setTab] = useState('installed'),
    [plan, setPlan] = useState<any>(null),
    [grant, setGrant] = useState<any>(null),
    [permissions, setPermissions] = useState<string[]>([]),
    [targets, setTargets] = useState<string[]>([]),
    [storageTargets, setStorageTargets] = useState<string[]>([]),
    [publisher, setPublisher] = useState<any>(null),
    [delivery, setDelivery] = useState<any>(null),
    [confirm, setConfirm] = useState<any>(null);
  const [diagnostics, setDiagnostics] = useState<ImportDiagnostic[] | null>(null);
  const serial = useRef(0),
    locked = useRef(false),
    live = useRef(true);
  const [gc, setGc] = useState<any>(null),
    [snapshot, setSnapshot] = useState<any>(null),
    [pluginSettings, setPluginSettings] = useState<any>(null),
    [ownerPlan, setOwnerPlan] = useState<any>(null),
    [ownerAck, setOwnerAck] = useState(false);
  async function refresh() {
    const n = ++serial.current,
      r = await call('view');
    if (live.current && n === serial.current) setView(r);
  }
  async function act(fn: any) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      locked.current = false;
      if (live.current) {
        setBusy(false);
        await refresh().catch((e) => notify(e.message, true));
      }
    }
  }
  useEffect(() => {
    live.current = true;
    refresh().catch((e) => notify(e.message, true));
    const off = window.platform.onChange(() => refresh().catch((e) => notify(e.message, true)));
    return () => {
      live.current = false;
      serial.current++;
      off();
    };
  }, []);
  const preview = (command = 'preview', input = {}) =>
    act(async () => {
      const picker = command === 'preview' ? 'select-import-files' : command === 'folder' ? 'select-import-folder' : '';
      const source = picker ? await call(picker) : input;
      if (source.cancelled) return;
      const r = await withImportLoading(
        t(($) => $['package-ui-checking']),
        () => call(command, source),
      );
      if (!r.cancelled) setPlan(r);
    });
  const change = (command: string, r: any) =>
    act(async () => {
      await call(command, { hash: r.contentHash, generation: view.generation });
      notify(
        command === 'stage-engine'
          ? t(($) => $['package-ui-staged'])
          : command === 'verify'
            ? t(($) => $['package-ui-checked'])
            : t(($) => $['package-ui-updated']),
      );
    });
  async function openDiagnostics() {
    try {
      const result = await call('diagnostic-log');
      setDiagnostics(result.entries);
    } catch (error) {
      notify(error instanceof Error ? error.message : t(($) => $['package-ui-log-read-error']), true);
    }
  }
  async function copyDiagnostics() {
    try {
      await call('copy-diagnostic-log');
      notify(t(($) => $['package-ui-log-copied']));
    } catch (error) {
      notify(error instanceof Error ? error.message : t(($) => $['package-ui-log-copy-error']), true);
    }
  }
  const rows = (view?.records || []).filter(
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
  return (
    <div className="package-manager grid gap-(--panel-gap)" id="package-manager">
      <div className="platform-surface page-toolbar package-toolbar min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground flex flex-wrap items-center justify-between gap-(--control-gap) px-(--panel-padding) py-2.5 justify-start">
        <Button id="packages-import" disabled={busy} onClick={() => preview()}>
          {t(($) => $['package-ui-import-file'])}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => preview('folder')}>
          {t(($) => $['package-ui-import-folder'])}
        </Button>
        <Button variant="outline" onClick={openDiagnostics}>
          {t(($) => $['package-ui-log'])}
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            act(async () => {
              const r = await call('delivery-scan');
              if (!r.cancelled) {
                setDelivery(r);
                setTab('delivery');
              }
            })
          }
        >
          {t(($) => $['package-ui-receive'])}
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
      </div>
      <SegmentedControl value={tab} role="group" aria-label={t(($) => $['package-ui-category'])}>
        {[
          ['installed', t(($) => $['package-ui-installed'])],
          ['author', t(($) => $['package-ui-author'])],
          ['trust', t(($) => $['package-ui-trust'])],
          ['delivery', t(($) => $['package-ui-delivery'])],
          ['maintenance', t(($) => $['package-ui-maintenance'])],
        ].map(([id, title]) => (
          <Button key={id} size="sm" variant="ghost" aria-pressed={tab === id} onClick={() => setTab(id)}>
            {title}
          </Button>
        ))}
      </SegmentedControl>
      <div key={tab} className="platform-enter grid min-w-0 gap-(--panel-gap)">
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
        {tab === 'maintenance' && <LegacyMedia view={view} act={act} busy={busy} notify={notify} />}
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
                      setOwnerAck(false);
                      setOwnerPlan(r);
                    }
                  })
                }
              >
                {t(($) => $['package-security-owner-select'])}
              </Button>
            </CardContent>
          </Card>
        )}
        {tab === 'author' && <Author act={act} busy={busy} notify={notify} />}
        {tab === 'maintenance' && (
          <>
            <Card>
              <CardHeader>
                <CardTitle>{t(($) => $['package-inventory-title'])}</CardTitle>
                <CardDescription>{t(($) => $['package-inventory-help'])}</CardDescription>
              </CardHeader>
              <CardContent>
                {!view?.legacy.length && <p>{t(($) => $['package-inventory-empty'])}</p>}
                {view?.legacy.map((r: any) => (
                  <div
                    className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]"
                    key={r.packageId + '@' + r.version}
                  >
                    <span>
                      {r.packageId} · {r.version} ·{' '}
                      {r.migrated
                        ? t(($) => $['package-maintenance-managed'])
                        : t(($) => $['package-inventory-legacy'])}
                    </span>
                    <Button
                      variant="outline"
                      disabled={busy || r.migrated}
                      onClick={() =>
                        act(async () => {
                          await call('migrate', { packageId: r.packageId, version: r.version });
                          notify(t(($) => $['package-inventory-migrated']));
                        })
                      }
                    >
                      {t(($) => $['package-inventory-migrate'])}
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t(($) => $['package-inventory-snapshot-title'])}</CardTitle>
                <CardDescription>{t(($) => $['package-inventory-snapshot-help'])}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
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
                </div>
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
                      <div key={r.hash} className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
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
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
        {tab === 'installed' && (
          <>
            <div className="platform-surface page-toolbar package-filters min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground flex flex-wrap items-center justify-between gap-(--control-gap) px-(--panel-padding) py-2.5">
              <span className="page-toolbar-summary flex-auto text-[13px] text-muted-foreground tabular-nums">
                {view
                  ? t(($) => $['package-ui-count'], { count: rows.length, total: view.records.length })
                  : t(($) => $['package-ui-loading'])}
              </span>
              <NativeSelect
                aria-label={t(($) => $['package-ui-filter'])}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">{t(($) => $['package-ui-all-types'])}</option>
                {Object.entries(types).map(([id, title]: any) => (
                  <option key={id} value={id}>
                    {translateKnown(t, packageTypes, id, title)}
                  </option>
                ))}
              </NativeSelect>
              <Input
                aria-label={t(($) => $['package-ui-search-label'])}
                placeholder={t(($) => $['package-ui-search'])}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(async () => {})}>
                {t(($) => $['package-ui-refresh'])}
              </Button>
              <RecordViewToggle value={recordView} onChange={onRecordViewChange} controls="installed-package-items" />
            </div>
            <div id="installed-package-items" className="record-collection package-records" data-view={recordView}>
              {!view ? null : !rows.length ? (
                <div className="empty-state text-center col-span-full rounded-[9px] border border-border bg-card p-[35px] text-muted-foreground flex flex-col items-center gap-[9px]">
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
                    active = ['active', 'running', 'stopped'].includes(r.activation),
                    runtime = view.plugin.runtime.find((v: any) => v.contentHash === r.contentHash);
                  return (
                    <Card
                      key={r.contentHash}
                      className="package-record"
                      data-package-id={m.packageId}
                      data-package-version={m.version}
                    >
                      <CardHeader>
                        <div className="platform-record-title flex min-w-0 flex-wrap items-center gap-(--control-gap)">
                          <CardTitle>{m.packageType === 'character' ? characterName(m) : m.name}</CardTitle>
                          <Badge variant="outline">
                            {translateKnown(t, packageTypes, m.packageType, types[m.packageType] || m.packageType)}
                          </Badge>
                          <Badge variant={active ? 'success' : 'secondary'}>
                            {translateKnown(t, packageStates, r.activation, states[r.activation] || r.activation)}
                          </Badge>
                        </div>
                        <CardDescription>
                          {m.packageId} · {m.version} · {m.publisherId}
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
                        <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                          {m.packageType === 'engine-update' ? (
                            <>
                              <Button
                                disabled={
                                  busy ||
                                  r.availability !== 'ready' ||
                                  r.activation === 'applied' ||
                                  r.activation === 'restart-required'
                                }
                                onClick={() => change('stage-engine', r)}
                              >
                                {t(($) => $['package-ui-stage'])}
                              </Button>
                              <Button
                                variant="outline"
                                disabled={busy || r.activation === 'restart-required'}
                                onClick={() => setConfirm(r)}
                              >
                                {t(($) => $['package-ui-remove'])}
                              </Button>
                            </>
                          ) : (
                            <>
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
                                onClick={() => setConfirm(r)}
                              >
                                {t(($) => $['package-ui-uninstall'])}
                              </Button>
                            </>
                          )}
                          {m.packageType === 'function-plugin' && (
                            <>
                              <Button
                                variant="outline"
                                disabled={busy}
                                onClick={() => {
                                  setGrant(r);
                                  setPermissions([]);
                                  setTargets([]);
                                  setStorageTargets([]);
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
                        </div>
                        {r.diagnostic && (
                          <p role="alert">{t(($) => $['package-ui-diagnostic'], { code: r.diagnostic.code })}</p>
                        )}
                        <Collapsible label={t(($) => $['package-ui-dependencies'])}>
                          <p>
                            {r.locks.length
                              ? r.locks.map((l: any) => l.packageId + ' ' + l.version).join('；')
                              : t(($) => $['package-ui-no-dependencies'])}
                          </p>
                          <ScrollArea
                            className="max-h-[340px]"
                            viewport={{
                              role: 'region',
                              'aria-label': t(($) => $['package-ui-dependencies']),
                              className: 'overscroll-contain',
                            }}
                          >
                            <pre className="select-text">
                              {JSON.stringify({ manifest: m, contentHash: r.contentHash, locks: r.locks }, null, 2)}
                            </pre>
                          </ScrollArea>
                        </Collapsible>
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
                <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]" key={p.keyId}>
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
                </div>
              ))}
            </CardContent>
          </Card>
        )}
        {tab === 'delivery' && (
          <Card>
            <CardHeader>
              <CardTitle>{t(($) => $['package-security-delivery-title'])}</CardTitle>
              <CardDescription>{t(($) => $['package-security-delivery-help'])}</CardDescription>
            </CardHeader>
            <CardContent>
              {delivery?.items.map((r: any) => (
                <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]" key={r.id}>
                  <span>
                    {r.manifest.name} · {r.manifest.version}
                  </span>
                  <Button
                    disabled={busy}
                    onClick={() => preview('delivery-preview', { token: delivery.token, id: r.id })}
                  >
                    {t(($) => $['package-security-preview-install'])}
                  </Button>
                </div>
              ))}
              {delivery?.rejected.map((r: any) => (
                <p key={r.file} role="status">
                  {t(($) => $['package-security-delivery-rejected'], {
                    reason: translateKnown(t, errorSelectors, r.reason, reasons[r.reason] || r.reason),
                  })}
                </p>
              ))}
              {!delivery && <p>{t(($) => $['package-security-delivery-empty'])}</p>}
            </CardContent>
          </Card>
        )}
      </div>
      <Dialog
        open={!!plan || !!importStatus}
        onOpenChange={(v) => {
          if (!v && !busy) setPlan(null);
        }}
      >
        <ImportDialogContent id="packages-preview" loading={importStatus}>
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-ui-preview-title'])}</DialogTitle>
            <DialogDescription>{t(($) => $['package-ui-preview-hint'])}</DialogDescription>
          </DialogHeader>
          <div className="min-w-0">
            {plan?.packages.map((r: any) => (
              <div key={r.contentHash}>
                <strong>
                  {r.manifest.name} · {r.manifest.version}
                </strong>
                <p>
                  {translateKnown(
                    t,
                    packageTypes,
                    r.manifest.packageType,
                    types[r.manifest.packageType] || r.manifest.packageType,
                  )}{' '}
                  ·{' '}
                  {r.trust.status === 'trusted' ? t(($) => $['package-ui-verified']) : t(($) => $['package-ui-local'])}{' '}
                  · {r.duplicate ? t(($) => $['package-ui-reused']) : t(($) => $['package-ui-new'])}
                </p>
                <p>
                  {t(($) => $['package-ui-files'], { count: r.files })} · {(r.bytes / 1048576).toFixed(1)} MB
                </p>
                {r.manifest.permissions?.map((p: any) => (
                  <p key={p.id}>{t(($) => $['package-ui-declared-permission'], { id: p.id, purpose: p.purpose })}</p>
                ))}
              </div>
            ))}
            <p>
              {t(($) => $['package-ui-dependency-plan'], {
                plan:
                  plan?.locks.map((l: any) => l.packageId + ' ' + l.version).join('；') ||
                  t(($) => $['package-ui-none']),
              })}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setPlan(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              id="packages-install"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await withImportLoading(
                    t(($) => $['core-import-dialog-installing']),
                    async () => {
                      try {
                        await call('install', { token: plan.token });
                      } finally {
                        setPlan(null);
                      }
                      notify(t(($) => $['package-ui-installed-message']));
                    },
                  );
                })
              }
            >
              {t(($) => $['package-ui-confirm-install'])}
            </Button>
          </DialogFooter>
        </ImportDialogContent>
      </Dialog>
      <Dialog open={diagnostics !== null} onOpenChange={(open) => !open && setDiagnostics(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-diagnostics-title'])}</DialogTitle>
            <DialogDescription>{t(($) => $['package-diagnostics-help'])}</DialogDescription>
          </DialogHeader>
          {diagnostics?.length ? (
            <ScrollArea
              className="max-h-[min(52vh,32rem)]"
              viewport={{ 'aria-label': t(($) => $['package-diagnostics-region']) }}
            >
              <ol className="select-text divide-y">
                {diagnostics.map((entry, index) => (
                  <li className="grid gap-1 py-2 text-sm" key={index}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>
                        {translateKnown(
                          t,
                          packageCommands,
                          entry.command,
                          diagnosticCommands[entry.command] || entry.command,
                        )}
                      </strong>
                      <Badge variant={entry.status === 'failed' ? 'destructive' : 'secondary'}>
                        {translateKnown(
                          t,
                          packageStatuses,
                          entry.status,
                          diagnosticStatuses[entry.status] || entry.status,
                        )}
                      </Badge>
                    </div>
                    <small className="text-muted-foreground">
                      {new Date(entry.time).toLocaleString(locale.language, { hour12: false })} · {entry.durationMs} ms
                    </small>
                    {entry.code && (
                      <div className="break-all">
                        <code>{entry.code}</code>
                        {entry.check && (
                          <>
                            {' '}
                            ·{' '}
                            {translateKnown(
                              t,
                              packageChecks,
                              entry.check,
                              diagnosticChecks[entry.check] || entry.check,
                            )}
                          </>
                        )}
                      </div>
                    )}
                    {entry.packages?.map((pkg) => (
                      <small className="break-all" key={pkg.id + '@' + pkg.version}>
                        {pkg.id} · {pkg.version}
                        {pkg.duplicate && ' · ' + t(($) => $['package-diagnostics-duplicate'])}
                      </small>
                    ))}
                    {entry.duplicate && <small>{t(($) => $['package-diagnostics-reused'])}</small>}
                  </li>
                ))}
              </ol>
            </ScrollArea>
          ) : (
            <p className="text-sm leading-[1.75] text-muted-foreground">{t(($) => $['package-diagnostics-empty'])}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={openDiagnostics}>
              {t(($) => $['package-diagnostics-refresh'])}
            </Button>
            <Button disabled={!diagnostics?.length} onClick={copyDiagnostics}>
              {t(($) => $['package-diagnostics-copy'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!ownerPlan}
        onOpenChange={(v) => {
          if (!v && !busy) setOwnerPlan(null);
        }}
      >
        <DialogContent id="plugin-owner-preview">
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-security-owner-review'])}</DialogTitle>
            <DialogDescription>{t(($) => $['package-security-owner-warning'])}</DialogDescription>
          </DialogHeader>
          <div className="min-w-0">
            <p>
              {ownerPlan?.name} · {ownerPlan?.packageId} · {ownerPlan?.version}
            </p>
            <p>{t(($) => $['package-security-publisher'], { value: ownerPlan?.publisherId })}</p>
            <p>{t(($) => $['package-security-key'], { value: ownerPlan?.keyId })}</p>
            <code className="package-fingerprint select-text [overflow-wrap:anywhere] whitespace-normal">
              {ownerPlan?.keyFingerprint}
            </code>
            <p>
              {t(($) => $['package-security-digest'])}
              <code className="package-fingerprint select-text [overflow-wrap:anywhere] whitespace-normal">
                {ownerPlan?.contentHash}
              </code>
            </p>
            <p>{t(($) => $['package-security-old-version'], { value: ownerPlan?.dataVersion })}</p>
            <label>
              <Input type="checkbox" checked={ownerAck} onChange={(e) => setOwnerAck(e.target.checked)} />{' '}
              {t(($) => $['package-security-owner-ack'])}
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setOwnerPlan(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy || !ownerAck}
              onClick={() =>
                act(async () => {
                  await consumePreview(
                    'plugin-owner-confirm',
                    { token: ownerPlan.token, ack: true },
                    () => setOwnerPlan(null),
                    t(($) => $['package-security-owner-retry']),
                  );
                  notify(t(($) => $['package-security-owner-done']));
                })
              }
            >
              {t(($) => $['package-security-owner-confirm'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!grant}
        onOpenChange={(v) => {
          if (!v && !busy) setGrant(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $['package-security-grant-title'], { name: grant?.manifest.name })}</DialogTitle>
            <DialogDescription>{t(($) => $['package-security-grant-help'])}</DialogDescription>
          </DialogHeader>
          <div className="min-w-0">
            {grant?.manifest.permissions.map((p: any) => (
              <label className="package-permission grid grid-cols-[20px_1fr] gap-[8px] p-[10px_0]" key={p.id}>
                <Input
                  type="checkbox"
                  checked={permissions.includes(p.id)}
                  onChange={(e) =>
                    setPermissions(e.target.checked ? [...permissions, p.id] : permissions.filter((v) => v !== p.id))
                  }
                />
                {p.id}
                {p.required ? t(($) => $['package-security-required']) : t(($) => $['package-security-optional'])}
                <span>{p.purpose}</span>
                {p.origins?.length > 0 && (
                  <small>{t(($) => $['package-security-origins'], { origins: p.origins.join('、') })}</small>
                )}
              </label>
            ))}
            <TaskPermissions manifest={grant?.manifest} enabled={permissions.includes('task.run')} />
            {(permissions.includes('state.read') || permissions.includes('interaction.handle')) && (
              <fieldset>
                <legend>{t(($) => $['package-security-state-scope'])}</legend>
                {view?.targets.map((target: string) => (
                  <label key={target}>
                    <Input
                      type="checkbox"
                      checked={targets.includes(target)}
                      onChange={(e) =>
                        setTargets(e.target.checked ? [...targets, target] : targets.filter((v) => v !== target))
                      }
                    />
                    {target === 'platform' ? t(($) => $['package-security-platform']) : target}
                  </label>
                ))}
              </fieldset>
            )}
            {(permissions.includes('storage.read') || permissions.includes('storage.write')) && (
              <fieldset>
                <legend>{t(($) => $['package-security-storage-scope'])}</legend>
                <p>{t(($) => $['package-security-storage-help'])}</p>
                {view?.storageScopes?.map((s: any) => (
                  <label key={s.target}>
                    <Input
                      type="checkbox"
                      checked={storageTargets.includes(s.target)}
                      onChange={(e) =>
                        setStorageTargets((current) =>
                          e.target.checked ? [...current, s.target] : current.filter((v) => v !== s.target),
                        )
                      }
                    />
                    {s.label}
                  </label>
                ))}
              </fieldset>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setGrant(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await call('grant', { hash: grant.contentHash, permissions, targets, storageTargets });
                  setGrant(null);
                  notify(t(($) => $['package-security-grant-saved']));
                })
              }
            >
              {t(($) => $['package-security-grant-save'])}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
                action:
                  confirm?.manifest.packageType === 'engine-update'
                    ? t(($) => $['package-ui-remove'])
                    : t(($) => $['package-ui-uninstall']),
                name:
                  confirm?.manifest.packageType === 'character'
                    ? characterName(confirm.manifest)
                    : confirm?.manifest.name,
              })}
            </DialogTitle>
            <DialogDescription>
              {confirm?.manifest.packageType === 'engine-update'
                ? t(($) => $['package-security-remove-update'])
                : t(($) => $['package-security-remove-package'])}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await call('uninstall', { hash: confirm.contentHash, generation: view.generation });
                  setConfirm(null);
                  notify(t(($) => $['package-security-removed']));
                })
              }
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
