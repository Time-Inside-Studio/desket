import type { ComponentProps, ReactNode } from 'react';
import { cn } from './utils';

export function Field({ label, className, children, ...props }: ComponentProps<'label'> & { label: ReactNode }) {
  return (
    <label data-slot="field" className={cn('my-3 flex min-w-0 flex-col gap-1.5', className)} {...props}>
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
