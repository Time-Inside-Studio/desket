import { ArrowDown, ArrowUp, LayoutGrid, Plus, RotateCcw, X } from 'lucide-react';
import { useId } from 'react';
import {
  DEFAULT_QUICK_MENU,
  MAX_QUICK_MENU_ITEMS,
  MIN_QUICK_MENU_ITEMS,
  QUICK_MENU_ACTIONS,
  type QuickMenuAction,
} from '../../../shared/contracts/quick-menu';
import { useSettingsText, type SettingsSelector } from '../../shared/settings-text';
import { Button } from '../../shared/ui/button';
import { Label } from '../../shared/ui/label';
import { NativeSwitch } from '../../shared/ui/switch';
import { IconTooltipButton, InfoTip } from '../../shared/ui/tooltip';
import { cn } from '../../shared/ui/utils';

const actionLabels: Record<QuickMenuAction, SettingsSelector> = {
  wardrobe: ($) => $['settings-quick-menu-wardrobe'],
  chat: ($) => $['settings-quick-menu-chat'],
  longChat: ($) => $['settings-quick-menu-long-chat'],
  feed: ($) => $['settings-quick-menu-feed'],
  rest: ($) => $['settings-quick-menu-rest'],
  journal: ($) => $['settings-quick-menu-journal'],
  hide: ($) => $['settings-quick-menu-hide'],
};

export interface QuickMenuEditorBlock {
  type: 'quick-menu';
  id?: string;
  value: QuickMenuAction[];
  defaultValue?: QuickMenuAction[];
  overridden?: boolean;
  disabled?: boolean;
  onOverride?: (enabled: boolean) => void;
  onChange: (next: QuickMenuAction[]) => void;
}

