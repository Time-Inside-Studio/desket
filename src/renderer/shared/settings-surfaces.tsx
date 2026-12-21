import { useCompanionText } from './companion-text';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './ui/utils';

export const settingsCardClassName =
  'settings-card min-w-0 scroll-mt-panel rounded-panel border border-border bg-card p-inset text-card-foreground shadow-raised';

export const settingsSubcardClassName =
  'settings-subcard mb-field min-w-0 rounded-control border border-border bg-surface-subtle px-field py-row last:mb-0';

export function SettingsDetails({
  className,
  heading,
  description,
  expandLabel,
  children,
  ...props
}: ComponentProps<'details'> & { heading: ReactNode; description: ReactNode; expandLabel?: string }) {
  const text = useCompanionText();
  return (
    <details className={cn(settingsCardClassName, 'settings-details overflow-hidden p-0', className)} {...props}>
      <summary>
        <span>
          <b>{heading}</b>
          <small>{description}</small>
        </span>
        <i aria-hidden="true" data-collapse-label={text(($) => $['companion-collapse'])}>
          {expandLabel ?? text(($) => $['companion-expand'])}
        </i>
      </summary>
      {children}
    </details>
  );
}
