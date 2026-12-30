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
            <Button type="button" variant="outline" size="sm" onClick={() => onChange([...DEFAULT_QUICK_MENU])}>
              <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{text(($) => $['settings-quick-menu-reset'])}</span>
            </Button>
          )}
        </div>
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
    </section>
  );
}