function QuickMenuSchematicSvg({ labels }: { labels: string[] }) {
  const count = labels.length;
  const centerY = 92;
  const stepY = count >= 6 ? 24 : count === 5 ? 27 : 31;
  const startY = centerY - ((count - 1) * stepY) / 2;

  return (
    <svg
      viewBox="0 0 244 184"
      className="h-auto w-full max-w-[244px] select-none text-foreground"
      aria-hidden="true"
    >
      {/* Subtle desktop canvas backdrop */}
      <rect
        x="4"
        y="6"
        width="236"
        height="172"
        rx="14"
        fill="currentColor"
        fillOpacity="0.025"
        stroke="currentColor"
        strokeOpacity="0.12"
        strokeWidth="1.2"
      />
      <line
        x1="16"
        y1="158"
        x2="228"
        y2="158"
        stroke="currentColor"
        strokeOpacity="0.12"
        strokeWidth="1.2"
      />

      {/* Character silhouette on desktop */}
      <g className="text-primary">
        {/* Hair / head silhouette */}
        <path
          d="M32 76c0-13 9.5-22 21-22s21 9 21 22c0 5-1.6 9.5-4.2 13.2-3.8 5.2-9.8 8.3-16.8 8.3s-13-3.1-16.8-8.3C33.6 85.5 32 81 32 76z"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeOpacity="0.55"
          strokeWidth="1.6"
        />
        {/* Bangs / ear tufts detail */}
        <path
          d="M36 70c4-5 10-7 17-7s13 2 17 7"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.38"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
        {/* Shoulders / torso */}
        <path
          d="M27 157v-26c0-14 11-25 26-25s26 11 26 25v26z"
          fill="currentColor"
          fillOpacity="0.11"
          stroke="currentColor"
          strokeOpacity="0.48"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Collar detail */}
        <path
          d="M45 107l8 9 8-9"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.42"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {count === 0 ? (
        /* 0 items: floating hover badge hidden indicator */
        <g className="text-muted-foreground" opacity="0.72">
          <circle
            cx="104"
            cy="96"
            r="14"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.5"
            strokeDasharray="3.5 3"
          />
          <line
            x1="93"
            y1="107"
            x2="115"
            y2="85"
            stroke="currentColor"
            strokeOpacity="0.6"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <rect
            x="132"
            y="84"
            width="86"
            height="24"
            rx="12"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.28"
            strokeWidth="1.2"
            strokeDasharray="3 3"
          />
          <line
            x1="152"
            y1="96"
            x2="198"
            y2="96"
            stroke="currentColor"
            strokeOpacity="0.3"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>
      ) : (
        /* 1..6 items: active hover badge + radial arc + pure-text capsules */
        <g>
          {/* Radial arc guide path */}
          <path
            d="M126 32 Q144 92 126 152"
            fill="none"
            className="text-primary"
            stroke="currentColor"
            strokeOpacity="0.22"
            strokeWidth="1.3"
            strokeDasharray="3 3"
          />

          {/* Floating pet hover badge */}
          <g className="text-primary">
            <circle
              cx="103"
              cy="96"
              r="15"
              fill="currentColor"
              fillOpacity="0.16"
              stroke="currentColor"
              strokeWidth="1.7"
            />
            <circle cx="103" cy="96" r="5.5" fill="currentColor" />
          </g>

          {/* Text-only quick menu pills */}
          {labels.map((label, index) => {
            const middle = (count - 1) / 2;
            const norm = middle > 0 ? Math.abs(index - middle) / middle : 0;
            const arcOffset = Math.round((1 - norm * norm) * 12);
            const x = 128 + arcOffset;
            const y = startY + index * stepY - 11;
            const pillWidth = 92;
            const pillHeight = 22;
            const display = label.length > 6 ? label.slice(0, 6) + '…' : label;
            return (
              <g key={`${index}:${label}`} transform={`translate(${x}, ${y})`}>
                <rect
                  x="0"
                  y="0"
                  width={pillWidth}
                  height={pillHeight}
                  rx="8"
                  className="fill-card stroke-border"
                  strokeWidth="1.2"
                />
                {index === 0 && (
                  <rect
                    x="0"
                    y="0"
                    width={pillWidth}
                    height={pillHeight}
                    rx="8"
                    className="fill-primary/10 stroke-primary/55"
                    strokeWidth="1.2"
                  />
                )}
                <text
                  x={pillWidth / 2}
                  y={pillHeight / 2 + 0.5}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="10.5"
                  fontWeight={index === 0 ? '600' : '500'}
                  fill="currentColor"
                >
                  {display}
                </text>
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}

export function QuickMenuEditor({
  value,
  defaultValue,
  overridden,
  disabled,
  onOverride,
  onChange,
}: Omit<QuickMenuEditorBlock, 'type' | 'id'>) {
  const text = useSettingsText();
  const uid = useId();
  const isRoleMode = typeof onOverride === 'function';
  const editable = !disabled && (!isRoleMode || overridden === true);
  const shown = isRoleMode && !overridden && Array.isArray(defaultValue) ? defaultValue : value;
  const available = QUICK_MENU_ACTIONS.filter((action) => !shown.includes(action));
  const title = text(($) => $['settings-quick-menu-title']);
  const shownLabels = shown.map((action) => (actionLabels[action] ? text(actionLabels[action]) : action));

  function move(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (!editable || target < 0 || target >= shown.length) return;
    const next = [...shown];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  }

  function remove(action: QuickMenuAction) {
    if (!editable || shown.length <= MIN_QUICK_MENU_ITEMS) return;
    onChange(shown.filter((item) => item !== action));
  }

  function add(action: QuickMenuAction) {
    if (!editable || shown.length >= MAX_QUICK_MENU_ITEMS || shown.includes(action)) return;
    onChange([...shown, action]);
  }

  return (
    <section
      data-slot="quick-menu-editor"
      data-guide-target="quick-menu-editor"
      className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
    >
      <div className="mb-field flex flex-wrap items-start justify-between gap-control">
        <div className="settings-section-heading min-w-0">
          <h3 className="flex items-center gap-compact font-semibold tracking-tight">
            <LayoutGrid className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{title}</span>
            <InfoTip label={title} content={text(($) => $['settings-quick-menu-tip'])} />
          </h3>
          <p className="mt-1 mb-0 max-w-[68ch] text-caption leading-relaxed text-muted-foreground">
            {isRoleMode && !overridden
              ? text(($) => $['settings-quick-menu-following'])
              : text(($) => $['settings-quick-menu-help'])}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-control">
          {isRoleMode && (
            <div className="inline-flex items-center gap-control rounded-full border border-border/80 bg-surface-subtle px-control py-tight">
              <Label htmlFor={uid + '-override'} className="text-caption leading-snug text-muted-foreground">
                <span className="sr-only">{title} </span>
                {text(($) => $['settings-override'])}
              </Label>
              <NativeSwitch
                id={uid + '-override'}
                checked={overridden === true}
                disabled={disabled}
                onChange={(event) => onOverride(event.currentTarget.checked)}
              />
            </div>
          )}
          {editable && JSON.stringify(shown) !== JSON.stringify(DEFAULT_QUICK_MENU) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange([...DEFAULT_QUICK_MENU])}
            >
              <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{text(($) => $['settings-quick-menu-reset'])}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="grid min-w-0 items-center gap-panel min-[740px]:grid-cols-[244px_minmax(0,1fr)]">
        <div className="flex items-center justify-center rounded-control border border-border/80 bg-surface-subtle/50 p-control">
          <QuickMenuSchematicSvg labels={shownLabels} />
        </div>

        <div className="grid min-w-0 gap-field">
          <div className="grid gap-compact">
            <span className="text-caption font-medium text-muted-foreground">
              {text(($) => $['settings-quick-menu-active'])} ({shown.length} / {MAX_QUICK_MENU_ITEMS})
            </span>
            {shown.length === 0 ? (
              <div className="rounded-control border border-dashed border-border bg-surface-subtle/45 px-field py-row text-caption text-muted-foreground">
                {text(($) => $['settings-quick-menu-empty'])}
              </div>
            ) : (
              <div className="grid gap-compact sm:grid-cols-2">
                {shown.map((action, index) => {
                  const selector = actionLabels[action];
                  if (!selector) return null;
                  const label = text(selector);
                  return (
                    <div
                      key={action}
                      className={cn(
                        'flex min-h-9 min-w-0 items-center justify-between gap-compact rounded-control border border-border bg-surface-subtle/40 px-row py-tight transition-colors',
                        !editable && 'opacity-65',
                      )}
                    >
                      <span className="inline-flex min-w-0 items-center gap-control">
                        <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-micro font-semibold tabular-nums text-primary">
                          {index + 1}
                        </span>
                        <span className="truncate text-body font-medium text-foreground">{label}</span>
                      </span>
                      {editable && (
                        <span className="inline-flex shrink-0 items-center gap-0.5">
                          <IconTooltipButton
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={index === 0}
                            tooltip={text(($) => $['settings-quick-menu-move-up'])}
                            ariaLabel={`${label} / ${text(($) => $['settings-quick-menu-move-up'])}`}
                            onClick={() => move(index, -1)}
                          >
                            <ArrowUp className="size-3" aria-hidden="true" />
                          </IconTooltipButton>
                          <IconTooltipButton
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={index === shown.length - 1}
                            tooltip={text(($) => $['settings-quick-menu-move-down'])}
                            ariaLabel={`${label} / ${text(($) => $['settings-quick-menu-move-down'])}`}
                            onClick={() => move(index, 1)}
                          >
                            <ArrowDown className="size-3" aria-hidden="true" />
                          </IconTooltipButton>
                          <IconTooltipButton
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            tooltip={text(($) => $['settings-quick-menu-remove'])}
                            ariaLabel={`${label} / ${text(($) => $['settings-quick-menu-remove'])}`}
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => remove(action)}
                          >
                            <X className="size-3" aria-hidden="true" />
                          </IconTooltipButton>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {available.length > 0 && (
            <div className="grid gap-compact">
              <span className="text-caption font-medium text-muted-foreground">
                {text(($) => $['settings-quick-menu-available'])}
              </span>
              <div className="flex flex-wrap gap-compact">
                {available.map((action) => {
                  const label = text(actionLabels[action]);
                  return (
                    <Button
                      key={action}
                      type="button"
                      variant="outline"
                      size="compact"
                      disabled={!editable || shown.length >= MAX_QUICK_MENU_ITEMS}
                      aria-label={`${text(($) => $['settings-quick-menu-add'])}: ${label}`}
                      className="gap-1.5 border-dashed"
                      onClick={() => add(action)}
                    >
                      <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span>{label}</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
