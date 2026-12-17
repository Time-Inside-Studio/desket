import type { ComponentProps } from 'react';
import { cn } from './ui/utils';

export const settingsCardClassName =
  'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]';

export const settingsSubcardClassName =
  'settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary';

export function SettingsDetails({ className, ...props }: ComponentProps<'details'>) {
  return <details className={cn(settingsCardClassName, className)} {...props} />;
}
