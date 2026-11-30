import type { ComponentProps, ReactNode } from 'react';
import { cn } from './utils';

export function PageHeader({
  title,
  description,
  actions,
  className,
  ...props
}: Omit<ComponentProps<'header'>, 'title' | 'children'> & {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={cn('flex flex-wrap items-center justify-between gap-(--panel-gap)', className)} {...props}>
      <div className="min-w-0 space-y-2">
        <h1 className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">{title}</h1>
        {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions}
    </header>
  );
}

export function Toolbar({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-wrap items-center gap-(--control-gap)', className)} {...props} />;
}
