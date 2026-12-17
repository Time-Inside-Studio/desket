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
    <header className={cn('flex flex-wrap items-center justify-between gap-panel', className)} {...props}>
      <div className="min-w-0 space-y-2">
        <h1 className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">{title}</h1>
        {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions}
    </header>
  );
}

export function Toolbar({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-wrap items-center gap-control', className)} {...props} />;
}

export function PageToolbar({ className, summary, children, ...props }: ComponentProps<'div'> & { summary?: ReactNode }) {
  return (
    <Toolbar
      className={cn('platform-surface page-toolbar min-w-0 justify-between rounded-panel border border-border bg-card px-inset py-row text-card-foreground', className)}
      {...props}
    >
      {summary != null && (
        <span className="page-toolbar-summary flex-auto text-body text-muted-foreground tabular-nums">{summary}</span>
      )}
      {children}
    </Toolbar>
  );
}

export function ActionRow({ className, ...props }: ComponentProps<'div'>) {
  return <Toolbar className={cn('action-row mt-section mb-row gap-row', className)} {...props} />;
}

export function EmptyState({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('empty-state col-span-full flex flex-col items-center gap-control rounded-panel border border-border bg-card p-wide text-center text-muted-foreground', className)}
      {...props}
    />
  );
}
