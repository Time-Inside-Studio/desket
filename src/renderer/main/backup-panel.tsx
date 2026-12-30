import { SettingsDetails } from '../shared/settings-surfaces';
import { ActionRow } from '../shared/ui/page-layout';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { backupGroups, backupMessages, translateKnown } from '../shared/dynamic-selectors';
import { registerBackupResources } from '../shared/locales/backup';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import {
  CHARACTER_BACKUP_GROUPS,
  type CharacterBackupGroup,
  type CharacterBackupRequest,
} from '../../shared/contracts/character-backup';

registerBackupResources();
const groups = CHARACTER_BACKUP_GROUPS;
type BackupFile = { path: string; group: CharacterBackupGroup; overwrite: boolean };

export function restoreSelection(files: BackupFile[], selected: CharacterBackupGroup[]) {
  const included = files.filter((file) => selected.includes(file.group));
  const overwrite = included.filter((file) => file.overwrite).length;
  return { included, overwrite, added: included.length - overwrite, skipped: files.length - included.length };
}
type BackupApi = {
  data(...request: CharacterBackupRequest): Promise<{ error?: string; cancelled?: boolean }>;
  confirm(message: string): Promise<boolean>;
};

export function BackupPanel() {
  const { t } = useTranslation();
  const api = (window as Window & { desket?: BackupApi }).desket;
  const [selected, setSelected] = useState<CharacterBackupGroup[]>(() => [...groups]);
  const [preview, setPreview] = useState<{ token: string; files: BackupFile[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<{ key: string; vars?: object } | null>(null);
  const [status, setStatus] = useState<{ key?: string; text?: string; vars?: object } | null>(null);
  const version = useRef(0);

  if (!api?.data) return null;
  const { included, overwrite, added, skipped } = restoreSelection(preview?.files ?? [], selected);
  const impact = t(($) => $['backup-impact'], { overwrite, added, skipped });

  async function run<T>(...request: CharacterBackupRequest) {
    const result = await api.data(...request);
    if (result.error) throw Error(result.error);
    return result as T & typeof result;
  }

  async function task(action: () => Promise<void>) {
    if (busy) return;
    version.current++;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setStatus({ text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function inspect() {
    if (busy || preview) return;
    const request = ++version.current;
    void run<{ files: BackupFile[]; bytes: number }>('inventory')
      .then((result) => {
        if (request === version.current)
          setSummary({ key: 'inventory', vars: { count: result.files.length, size: mb(result.bytes) } });
      })
      .catch((error: Error) => {
        if (request === version.current) setStatus({ text: error.message });
      });
  }

  const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(2);
  return (
    <SettingsDetails
      id="data-options"
      onToggle={(event) => {
        if (event.currentTarget.open) inspect();
      }}
      heading={t(($) => $['backup-title'])}
      description={t(($) => $['backup-subtitle'])}
      expandLabel={t(($) => $['backup-expand'])}
    >
      <div className="settings-content">
        <p className="help">{t(($) => $['backup-help'])}</p>
        <fieldset disabled={busy}>
          <legend>{t(($) => $['backup-select'])}</legend>
          {groups.map((id) => (
            <Label key={id} className="check">
              <Input
                type="checkbox"
                value={id}
                checked={selected.includes(id)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setSelected((previous) => (checked ? [...previous, id] : previous.filter((group) => group !== id)));
                }}
              />
              {translateKnown(t, backupGroups, id, id)}
            </Label>
          ))}
        </fieldset>
        <ActionRow className="row justify-between">
          <Button
            variant="ghost"
            type="button"
            id="data-export"
            disabled={busy || !selected.length}
            onClick={() =>
              void task(async () => {
                const result = await run('export', { groups: selected });
                setStatus({ key: result.cancelled ? 'cancelled' : 'exported' });
              })
            }
          >
            {t(($) => $['backup-export'])}
          </Button>
          <Button
            variant="ghost"
            type="button"
            id="data-preview"
            disabled={busy}
            onClick={() =>
              void task(async () => {
                setPreview(null);
                setSummary(null);
                const result = await run<{ token: string; created: string; files: BackupFile[]; bytes: number }>(
                  'preview',
                );
                if (result.cancelled) return;
                setPreview({ token: result.token, files: result.files });
                setSummary({
                  key: 'previewSummary',
                  vars: { created: result.created, count: result.files.length, size: mb(result.bytes) },
                });
              })
            }
          >
            {t(($) => $['backup-preview'])}
          </Button>
          <Button
            variant="ghost"
            type="button"
            id="data-restore"
            disabled={busy || !preview || !included.length}
            onClick={() =>
              void task(async () => {
                if (!(await api.confirm(impact + ' ' + t(($) => $['backup-confirm'])))) return;
                const result = await run<{ files: number }>('restore', { token: preview.token, groups: selected });
                setPreview(null);
                setStatus({ key: 'restored', vars: { count: result.files } });
              })
            }
          >
            {t(($) => $['backup-restore'])}
          </Button>
        </ActionRow>
        <p id="data-summary" className="help">
          {summary && translateKnown(t, backupMessages, summary.key, summary.key, summary.vars)}
        </p>
        <p id="data-status" className="help" role="status">
          {status?.key ? translateKnown(t, backupMessages, status.key, status.key, status.vars) : status?.text}
        </p>
        {preview && (
          <p role="status" className={overwrite ? 'text-destructive' : 'text-muted-foreground'}>
            {impact}
          </p>
        )}
        <ul id="data-files">
          {included.slice(0, 50).map((file: BackupFile) => (
            <li key={file.path} className="wrap-anywhere">
              {file.path}
              {file.overwrite ? t(($) => $['backup-overwrite']) : t(($) => $['backup-new'])}
            </li>
          ))}
          {included.length > 50 && <li>{t(($) => $['backup-remaining'], { count: included.length })}</li>}
        </ul>
      </div>
    </SettingsDetails>
  );
}
