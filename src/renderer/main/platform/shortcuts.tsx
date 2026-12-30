import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, Keyboard, PanelLeft } from 'lucide-react';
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
import { MultilineCopy } from '../../shared/ui/tooltip';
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
        <Button variant="outline" size="compact" className="ms-control" aria-label={edit + ' / ' + names[action]}>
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
      icon: Eye,
      title: t(($) => $['core-shortcuts-all']),
      actions: ['visibility'],
      description: t(($) => $['core-shortcuts-help']),
    },
    {
      icon: Keyboard,
      title: t(($) => $['core-shortcuts-current']),
      description: t(($) => $['core-shortcuts-target']),
      actions: ['quickChat', 'focus', 'appearance'],
    },
    {
      icon: PanelLeft,
      title: t(($) => $['core-shortcuts-main']),
      actions: ['navigation'],
    },
  ] as const;
  return (
    <div className="grid min-w-0 content-start gap-panel">
      {groups.map((group) => {
        const { title, actions, icon: Icon } = group;
        return (
          <section
            key={title}
            className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
          >
            <div className="settings-section-heading mb-field">
              <h2 className="flex items-center gap-compact text-heading font-semibold tracking-tight">
                <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{title}</span>
              </h2>
              {'description' in group && (
                <MultilineCopy
                  text={group.description}
                  className="mt-1 max-w-[68ch] text-caption leading-relaxed text-muted-foreground"
                />
              )}
            </div>
            <dl className="m-0 divide-y divide-border/75">
              {actions.map((action) => {
                const shortcut = bindings[action];
                const state = action === 'navigation' ? undefined : (status[shortcut] ?? 'idle');
                return (
                  <div
                    key={action}
                    className="flex flex-wrap items-center justify-between gap-control py-row first:pt-0 last:pb-0"
                  >
                    <dt className="flex flex-wrap items-center gap-control text-body font-medium text-foreground">
                      <span>{names[action]}</span>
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
                          className="min-w-6 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center font-sans text-caption shadow-2xs"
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
          </section>
        );
      })}
    </div>
  );
}
