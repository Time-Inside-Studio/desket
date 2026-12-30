import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { NativeSelect } from '../../../shared/ui/native-select';
import { ActionRow } from '../../../shared/ui/page-layout';
import { Input } from '../../../shared/ui/input';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../../shared/ui/card';
import { packageCommand as call } from '../api';
import type { PackageActionProps } from './inventory';
import { packageMaintenanceReasons, packageIntegrity, translateKnown } from '../../../shared/dynamic-selectors';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../../shared/ui/dialog';
import { consumePreview } from './preview';

type BackupRecord = {
  contentHash: string;
  manifest: { packageType: string; name: string; version: string };
};
type BackupPlan = {
  token: string;
  packageId: string;
  publisherId: string;
  dataVersion: number;
  resetTaskSchedules: boolean;
  reason: string;
};
type PendingBackup = {
  token: string;
  packageId?: string;
  publisherId?: string;
  integrity: string;
  referenced: boolean;
  resetTaskSchedules: boolean;
};

export function PluginBackupExport({
  view,
  act,
  busy,
  notify,
}: PackageActionProps & {
  view: { records: BackupRecord[]; generation: number } | null;
}) {
  const { t } = useTranslation();
  const [hash, setHash] = useState(''),
    [plan, setPlan] = useState<BackupPlan | null>(null),
    [ack, setAck] = useState(false);
  const plugins = (view?.records || []).filter((record) => record.manifest.packageType === 'function-plugin');
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t(($) => $['package-maintenance-backup-title'])}</CardTitle>
          <CardDescription>{t(($) => $['package-maintenance-backup-help'])}</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionRow>
            <NativeSelect
              aria-label={t(($) => $['package-maintenance-choose-plugin'])}
              value={hash}
              disabled={busy}
              onChange={(e) => setHash(e.target.value)}
            >
              <option value="">{t(($) => $['package-maintenance-choose-version'])}</option>
              {plugins.map((record) => (
                <option key={record.contentHash} value={record.contentHash}>
                  {record.manifest.name} / {record.manifest.version}
                </option>
              ))}
            </NativeSelect>
            <Button
              variant="outline"
              disabled={busy || !plugins.some((record) => record.contentHash === hash)}
              onClick={() =>
                act(async () => {
                  const r = await call('plugin-data-export', { hash, generation: view!.generation });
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
          </ActionRow>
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
                  await consumePreview('plugin-data-restore', { token: plan!.token, ack: true }, () => setPlan(null));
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
export function PluginBackupPending({ act, busy, notify }: PackageActionProps) {
  const { t } = useTranslation();
  const [items, setItems] = useState<PendingBackup[] | null>(null),
    [unmarked, setUnmarked] = useState(0),
    [temporaryWrites, setTemporaryWrites] = useState(0),
    [selected, setSelected] = useState<PendingBackup | null>(null),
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
          {items?.map((item) => (
            <ActionRow key={item.token}>
              <span>
                {item.packageId || t(($) => $['package-maintenance-unknown-plugin'])} /{' '}
                {item.publisherId || t(($) => $['package-maintenance-unknown-publisher'])} /{' '}
                {translateKnown(
                  t,
                  packageIntegrity,
                  item.integrity,
                  t(($) => $['package-maintenance-unknown-state']),
                )}{' '}
                /{' '}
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
            </ActionRow>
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
            {selected?.packageId} / {selected?.publisherId}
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
                  await consumePreview('plugin-data-retry', { token: selected!.token, ack: true }, () => {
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
