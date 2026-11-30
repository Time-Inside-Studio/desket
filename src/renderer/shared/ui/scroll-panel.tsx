import type { ComponentProps } from 'react';
import { ScrollArea } from './scroll-area';
import { cn } from './utils';

export function ScrollPanel({ className, label, children, ...props }: ComponentProps<'aside'> & { label: string }) {
  return (
    <aside className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden', className)} {...props}>
      <ScrollArea
        className="flex-1"
        viewport={{ role: 'region', 'aria-label': label, className: 'overscroll-contain' }}
      >
        <div className="box-border flex min-h-full flex-col p-(--panel-padding) pe-[calc(var(--panel-padding)+5px)]">
          {children}
        </div>
      </ScrollArea>
    </aside>
  );
}
