import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Moon, Sun } from 'lucide-react';
import { cn } from '../../shared/ui/utils';
import type { Block, Field } from './settings-model';

export const VISUAL_SELECT_FIELD_IDS = new Set(['behaviorMode', 'careMode']);

export function isVisualSelectField(fieldId: string): boolean {
  return VISUAL_SELECT_FIELD_IDS.has(fieldId);
}

function OptionGraphic({ fieldId, optionKey }: { fieldId: string; optionKey: string }) {
  if (fieldId === 'behaviorMode') {
    return (
      <svg viewBox="0 0 112 60" className="h-12 w-24 shrink-0 text-current" aria-hidden="true">
        <line
          x1="16"
          y1="47"
          x2="96"
          y2="47"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        {optionKey === 'fixed' ? (
          <>
            <ellipse cx="56" cy="47" rx="12" ry="3" fill="currentColor" fillOpacity="0.18" />
            <circle
              cx="56"
              cy="22"
              r="7"
              fill="currentColor"
              fillOpacity="0.2"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M47 46v-8c0-5 4-9 9-9s9 4 9 9v8z"
              fill="currentColor"
              fillOpacity="0.16"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <circle cx="56" cy="47" r="2.5" fill="currentColor" />
          </>
        ) : (
          <>
            {/* Motion ghost + walking character + path arrow */}
            <circle
              cx="28"
              cy="24"
              r="5.5"
              fill="currentColor"
              fillOpacity="0.08"
              stroke="currentColor"
              strokeOpacity="0.25"
              strokeWidth="1.2"
              strokeDasharray="2 2"
            />
            <circle
              cx="48"
              cy="22"
              r="7"
              fill="currentColor"
              fillOpacity="0.22"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M39 46v-8c0-5 4-9 9-9s9 4 9 9v8z"
              fill="currentColor"
              fillOpacity="0.16"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path
              d="M63 32h25m-5-4.5L88 32l-5 4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
    );
  }

  if (fieldId === 'careMode') {
    return (
      <svg viewBox="0 0 112 60" className="h-12 w-24 shrink-0 text-current" aria-hidden="true">
        {optionKey === 'light' ? (
          <>
            <path
              d="M56 32c-4.5-4-9-7.5-9-12a5.2 5.2 0 0 1 9-3.5A5.2 5.2 0 0 1 65 20c0 4.5-4.5 8-9 12z"
              fill="currentColor"
              fillOpacity="0.2"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <rect x="26" y="41" width="60" height="6" rx="3" fill="currentColor" fillOpacity="0.14" />
            <rect x="26" y="41" width="32" height="6" rx="3" fill="currentColor" fillOpacity="0.65" />
          </>
        ) : (
          <>
            <path
              d="M36 27c-3.5-3-7-5.8-7-9.2a4 4 0 0 1 7-2.7 4 4 0 0 1 7 2.7c0 3.4-3.5 6.2-7 9.2z"
              fill="currentColor"
              fillOpacity="0.24"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <rect x="50" y="16" width="38" height="5.5" rx="2.75" fill="currentColor" fillOpacity="0.14" />
            <rect x="50" y="16" width="31" height="5.5" rx="2.75" fill="currentColor" />
            <rect x="50" y="26" width="38" height="5.5" rx="2.75" fill="currentColor" fillOpacity="0.14" />
            <rect x="50" y="26" width="25" height="5.5" rx="2.75" fill="currentColor" fillOpacity="0.72" />
            <rect x="24" y="41" width="64" height="5.5" rx="2.75" fill="currentColor" fillOpacity="0.14" />
            <rect x="24" y="41" width="48" height="5.5" rx="2.75" fill="currentColor" fillOpacity="0.55" />
          </>
        )}
      </svg>
    );
  }

  return null;
}

export function VisualOptionCards({
  fieldId,
  id,
  descriptionId,
  disabled,
  selected,
  options,
  onSelect,
}: {
  fieldId: string;
  id: string;
  descriptionId?: string;
  disabled?: boolean;
  selected: string;
  options: Array<{ key: string; text: string }>;
  onSelect: (key: string) => void;
}) {
  return (
    <div
      id={id}
      role="radiogroup"
      aria-describedby={descriptionId}
      className={cn(
        'grid w-full gap-compact',
        options.length === 2 ? 'grid-cols-2' : 'grid-cols-2 @min-[440px]:grid-cols-3',
      )}
    >
      {options.map((opt) => {
        const active = selected === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onSelect(opt.key)}
            className={cn(
              'flex flex-col items-center justify-center gap-1.5 rounded-control border px-control py-row text-center transition-colors duration-(--motion-control) ease-(--motion-ease) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-55',
              active
                ? 'border-primary bg-selection text-primary shadow-2xs'
                : 'border-border bg-surface-subtle/35 text-muted-foreground hover:border-primary/45 hover:bg-secondary/60 hover:text-foreground',
            )}
          >
            <OptionGraphic fieldId={fieldId} optionKey={opt.key} />
            <span className={cn('line-clamp-2 text-caption leading-snug text-foreground', active && 'font-medium')}>
              {opt.text}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function unwrapField(block: Block): Field | null {
  if (block.type === 'field') return block;
  if (block.type === 'inherited') return block.field;
  return null;
}

function findSchedulePair(blocks: Block[]): {
  kind: 'sleep' | 'quiet';
  startField: Field;
  endField: Field;
} | null {
  const fields = new Map<string, Field>();
  const collect = (items: Block[]) => {
    for (const item of items) {
      const f = unwrapField(item);
      if (f) fields.set(f.id, f);
      else if (item.type === 'group') collect(item.blocks);
    }
  };
  collect(blocks);
  const sleepStart = fields.get('sleepStart');
  const sleepEnd = fields.get('sleepEnd');
  if (sleepStart && sleepEnd) return { kind: 'sleep', startField: sleepStart, endField: sleepEnd };
  const quietStart = fields.get('quietStart');
  const quietEnd = fields.get('quietEnd');
  if (quietStart && quietEnd) return { kind: 'quiet', startField: quietStart, endField: quietEnd };
  return null;
}

function clampHour(raw: unknown, fallback: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return ((n % 24) + 24) % 24;
}

function hourInWindow(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

export function SectionScheduleBar({ blocks }: { blocks: Block[] }) {
  const { t } = useTranslation();
  const pair = findSchedulePair(blocks);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!pair) return;
    const onInput = (event: Event) => {
      const target = event.target as HTMLInputElement | null;
      if (target?.name && (target.name === pair.startField.id || target.name === pair.endField.id)) {
        setTick((n) => n + 1);
      }
    };
    document.addEventListener('input', onInput);
    return () => document.removeEventListener('input', onInput);
  }, [pair?.startField.id, pair?.endField.id]);

  if (!pair) return null;
  const start = clampHour(pair.startField.value, 23);
  const end = clampHour(pair.endField.value, 7);
  const pad = (h: number) => String(h).padStart(2, '0');

  return (
    <div
      aria-hidden="true"
      className="mt-field rounded-control border border-border/80 bg-surface-subtle/50 px-field py-row"
    >
      <div className="mb-control flex items-center justify-between gap-compact text-caption text-muted-foreground">
        <span className="inline-flex items-center gap-compact font-medium text-foreground">
          <Moon className="size-3.5 shrink-0 text-primary" />
          <span>
            {t(
              pair.kind === 'sleep' ? ($) => $['core-visual-schedule-sleep'] : ($) => $['core-visual-schedule-quiet'],
              { start: pad(start), end: pad(end) },
            )}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 text-micro">
          <Sun className="size-3 shrink-0" />
          <span>24h</span>
        </span>
      </div>
      <svg viewBox="0 0 240 16" className="h-3.5 w-full text-primary" preserveAspectRatio="none">
        {Array.from({ length: 24 }, (_, hour) => {
          const active = hourInWindow(hour, start, end);
          return (
            <rect
              key={hour}
              x={hour * 10 + 0.75}
              y="1"
              width="8.5"
              height="14"
              rx="2"
              fill="currentColor"
              fillOpacity={active ? '0.78' : '0.14'}
            />
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between font-mono text-detail text-muted-foreground">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>24:00</span>
      </div>
    </div>
  );
}
