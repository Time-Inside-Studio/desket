import type { ComponentProps } from 'react';
import { Button as SharedButton } from '../shared/ui/button';
import { Input as SharedInput } from '../shared/ui/input';
import { NativeSelect } from '../shared/ui/native-select';
import { Textarea as SharedTextarea } from '../shared/ui/textarea';
import { cn } from '../shared/ui/utils';

export function Button({ className, variant = 'outline', size = 'sm', ...props }: ComponentProps<typeof SharedButton>) {
  return (
    <SharedButton
      className={cn('font-[inherit] cursor-pointer disabled:cursor-default', className)}
      variant={variant}
      size={size}
      {...props}
    />
  );
}

export function Input({ className, ...props }: ComponentProps<typeof SharedInput>) {
  return <SharedInput className={cn('box-border font-[inherit] text-sm text-inherit', className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<typeof NativeSelect>) {
  return <NativeSelect className={cn('box-border font-[inherit] text-sm text-inherit', className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<typeof SharedTextarea>) {
  return (
    <SharedTextarea
      className={cn('box-border field-sizing-fixed font-[inherit] text-sm text-inherit', className)}
      {...props}
    />
  );
}
