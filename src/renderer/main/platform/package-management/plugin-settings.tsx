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
import { Field } from '../../../shared/ui/field';
import { Input } from '../../../shared/ui/input';
import { NativeSwitch } from '../../../shared/ui/switch';
import { packageCommand } from '../api';
import type { PackageActionProps } from './inventory';

type SettingValue = string | number | boolean;
export type PluginDraft = {
  id: string;
  title: string;
  hash: string;
  revision: string;
  fields: { key: string; type: 'integer' | 'boolean' | 'string'; title: string }[];
  values: Record<string, SettingValue>;
  invalidKeys?: string[];
};

export function PluginSettingsDialog({
  draft,
  close,
  act,
  busy,
  notify,
}: PackageActionProps & {
  draft: PluginDraft;
  close: () => void;
}) {
  const { t } = useTranslation(['package-security', 'translation']);
  const [values, setValues] = useState(draft.values);
  function change(key: string, value: SettingValue) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }
  function save() {
    return act(async () => {
      const submitted = { ...values };
      for (const field of draft.fields) {
        if (field.type !== 'integer') continue;
        const value = String(submitted[field.key]).trim();
        if (!value || !Number.isInteger(Number(value))) throw Error(t(($) => $['package-security-integer']));
        submitted[field.key] = Number(value);
      }
      await packageCommand('plugin-settings-save', {
        hash: draft.hash,
        id: draft.id,
        revision: draft.revision,
        values: submitted,
      });
      close();
      notify(t(($) => $['package-security-settings-saved']));
    });
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft.title}</DialogTitle>
          <DialogDescription>{t(($) => $['package-security-settings-help'])}</DialogDescription>
        </DialogHeader>
        {!!draft.invalidKeys?.length && <p role="alert">{t(($) => $['package-security-invalid-settings'])}</p>}
        {draft.fields.map((field) => (
          <Field
            key={field.key}
            label={field.title}
            className={field.type === 'boolean' ? 'flex-row items-center justify-between' : ''}
          >
            {field.type === 'boolean' ? (
              <NativeSwitch
                checked={values[field.key] === true}
                disabled={busy}
                onChange={(event) => change(field.key, event.currentTarget.checked)}
              />
            ) : (
              <Input
                type={field.type === 'integer' ? 'number' : 'text'}
                disabled={busy}
                maxLength={field.type === 'string' ? 200 : undefined}
                value={String(values[field.key] ?? '')}
                onChange={(event) => change(field.key, event.currentTarget.value)}
              />
            )}
          </Field>
        ))}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            {t(($) => $['core-common-cancel'], { ns: 'translation' })}
          </Button>
          <Button disabled={busy} onClick={save}>
            {t(($) => $['package-security-settings-save'])}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
