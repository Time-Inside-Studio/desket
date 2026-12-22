// shadcn/ui new-york-v4; MIT. See ../../main/platform/components/shadcn-LICENSE.txt.
import * as React from 'react';
import { Search } from 'lucide-react';
import { cn } from './utils';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  const nativeControl = type === 'checkbox' || type === 'radio' || type === 'range' || type === 'color';
  return (
    <input
      type={type}
      data-slot={type === 'checkbox' && props.role !== 'switch' ? 'checkbox' : 'input'}
      className={cn(
        nativeControl
          ? 'shrink-0 accent-primary disabled:opacity-50'
          : 'h-field-control w-full min-w-0 rounded-control border border-input bg-card px-field py-tight text-body outline-none selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-body file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20',
        className,
      )}
      {...props}
    />
  );
}

function SearchInput({
  className,
  wrapperClassName,
  children,
  type = 'search',
  ...props
}: React.ComponentProps<'input'> & { wrapperClassName?: string }) {
  return (
    <div className={cn('relative flex min-w-0 items-center', wrapperClassName)}>
      <Search aria-hidden="true" className="pointer-events-none absolute start-field size-4 text-muted-foreground" />
      <Input {...props} type={type} className={cn('ps-9', className)} />
      {children}
    </div>
  );
}

export { Input, SearchInput };
