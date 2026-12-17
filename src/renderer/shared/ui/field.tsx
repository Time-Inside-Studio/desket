import type { ComponentProps, ReactNode } from 'react';
import { cn } from './utils';
import { Label } from './label';

export function FieldCopy({ htmlFor, label, children }: { htmlFor: string; label: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0 [&_p]:mt-tight [&_p]:max-w-[54ch] [&_p]:text-caption [&_p]:leading-relaxed [&_p]:wrap-anywhere [&_p]:text-muted-foreground">
      <Label className="block text-body leading-normal text-foreground" htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

export function Field({ label, className, children, ...props }: ComponentProps<'label'> & { label: ReactNode }) {
  return (
    <label data-slot="field" className={cn('my-field flex min-w-0 flex-col gap-compact', className)} {...props}>
      <span className="text-caption text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
