import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Check } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Button } from './button';
import { Input, SearchInput } from './input';
import { Badge } from './badge';
import { cn } from './utils';

export type Choice = { value: string; label: string; hint?: string; disabled?: boolean };
type Props = {
  id?: string;
  label: string;
  options: Choice[];
  value: string[];
  onChange: (values: string[]) => void;
  limit?: number;
  single?: boolean;
  visible?: boolean;
  disabled?: boolean;
  empty?: string;
  descriptionId?: string;
};

export function choiceList(options: Choice[], value: string[], query: string, limit?: number) {
  const term = query.trim().toLocaleLowerCase();
  const selected = new Set(value);
  const full = limit !== undefined && selected.size >= limit;
  const rows = options
    .filter((item) => item.label.toLocaleLowerCase().includes(term))
    .map((item) => ({
      ...item,
      checked: selected.has(item.value),
      blocked: !selected.has(item.value) && (!!item.disabled || full),
    }));
  return { rows, full, selected: options.filter((item) => selected.has(item.value)) };
}

export function MultiSelect({
  id,
  label,
  options,
  value,
  limit,
  single,
  visible = true,
  disabled,
  empty,
  onChange,
  descriptionId,
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!visible) {
      setOpen(false);
      setQuery('');
    }
  }, [visible]);
  const { rows, full, selected } = choiceList(options, value, query, single ? undefined : limit);
  const summary = selected.map((item) => item.label).join(' / ');
  const placeholder = !options.length ? empty || t(($) => $['core-choice-empty']) : t(($) => $['core-choice-pick']);
  const toggle = (row: (typeof rows)[number]) => {
    if (disabled || row.blocked) return;
    if (single) {
      onChange([row.value]);
      setOpen(false);
      setQuery('');
    } else onChange(row.checked ? value.filter((v) => v !== row.value) : [...value, row.value]);
  };
  return (
    <Popover.Root
      open={open && visible}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <Popover.Trigger asChild>
        <Button
          type="button"
          variant="outline"
          id={id}
          data-slot="choice-trigger"
          aria-describedby={descriptionId}
          disabled={disabled || !options.length}
          aria-label={[label, summary || placeholder].join(' / ')}
          className="h-auto min-h-field-control w-full min-w-0 justify-start gap-control border-input bg-card px-row py-compact font-normal shadow-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {!selected.length || single ? (
            <span className={cn('flex-1 truncate text-start', !selected.length && 'text-muted-foreground')}>
              {summary || placeholder}
            </span>
          ) : (
            <span className="flex min-w-0 flex-1 flex-wrap gap-tight">
              {selected.slice(0, 3).map((item) => (
                <Badge key={item.value} variant="secondary" className="max-w-full">
                  <span className="truncate">{item.label}</span>
                </Badge>
              ))}
              {selected.length > 3 && <Badge variant="outline">+{selected.length - 3}</Badge>}
            </span>
          )}
          {!single && (
            <span className="text-caption tabular-nums text-muted-foreground">
              {selected.length} / {limit ?? options.length}
            </span>
          )}
          <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-slot="choice-menu"
          align="start"
          sideOffset={5}
          collisionPadding={10}
          aria-labelledby={titleId}
          className="z-[10000] flex max-h-[var(--radix-popover-content-available-height)] w-[max(16rem,var(--radix-popover-trigger-width))] max-w-[calc(100vw-20px)] flex-col overflow-hidden rounded-panel border border-border bg-popover text-popover-foreground shadow-floating"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
            const choices = Array.from(list.current?.querySelectorAll<HTMLInputElement>('input:enabled') ?? []);
            if (!choices.length) return;
            event.preventDefault();
            const index = choices.indexOf(document.activeElement as HTMLInputElement);
            const next =
              index < 0
                ? event.key === 'ArrowUp'
                  ? choices.length - 1
                  : 0
                : index + (event.key === 'ArrowUp' ? 1 : -1);
            (choices[next] ?? search.current)?.focus();
          }}
        >
          <span id={titleId} className="sr-only">
            {label}
          </span>
          <SearchInput
            ref={search}
            type="text"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              const first = rows.find((row) => !row.blocked);
              if (first) toggle(first);
            }}
            placeholder={t(($) => $['core-choice-search'])}
            aria-label={t(($) => $['core-choice-search'])}
            wrapperClassName="shrink-0 border-b border-border"
            className="rounded-none border-0 bg-transparent focus-visible:ring-inset"
          />
          <div
            ref={list}
            className="max-h-64 min-h-0 overflow-y-auto overscroll-contain p-tight"
            role="group"
            aria-label={label}
          >
            {rows.map((row) => (
              <label
                key={row.value}
                className={cn(
                  'flex min-h-9 items-center gap-row rounded-control px-row py-compact text-body focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring',
                  row.blocked || disabled
                    ? 'opacity-50'
                    : 'cursor-pointer hover:bg-accent hover:text-accent-foreground',
                  row.checked && 'bg-muted/60',
                )}
              >
                <Input
                  type={single ? 'radio' : 'checkbox'}
                  name={single ? titleId : undefined}
                  className={single ? 'sr-only' : ''}
                  disabled={row.blocked || disabled}
                  checked={row.checked}
                  onClick={single && row.checked ? () => toggle(row) : undefined}
                  onChange={() => toggle(row)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      toggle(row);
                    }
                  }}
                />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {row.label}
                  {row.hint && <small className="block text-caption text-muted-foreground">{row.hint}</small>}
                </span>
                {single && row.checked && <Check aria-hidden="true" className="size-4" />}
              </label>
            ))}
            {!rows.length && (
              <p className="p-field text-center text-caption text-muted-foreground" role="status">
                {t(($) => $['core-choice-no-match'])}
              </p>
            )}
          </div>
          {!single && (
            <div className="flex shrink-0 items-center justify-between gap-row border-t border-border px-row py-tight">
              <span className="text-caption text-muted-foreground" role="status">
                {full
                  ? t(($) => $['core-choice-full'], { limit })
                  : t(($) => $['core-choice-count'], { total: selected.length })}
              </span>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={disabled || !selected.length}
                onClick={() => onChange(value.filter((id) => !selected.some((item) => item.value === id)))}
              >
                {t(($) => $['core-choice-clear'])}
              </Button>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
