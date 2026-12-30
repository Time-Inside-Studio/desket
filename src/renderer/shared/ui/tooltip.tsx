'use client';

import * as React from 'react';
import { Info } from 'lucide-react';
import { Tooltip as TooltipPrimitive } from 'radix-ui';
import { Button } from './button';
import { cn } from './utils';

function TooltipProvider({
  delayDuration = 250,
  skipDelayDuration = 300,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
      {...props}
    />
  );
}

function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
}

function TooltipTrigger({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

function renderMultilineCopy(content: React.ReactNode): React.ReactNode {
  if (typeof content !== 'string' || !content.includes('\n')) return content;
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length <= 1) return lines[0] ?? content;
  return (
    <span className="grid gap-1 text-start">
      {lines.map((line, index) => {
        const match = /^([^：:\n]{1,20}[：:])\s*(.+)$/.exec(line);
        if (match) {
          const [, prefix, body] = match;
          return (
            <span key={index} className="block">
              <strong className="font-semibold text-foreground">{prefix}</strong>
              {prefix.endsWith(':') ? ' ' : ''}
              {body}
            </span>
          );
        }
        return (
          <span key={index} className="block">
            {line}
          </span>
        );
      })}
    </span>
  );
}

function MultilineCopy({
  text,
  children,
  className,
}: {
  text?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  const rendered = renderMultilineCopy(text ?? children);
  return className ? <span className={cn('block', className)}>{rendered}</span> : <>{rendered}</>;
}

function TooltipContent({
  className,
  sideOffset = 6,
  collisionPadding = 10,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'z-50 max-w-[min(23rem,calc(100vw-24px))] rounded-control border border-border bg-popover px-control py-tight text-caption leading-relaxed whitespace-pre-line text-popover-foreground shadow-popover [overflow-wrap:anywhere] outline-none select-text',
          className,
        )}
        {...props}
      >
        {renderMultilineCopy(children)}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

function InfoTip({
  label,
  content,
  ariaLabel,
  className,
  side = 'top',
  align = 'center',
}: {
  label: string;
  content: React.ReactNode;
  ariaLabel?: string;
  className?: string;
  side?: React.ComponentProps<typeof TooltipPrimitive.Content>['side'];
  align?: React.ComponentProps<typeof TooltipPrimitive.Content>['align'];
}) {
  const triggerLabel = ariaLabel ?? `查看“${label}”说明`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-slot="info-tip"
          aria-label={triggerLabel}
          className={cn(
            'inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
            className,
          )}
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          <Info className="size-3.5" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side={side} align={align}>
        {content}
      </TooltipContent>
    </Tooltip>
  );
}

function IconTooltipButton({
  tooltip,
  ariaLabel,
  side = 'bottom',
  align = 'center',
  children,
  ...props
}: React.ComponentProps<typeof Button> & {
  tooltip: React.ReactNode;
  ariaLabel?: string;
  side?: React.ComponentProps<typeof TooltipPrimitive.Content>['side'];
  align?: React.ComponentProps<typeof TooltipPrimitive.Content>['align'];
}) {
  const computedAria = ariaLabel ?? (typeof tooltip === 'string' ? tooltip : undefined);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button aria-label={computedAria} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side} align={align}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

export {
  IconTooltipButton,
  InfoTip,
  MultilineCopy,
  renderMultilineCopy,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
};
