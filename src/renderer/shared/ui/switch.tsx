// shadcn/ui new-york-v4; MIT. See ../../main/platform/components/shadcn-LICENSE.txt.
'use client';

import * as React from 'react';
import { cn } from './utils';
import { Switch as SwitchPrimitive } from 'radix-ui';
import { Input } from './input';

export function NativeSwitch({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type' | 'role'>) {
  return (
    <Input
      {...props}
      type="checkbox"
      role="switch"
      className={cn(
        'm-0 inline-flex h-[20px] w-[34px] flex-none cursor-pointer appearance-none items-center rounded-full border border-input bg-secondary p-[2px] transition-colors duration-(--motion-control) checked:border-primary checked:bg-primary disabled:cursor-default',
        'before:block before:size-[14px] before:rounded-full before:bg-card before:shadow-raised before:transition-transform before:duration-(--motion-enter) before:ease-(--motion-settle) checked:before:translate-x-[14px]',
        'forced-colors:size-4 forced-colors:appearance-auto forced-colors:before:hidden',
        className,
      )}
    />
  );
}

function Switch({
  className,
  size = 'default',
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: 'sm' | 'default';
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        'peer group/switch inline-flex shrink-0 items-center rounded-full border border-transparent outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-[1.15rem] data-[size=default]:w-8 data-[size=sm]:h-3.5 data-[size=sm]:w-6 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          'pointer-events-none block rounded-full bg-card ring-0 group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0',
        )}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
