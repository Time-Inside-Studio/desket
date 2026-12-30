import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../shared/ui/dialog';
import { Input } from '../../../shared/ui/input';
import { packageCommand } from '../api';
import type { PackageInventoryView, PackageRecord } from './inventory';

type GrantRecord = Pick<PackageRecord, 'contentHash' | 'manifest'>;
type GrantScopes = Pick<PackageInventoryView, 'targets' | 'storageScopes'>;

export function usePackageGrant() {
  const [grant, setGrant] = useState<GrantRecord | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [targets, setTargets] = useState<string[]>([]);
  const [storageTargets, setStorageTargets] = useState<string[]>([]);
  function open(record: GrantRecord) {
    setGrant(record);
    setPermissions([]);
    setTargets([]);
    setStorageTargets([]);
  }
  return { grant, setGrant, permissions, setPermissions, targets, setTargets, storageTargets, setStorageTargets, open };
}

function TaskPermissions({ manifest, enabled }: { manifest?: GrantRecord['manifest']; enabled: boolean }) {
  const { t } = useTranslation('package-maintenance');
  const tasks = (manifest?.contributions || []).filter((contribution) => contribution.kind === 'task');
  if (!enabled || !tasks.length) return null;
  return (
    <fieldset className="package-task-permissions [overflow-wrap:anywhere]">
      <legend>{t(($) => $['package-maintenance-tasks'])}</legend>
      {tasks.map((task) => (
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

export function GrantDialog({
  state,
  view,
  busy,
  act,
  notify,
}: {
  state: ReturnType<typeof usePackageGrant>;
  view: GrantScopes | null;
  busy: boolean;
  act: (action: () => Promise<void>) => Promise<void>;
  notify: (text: string, error?: boolean) => void;
}) {
  const { t } = useTranslation(['package-security', 'translation']);
  const { grant, setGrant, permissions, setPermissions, targets, setTargets, storageTargets, setStorageTargets } =
    state;
  return (
    <Dialog
      open={!!grant}
      onOpenChange={(open) => {
        if (!open && !busy) setGrant(null);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(($) => $['package-security-grant-title'], { name: grant?.manifest.name })}</DialogTitle>
          <DialogDescription>{t(($) => $['package-security-grant-help'])}</DialogDescription>
        </DialogHeader>
        <div className="min-w-0">
          {grant?.manifest.permissions?.map((permission) => (
            <label className="package-permission grid grid-cols-[20px_1fr] gap-control py-row" key={permission.id}>
              <Input
                type="checkbox"
                checked={permissions.includes(permission.id)}
                onChange={(event) =>
                  setPermissions(
                    event.target.checked
                      ? [...permissions, permission.id]
                      : permissions.filter((value) => value !== permission.id),
                  )
                }
              />
              {permission.id}
              {permission.required
                ? t(($) => $['package-security-required'])
                : t(($) => $['package-security-optional'])}
              <span>{permission.purpose}</span>
              {permission.origins && permission.origins.length > 0 && (
                <small>{t(($) => $['package-security-origins'], { origins: permission.origins.join('、') })}</small>
              )}
            </label>
          ))}
          <TaskPermissions manifest={grant?.manifest} enabled={permissions.includes('task.run')} />
          {(permissions.includes('state.read') || permissions.includes('interaction.handle')) && (
            <fieldset>
              <legend>{t(($) => $['package-security-state-scope'])}</legend>
              {view?.targets.map((target) => (
                <label key={target}>
                  <Input
                    type="checkbox"
                    checked={targets.includes(target)}
                    onChange={(event) =>
                      setTargets(
                        event.target.checked ? [...targets, target] : targets.filter((value) => value !== target),
                      )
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
              {view?.storageScopes?.map((scope) => (
                <label key={scope.target}>
                  <Input
                    type="checkbox"
                    checked={storageTargets.includes(scope.target)}
                    onChange={(event) =>
                      setStorageTargets((current) =>
                        event.target.checked
                          ? [...current, scope.target]
                          : current.filter((value) => value !== scope.target),
                      )
                    }
                  />
                  {scope.label}
                </label>
              ))}
            </fieldset>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => setGrant(null)}>
            {t(($) => $['core-common-cancel'], { ns: 'translation' })}
          </Button>
          <Button
            disabled={busy}
            onClick={() =>
              act(async () => {
                if (!grant) return;
                await packageCommand('grant', { hash: grant.contentHash, permissions, targets, storageTargets });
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
  );
}
