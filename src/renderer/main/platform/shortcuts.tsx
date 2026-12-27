import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  defaultShortcuts,
  formatShortcut,
  shortcutKeys,
  shortcutModifiers,
  validShortcut,
  type ShortcutAction,
  type ShortcutBindings,
  type ShortcutStatuses,
} from '../../../shared/contracts/desktop-shortcuts';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '../../shared/ui/dialog';
import { NativeSelect } from '../../shared/ui/native-select';
import { settings } from './api';

function ShortcutEditor({
  action,
  names,
  bindings,
  mac,
  retry,
}: {
  action: ShortcutAction;
  names: Record<ShortcutAction, string>;
  bindings: ShortcutBindings;
  mac: boolean;
  retry: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(bindings[action]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const parts = draft.split('+');
  const key = parts.pop()!;
  const conflict = (Object.keys(bindings) as ShortcutAction[]).find((id) => id !== action && bindings[id] === draft);
  const modifierLabels = mac
    ? { Control: '⌃ Control', Alt: '⌥ Option', Shift: '⇧ Shift', Meta: '⌘ Command' }
    : { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' };
  const unchanged = draft === bindings[action];
  function change(value: string) {
    setDraft(value);
    setError('');
  }
  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      await settings('shortcut-save', { action, accelerator: draft, previous: bindings[action] });
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  }
  const edit = t(($) => $['core-shortcuts-edit']);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        if (next) change(bindings[action]);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="compact" className="ms-control" aria-label={edit + ' · ' + names[action]}>
          {edit}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pe-action">{names[action]}</DialogTitle>
        <DialogDescription>
          {mac ? t(($) => $['core-shortcuts-choose-mac']) : t(($) => $['core-shortcuts-choose'])}
        </DialogDescription>
        <div className="flex flex-wrap items-center gap-control">
          {shortcutModifiers.map((modifier) => {
            const selected = parts.includes(modifier);
            return (
              <Button
                key={modifier}
                size="sm"
                variant={selected ? 'default' : 'outline'}
                disabled={saving}
                aria-pressed={selected}
                onClick={() => {
                  const next = shortcutModifiers.filter((name) =>
                    name === modifier ? !selected : parts.includes(name),
                  );
                  change([...next, key].join('+'));
                }}
              >
                {modifierLabels[modifier]}
              </Button>
            );
          })}
          <NativeSelect
            aria-label={t(($) => $['core-shortcuts-key'])}
            value={key}
            disabled={saving}
            onChange={(event) => change([...parts, event.target.value].join('+'))}
          >
            {shortcutKeys.map((value) => (
              <option key={value} value={value}>
                {formatShortcut(value, mac)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div aria-live="polite" className="text-body font-medium">
          {formatShortcut(draft, mac)}
          {conflict && (
            <p className="text-warning">{t(($) => $['core-shortcuts-conflict'], { action: names[conflict] })}</p>
          )}
          {error && <p className="text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={saving} onClick={() => change(defaultShortcuts(mac)[action])}>
            {t(($) => $['core-shortcuts-reset'])}
          </Button>
          <Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>
            {t(($) => $['core-common-cancel'])}
          </Button>
          <Button disabled={saving || !!conflict || !validShortcut(draft) || (unchanged && !retry)} onClick={save}>
            {unchanged && retry ? t(($) => $['core-common-retry']) : t(($) => $['core-common-save'])}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Shortcuts({
  mac = false,
  bindings = defaultShortcuts(mac),
  status = {},
}: {
  mac?: boolean;
  bindings?: ShortcutBindings;
  status?: ShortcutStatuses;
}) {
  const { t } = useTranslation();
  const names = {
    visibility: t(($) => $['core-shortcuts-visibility']),
    quickChat: t(($) => $['core-shortcuts-chat']),
    focus: t(($) => $['core-shortcuts-focus']),
    appearance: t(($) => $['core-shortcuts-appearance']),
    navigation: t(($) => $['core-shortcuts-nav']),
  };
  const labels = {
    ready: t(($) => $['core-shortcuts-ready']),
    idle: t(($) => $['core-shortcuts-idle']),
    pending: t(($) => $['core-shortcuts-pending']),
    unavailable: t(($) => $['core-shortcuts-unavailable']),
  };
  const alternatives = {
    visibility: t(($) => $['core-shortcuts-alt-visibility']),
    quickChat: t(($) => $['core-shortcuts-alt-chat']),
    focus: t(($) => $['core-shortcuts-alt-focus']),
    appearance: t(($) => $['core-shortcuts-alt-appearance']),
  };
  const groups = [
    {
      title: t(($) => $['core-shortcuts-all']),
      actions: ['visibility'],
      description: t(($) => $['core-shortcuts-help']),
    },
    {
      title: t(($) => $['core-shortcuts-current']),
      description: t(($) => $['core-shortcuts-target']),
      actions: ['quickChat', 'focus', 'appearance'],
    },
    {
      title: t(($) => $['core-shortcuts-main']),
      actions: ['navigation'],
    },
  ] as const;
  return (
    <div className="grid min-w-0 gap-panel">
      {groups.map((group) => {
        const { title, actions } = group;
        return (
          <section key={title} className="rounded-panel border border-border bg-card px-inset py-field">
            <h2 className="text-heading font-semibold">{title}</h2>
            <dl className="m-0 divide-y divide-border">
              {actions.map((action) => {
                const shortcut = bindings[action];
                const state = action === 'navigation' ? undefined : (status[shortcut] ?? 'idle');
                return (
                  <div key={action} className="flex flex-wrap items-center justify-between gap-control py-row">
                    <dt className="flex flex-wrap items-center gap-control text-body">
                      {names[action]}
                      {state && (
                        <Badge
                          variant={state === 'unavailable' ? 'warning' : state === 'ready' ? 'success' : 'secondary'}
                        >
                          {labels[state]}
                        </Badge>
                      )}
                    </dt>
                    <dd
                      className="m-0 inline-flex flex-wrap items-center gap-tight"
                      aria-label={mac ? shortcut.replace('Alt', 'Option').replace('Meta', 'Command') : shortcut}
                    >
                      {shortcut.split('+').map((key) => (
                        <kbd
                          key={key}
                          className="min-w-6 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center font-sans text-caption shadow-sm"
                        >
                          {formatShortcut(key, mac)}
                        </kbd>
                      ))}
                      <ShortcutEditor
                        action={action}
                        names={names}
                        bindings={bindings}
                        mac={mac}
                        retry={state === 'unavailable'}
                      />
                    </dd>
                    {state === 'unavailable' && action !== 'navigation' && (
                      <dd role="status" className="m-0 w-full text-caption leading-relaxed text-muted-foreground">
                        {alternatives[action]}
                      </dd>
                    )}
                  </div>
                );
              })}
            </dl>
            {'description' in group && (
              <p className="m-0 text-caption leading-relaxed text-muted-foreground">{group.description}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
