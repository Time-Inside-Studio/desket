import type { ComponentProps } from 'react';
import { cn } from './utils';

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  const listbox = props.multiple || (props.size ?? 0) > 1;
  return (
    <select
      data-slot={listbox ? 'native-listbox' : 'native-select'}
      className={cn(
        'min-w-0 rounded-control border border-input bg-card text-body disabled:opacity-50',
        listbox ? 'w-full p-tight' : 'h-field-control ps-row pe-action',
        className,
      )}
      {...props}
    />
  );
}
