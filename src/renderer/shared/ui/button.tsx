// shadcn/ui new-york-v4; MIT. See ../../main/platform/components/shadcn-LICENSE.txt.
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';
import { Slot } from 'radix-ui';

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-control rounded-control border-0 bg-transparent text-body font-medium whitespace-nowrap outline-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-primary-fill text-primary-fill-foreground hover:bg-primary-fill-hover',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline:
          'border border-border bg-card text-card-foreground shadow-raised hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground',
        ghost: 'text-foreground hover:bg-ghost-hover',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-field-control px-panel py-control has-[>svg]:px-field',
        xs: "h-6 gap-tight px-control text-caption has-[>svg]:px-compact [&_svg:not([class*='size-'])]:size-3",
        compact: 'h-action min-h-action gap-compact px-row text-caption',
        sm: 'h-small-control gap-compact px-field has-[>svg]:px-row',
        lg: 'h-10 px-wide has-[>svg]:px-panel',
        icon: 'size-field-control',
        'icon-xs': "size-6 [&_svg:not([class*='size-'])]:size-3",
        'icon-compact': 'size-action min-h-action',
        'icon-sm': 'size-small-control',
        'icon-lg': 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'button';

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

function Action({ className, type = 'button', ...props }: React.ComponentProps<'button'>) {
  return (
    <button
      type={type}
      data-slot="action"
      className={cn(
        'cursor-pointer focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export { Action, Button, buttonVariants };
