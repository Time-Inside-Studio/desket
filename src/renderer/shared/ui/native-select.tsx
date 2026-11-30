import type { ComponentProps } from 'react';
import { cn } from './utils';

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      data-slot="native-select"
      className={cn('h-9 min-w-0 rounded-md border border-input bg-card px-2 text-sm disabled:opacity-50', className)}
      {...props}
    />
  );
}
