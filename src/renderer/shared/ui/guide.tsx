import { Check, Lightbulb, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './button';
import { cn } from './utils';

// The owner provides the first unfinished step. Reaching the end requires a confirmed result.
export function GuideSteps({ steps, current }: { steps: string[]; current: number }) {
  const { t } = useTranslation();
  return (
    <ol
      className="flex min-w-0 flex-wrap items-center gap-x-inset gap-y-control text-caption"
      aria-label={t(($) => $['core-guide-title'])}
    >
      {steps.map((label, index) => (
        <li
          key={label}
          aria-current={index === current ? 'step' : undefined}
          className={cn(
            'flex min-w-0 items-center gap-compact text-muted-foreground',
            index === current && 'font-medium text-foreground',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'grid size-5 shrink-0 place-items-center rounded-full border border-border tabular-nums',
              index < current && 'border-transparent bg-success-soft text-success',
              index === current && 'border-transparent bg-primary-fill text-primary-fill-foreground',
            )}
          >
            {index < current ? <Check className="size-3.5" /> : index + 1}
          </span>
          <span className="[overflow-wrap:anywhere]">
            {index < current && <span className="sr-only">{t(($) => $['core-guide-done'])} </span>}
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function GuideHint({ id, children, onDismiss }: { id: string; children: ReactNode; onDismiss: () => void }) {
  const { t } = useTranslation();
  return (
    <aside
      data-guide={id}
      aria-label={t(($) => $['core-guide-title'])}
      className="flex min-w-0 items-start gap-row rounded-panel border border-border bg-muted/50 px-field py-control text-caption leading-relaxed [overflow-wrap:anywhere]"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return;
        event.stopPropagation();
        event.preventDefault();
        onDismiss();
      }}
    >
      <Lightbulb className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="grid min-w-0 flex-1 gap-control py-tight">{children}</div>
      <Button
        type="button"
        size="icon-compact"
        variant="ghost"
        aria-label={t(($) => $['core-guide-close'])}
        onClick={onDismiss}
      >
        <X aria-hidden="true" />
      </Button>
    </aside>
  );
}
