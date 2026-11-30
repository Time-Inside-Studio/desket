import type { ReactNode } from 'react';
import { createWindowView } from './window-view';

type Option = { value: string; label: string; disabled?: boolean; hidden?: boolean };
const options = createWindowView<Record<string, Option[]>>({});

export function publishOptions(id: string, entries: Option[]) {
  options.publishSync({ ...options.read(), [id]: entries });
}

export function WindowOptions({ id, fallback }: { id: string; fallback?: ReactNode }) {
  const entries = options.useSnapshot()[id];
  return entries
    ? entries.map(({ value, label, disabled, hidden }) => (
        <option key={value} value={value} disabled={disabled} hidden={hidden}>
          {label}
        </option>
      ))
    : fallback;
}

declare global {
  interface Window {
    renderWindowOptions: typeof publishOptions;
  }
}
