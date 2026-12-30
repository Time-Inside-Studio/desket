import type { ComponentProps, ReactNode } from 'react';
import { renderMultilineCopy } from './tooltip';
import { cn } from './utils';

export function PageHeader({
  title,
  description,
  headingProps,
  actions,
  className,
  ...props
}: Omit<ComponentProps<'header'>, 'title' | 'children'> & {
  title: ReactNode;
  description?: ReactNode;
  headingProps?: Omit<ComponentProps<'h1'>, 'children'>;
  actions?: ReactNode;
}) {
  return (
    <header className={cn('flex flex-wrap items-center justify-between gap-panel', className)} {...props}>
      <div className="min-w-0 space-y-tight">
        <h1
          {...headingProps}
          className={cn('text-title leading-tight font-semibold tracking-tight', headingProps?.className)}
        >
          {title}
        </h1>
        {description && (
          <p className="max-w-prose text-caption leading-relaxed whitespace-pre-line text-muted-foreground">
            {renderMultilineCopy(description)}
          </p>
        )}
      </div>
      {actions}
    </header>
  );
}

export function Toolbar({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-wrap items-center gap-control', className)} {...props} />;
}

export function PageToolbar({
  className,
  summary,
  children,
  ...props
}: ComponentProps<'div'> & { summary?: ReactNode }) {
  return (
    <Toolbar
      className={cn(
        'platform-surface page-toolbar min-w-0 justify-between rounded-panel border border-border bg-card px-inset py-row text-card-foreground',
        className,
      )}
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
      className={cn(
        'empty-state col-span-full flex flex-col items-center gap-control rounded-panel border border-border bg-card p-wide text-center text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

const noticeColors = {
  neutral: 'border-border bg-card text-card-foreground',
  warning: 'border-warning/30 bg-warning-soft text-warning',
  error: 'border-destructive/30 bg-destructive-soft text-destructive-soft-foreground',
};

export function Notice({
  tone = 'neutral',
  className,
  role = tone === 'error' ? 'alert' : 'status',
  ...props
}: ComponentProps<'div'> & { tone?: keyof typeof noticeColors }) {
  return (
    <div
      role={role}
      className={cn(
        'min-w-0 rounded-panel border px-panel py-field text-body wrap-anywhere',
        noticeColors[tone],
        className,
      )}
      {...props}
    />
  );
}
