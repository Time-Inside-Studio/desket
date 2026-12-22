import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '../../../shared/ui/input';
import type { ChatSurface } from './types';

export function ChatModePicker({ value, disabled, onChange }: {
  value: ChatSurface;
  disabled: boolean;
  onChange: (surface: ChatSurface) => void;
}) {
  const { t } = useTranslation('group-chat');
  const modes = [
    ['desktop', t(($) => $['group-chat-desktop'])],
    ['window', t(($) => $['group-chat-text'])],
    ['scenario', t(($) => $['group-chat-scenario'])],
  ] as const;
  return (
    <fieldset
      aria-label={t(($) => $['group-chat-mode'])}
      className="inline-chat-modes mx-0 mt-0 mb-compact inline-flex flex-wrap gap-tight rounded-control border-0 bg-secondary p-tight"
      disabled={disabled}
    >
      {modes.map(([mode, label]) => (
        <label key={mode}>
          <Input
            className="peer sr-only"
            type="radio"
            name="inline-chat-mode"
            value={mode}
            checked={value === mode}
            onChange={() => onChange(mode)}
          />
          <span className="block cursor-pointer rounded-sm border border-transparent px-row py-tight transition-colors duration-(--motion-control) ease-(--motion-ease) peer-checked:border-border peer-checked:bg-card peer-checked:font-semibold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ring peer-disabled:cursor-default">
            {label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function ChatRoleGroup(props: ComponentProps<'fieldset'>) {
  return (
    <fieldset
      className="action-row inline-chat-roles mx-0 mt-section mb-row flex min-w-0 flex-wrap items-center gap-row border-0 p-0 [&>legend]:mb-tight [&>legend]:font-semibold"
      {...props}
    />
  );
}

export function ChatRoleOption(props: ComponentProps<'label'>) {
  return (
    <label
      className="inline-flex min-h-8 max-w-full cursor-pointer items-center gap-control rounded-control border border-border bg-card px-row py-compact text-body [overflow-wrap:anywhere] transition-colors duration-(--motion-control) ease-(--motion-ease) hover:bg-accent has-checked:border-primary/40 has-checked:bg-selection has-disabled:cursor-not-allowed has-disabled:opacity-60"
      {...props}
    />
  );
}
