import type { ComponentProps, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from './utils';

export function Collapsible({
  className,
  label,
  children,
  ...props
}: ComponentProps<'details'> & { label: ReactNode }) {
  return (
    <details data-slot="collapsible" className={cn('min-w-0', className)} {...props}>
      <summary data-slot="collapsible-trigger" className="flex min-h-8 list-none items-center gap-1.5 px-1.5 py-1">
        <ChevronRight className="size-[15px] shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </summary>
      <div data-slot="collapsible-content" className="py-1.5">
        {children}
      </div>
    </details>
  );
}
