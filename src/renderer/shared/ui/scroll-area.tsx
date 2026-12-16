import type { ComponentProps, ReactNode } from 'react';
import { getNonce } from 'get-nonce';
import { ScrollArea as ScrollAreaPrimitive } from 'radix-ui';
import { cn } from './utils';

type ViewportProps = ComponentProps<typeof ScrollAreaPrimitive.Viewport>;

export function ScrollArea({
  children,
  className,
  viewport,
  backdrop,
  horizontal = false,
  vertical = true,
  type = 'auto',
  ...props
}: ComponentProps<typeof ScrollAreaPrimitive.Root> & {
  viewport?: ViewportProps;
  backdrop?: ReactNode;
  horizontal?: boolean;
  vertical?: boolean;
}) {
  const { className: viewportClassName, ...viewportProps } = viewport ?? {};

  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      className={cn('relative flex min-h-0 min-w-0 flex-col', className)}
      type={type}
      {...props}
    >
      {backdrop}
      <ScrollAreaPrimitive.Viewport
        nonce={getNonce()}
        disableImplicitContentElement
        data-slot="scroll-area-viewport"
        className={cn(
          'min-h-0 w-full flex-auto rounded-[inherit] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
          backdrop && 'relative z-[1]',
          viewportClassName,
        )}
        tabIndex={0}
        {...viewportProps}
      >
        <ScrollAreaPrimitive.Content className={horizontal ? undefined : 'block!'}>
          {children}
        </ScrollAreaPrimitive.Content>
      </ScrollAreaPrimitive.Viewport>
      {vertical && <ScrollBar />}
      {horizontal && <ScrollBar orientation="horizontal" />}
      {horizontal && vertical && <ScrollAreaPrimitive.Corner />}
    </ScrollAreaPrimitive.Root>
  );
}

function ScrollBar({ orientation = 'vertical' }: { orientation?: 'horizontal' | 'vertical' }) {
  return (
    <ScrollAreaPrimitive.Scrollbar
      data-slot="scroll-area-scrollbar"
      orientation={orientation}
      className="z-[1] flex touch-none p-0.5 select-none data-[orientation=horizontal]:h-[9px] data-[orientation=horizontal]:flex-col data-[orientation=vertical]:w-[9px]"
    >
      <ScrollAreaPrimitive.Thumb data-slot="scroll-area-thumb" className="relative flex-1 rounded-full" />
    </ScrollAreaPrimitive.Scrollbar>
  );
}
