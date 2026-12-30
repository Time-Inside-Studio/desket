import type { ComponentProps, ReactNode } from 'react';
import { cn } from './utils';
import { Label } from './label';
import { InfoTip } from './tooltip';

export function FieldCopy({
  htmlFor,
  label,
  tip,
  tipLabel,
  children,
}: {
  htmlFor: string;
  label: ReactNode;
  tip?: ReactNode;
  tipLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className="min-w-0 [&_p]:mt-tight [&_p]:max-w-[56ch] [&_p]:text-caption [&_p]:leading-relaxed [&_p]:whitespace-pre-line [&_p]:wrap-anywhere [&_p]:text-muted-foreground">
      <div className="flex min-w-0 items-center gap-tight">
        <Label className="block min-w-0 text-body leading-normal text-foreground" htmlFor={htmlFor}>
          {label}
        </Label>
        {tip && <InfoTip label={tipLabel ?? (typeof label === 'string' ? label : '')} content={tip} />}
      </div>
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
