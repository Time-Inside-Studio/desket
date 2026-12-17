import type { ComponentProps } from 'react';
import { cn } from './ui/utils';

export const settingsCardClassName =
  'settings-card settings-details mb-panel scroll-mt-[100px] overflow-hidden rounded-panel border border-border bg-card p-0';

export const settingsSubcardClassName =
  'settings-subcard mb-row rounded-control border border-border bg-secondary px-field py-row';

export function SettingsDetails({ className, ...props }: ComponentProps<'details'>) {
  return <details className={cn(settingsCardClassName, className)} {...props} />;
}
