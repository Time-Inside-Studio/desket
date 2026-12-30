import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '../../../shared/ui/input';
import type { ChatSurface } from './types';

function ModeIllustration({ mode }: { mode: ChatSurface }) {
  if (mode === 'desktop') {
    return (
      <svg viewBox="0 0 64 36" className="h-8 w-14 shrink-0 text-current" aria-hidden="true">
        <rect
          x="3"
          y="3"
          width="58"
          height="30"
          rx="5"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.35"
          strokeWidth="1.3"
        />
        <circle
          cx="20"
          cy="24"
          r="4.5"
          fill="currentColor"
          fillOpacity="0.35"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <rect x="11" y="8" width="18" height="8" rx="3" fill="currentColor" fillOpacity="0.2" />
        <circle
          cx="44"
          cy="24"
          r="4.5"
          fill="currentColor"
          fillOpacity="0.35"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <rect x="35" y="10" width="18" height="8" rx="3" fill="currentColor" fillOpacity="0.2" />
      </svg>
    );
  }
  if (mode === 'window') {
    return (
      <svg viewBox="0 0 64 36" className="h-8 w-14 shrink-0 text-current" aria-hidden="true">
        <rect
          x="5"
          y="4"
          width="54"
          height="28"
          rx="5"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.35"
          strokeWidth="1.3"
        />
        <line x1="21" y1="5" x2="21" y2="31" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.2" />
        <rect x="26" y="9" width="22" height="5" rx="2.5" fill="currentColor" fillOpacity="0.28" />
        <rect x="32" y="17" width="22" height="5" rx="2.5" fill="currentColor" fillOpacity="0.55" />
        <rect x="26" y="25" width="16" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 36" className="h-8 w-14 shrink-0 text-current" aria-hidden="true">
      <rect
        x="4"
        y="3"
        width="56"
        height="30"
        rx="5"
        fill="currentColor"
        fillOpacity="0.1"
        stroke="currentColor"
        strokeOpacity="0.4"
        strokeWidth="1.3"
      />
      <path d="M6 22l14-8 12 6 14-9 12 11" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" />
      <circle cx="24" cy="18" r="4" fill="currentColor" fillOpacity="0.5" />
      <circle cx="40" cy="18" r="4" fill="currentColor" fillOpacity="0.5" />
      <rect x="8" y="24" width="48" height="6" rx="2.5" fill="currentColor" fillOpacity="0.3" />
    </svg>
  );
}

export function ChatModePicker({
  value,
  disabled,
  onChange,
}: {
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
      className="inline-chat-modes mx-0 mt-0 mb-compact inline-flex flex-wrap gap-compact rounded-panel border-0 bg-secondary/75 p-compact"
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
          <span className="flex cursor-pointer flex-col items-center gap-1 rounded-control border border-transparent px-field py-control text-caption transition-colors duration-(--motion-control) ease-(--motion-ease) peer-checked:border-primary/45 peer-checked:bg-card peer-checked:font-semibold peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ring peer-disabled:cursor-default">
            <ModeIllustration mode={mode} />
            <span className="text-foreground">{label}</span>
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
