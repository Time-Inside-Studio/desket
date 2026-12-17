// shadcn/ui new-york-v4; MIT. See ../../main/platform/components/shadcn-LICENSE.txt.
import * as React from 'react';
import { cn } from './utils';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  const nativeControl = type === 'checkbox' || type === 'radio' || type === 'range' || type === 'color';
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        nativeControl
          ? 'shrink-0 accent-primary disabled:opacity-50'
          : 'h-9 w-full min-w-0 rounded-control border border-input bg-card px-field py-tight text-sm outline-none selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
