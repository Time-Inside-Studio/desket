import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import {
  settingsOptions,
  settingsFields,
  platformSettingsTabs,
  roleSettingsTabs,
  translateKnown,
} from '../../shared/dynamic-selectors';
import { localizedOption } from '../../shared/i18n';
import { useSettingsText, type SettingsSelector, type SettingsTranslate } from '../../shared/settings-text';
import type { ReactNode } from 'react';
import { createWindowView } from '../../shared/window-view';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { Label } from '../../shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../shared/ui/select';
import { Textarea } from '../../shared/ui/textarea';
import { SegmentedControl } from '../../shared/ui/segmented-control';
import { cn } from '../../shared/ui/utils';

type UiLabel = string | SettingsSelector;
const uiLabel = (text: SettingsTranslate, value: UiLabel) => (typeof value === 'function' ? text(value) : value);

type Field = {
  type: 'field';
  id: string;
  label: UiLabel;
  input: string;
  value: string | number | boolean;
  revision: number;
  options?: Record<string, UiLabel>;
  localizedOptions?: Record<string, Record<string, string>>;
  unavailableOption?: string;
  formatLabel?: (text: SettingsTranslator) => string;
  formatOption?: (key: string, label: UiLabel, text: SettingsTranslator) => string;
  min?: number;
  max?: number;
  step?: number | string;
  maxLength?: number;
  elementId?: string;
  className?: string;
  disabled?: boolean;
  help?: UiLabel;
  attach?: (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => void;
  change: (value: string | boolean) => void;
};
type Block =
  | Field
  | {
      type: 'note';
      text: UiLabel;
      id?: string;
      style?: 'help' | 'settings-intro' | 'source';
      pre?: boolean;
      live?: boolean;
      localized?: boolean;
      format?: (text: SettingsTranslator) => string;
    }
  | { type: 'heading'; title: UiLabel; help?: UiLabel }
  | {
      type: 'inherited';
      id: string;
      field: Field;
      override: Field;
      source: string;
      sourceValue?: { fieldId: string; value: string; label: string; selector?: SettingsSelector };
    }
  | {
      type: 'group';
      kind:
        | 'grid'
        | 'actions'
        | 'fieldset'
        | 'card'
        | 'connections'
        | 'plain'
        | 'stepper'
        | 'callout'
        | 'purpose-grid'
        | 'purpose-card'
        | 'collapsible';
      title?: UiLabel;
      subtitle?: UiLabel;
      summary?: UiLabel;
      formatSummary?: (text: SettingsTranslator) => string;
      badge?: UiLabel;
      badgeTone?: 'ok' | 'warn' | 'muted' | 'accent';
      url?: string;
      meta?: Array<UiLabel | { format: (text: SettingsTranslator) => string }>;
      active?: boolean;
      defaultOpen?: boolean;
      headerToggle?: Field;
      localizeTitle?: boolean;
      id?: string;
      blocks: Block[];
    }
  | {
      type: 'action';
      label: UiLabel;
      id?: string;
      contributionId?: string;
      selected?: boolean;
      disabled?: boolean;
      primary?: boolean;
      compact?: boolean;
      step?: string;
      subtitle?: UiLabel;
      badge?: string;
      badgeTone?: 'ok' | 'warn' | 'muted' | 'accent';
      run: () => void;
    };
type Tab = { id: string; title: UiLabel; selected: boolean; activate: () => void };
type SettingsTranslator = SettingsTranslate;
type Model = {
  epoch: number;
  formEpoch: number;
  header?: Block[];
  layout?: 'default' | 'split';
  content: Block[];
  controls?: Block[];
  tabs: Tab[];
  busy: boolean;
  save?: () => void;
  assets?: { characterId: string; version: string; name: string };
  grouping?: Block[];
};
const empty: Model = { epoch: 0, formEpoch: 0, content: [], tabs: [], busy: false };
const platform = createWindowView(empty);
const role = createWindowView(empty);

export const settingsView = {
  publish: (mode: 'platform' | 'role', model: Model) => (mode === 'platform' ? platform : role).publish(model),
};

const EMPTY_SELECT_SENTINEL = '__desket_empty__';

function FormSelect({
  field,
  id,
  descriptionId,
  value,
}: {
  field: Field;
  id: string;
  descriptionId?: string;
  value: string;
}) {
  const { t, i18n } = useTranslation();
  const text = useSettingsText();
  const [selected, setSelected] = useState(value);
  const options = Object.entries(field.options ?? {}).map(([key, label]) => ({
    key,
    text: field.formatOption
      ? field.formatOption(key, label, text)
      : key === field.unavailableOption
        ? text(($) => $['settings-currently-unavailable'], { value: key })
        : localizedOption(
            field.localizedOptions,
            i18n.language,
            key,
            translateKnown(t, settingsOptions, `${field.id}.${key}`, uiLabel(text, label)),
          ),
  }));
  const encode = (v: string) => (v === '' ? EMPTY_SELECT_SENTINEL : v);
  const decode = (v: string) => (v === EMPTY_SELECT_SENTINEL ? '' : v);
  const handleSelect = (nextEncoded: string) => {
    const next = decode(nextEncoded);
    setSelected(next);
    field.change(next);
  };
  return (
    <div className="relative w-full min-w-0">
      <select
        name={field.id}
        id={id + '-native'}
        className={cn('sr-only', field.className)}
        tabIndex={-1}
        aria-hidden="true"
        disabled={field.disabled}
        ref={field.attach}
        value={selected}
        onChange={(event) => {
          const next = event.currentTarget.value;
          setSelected(next);
          field.change(next);
        }}
      >
        {options.map((opt) => (
          <option key={opt.key} value={opt.key}>
            {opt.text}
          </option>
        ))}
      </select>
      <Select value={encode(selected)} onValueChange={handleSelect} disabled={field.disabled}>
        <SelectTrigger
          id={id}
          aria-describedby={descriptionId}
          className="h-8.5 w-full min-w-0 rounded-md border-border bg-card px-2.5 text-[13px] text-foreground shadow-none"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt.key} value={encode(opt.key)} className="text-[13px]">
              {opt.text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function FormControl({ field, id, descriptionId }: { field: Field; id: string; descriptionId?: string }) {
  const { t } = useTranslation();
  const common = {
    name: field.id,
    id,
    className: field.className,
    disabled: field.disabled,
    ref: field.attach,
    'aria-describedby': descriptionId,
  };
  const value = typeof field.value === 'boolean' ? '' : String(field.value ?? '');
  const change = (event) => field.change(event.currentTarget.value);
  return (
    <Fragment key={field.revision}>
      {field.input === 'select' ? (
        <FormSelect field={field} id={id} descriptionId={descriptionId} value={value} />
      ) : field.input === 'boolean' ? (
        <Input
          {...common}
          type="checkbox"
          role="switch"
          data-settings-switch
          defaultChecked={field.value === true}
          onChange={(event) => field.change(event.currentTarget.checked)}
        />
      ) : field.input === 'textarea' ? (
        <Textarea {...common} defaultValue={value} maxLength={field.maxLength} rows={3} onInput={change} />
      ) : (
        <Input
          {...common}
          type={field.input}
          defaultValue={value}
          min={field.min}
          max={field.max}
          step={field.step}
          maxLength={field.maxLength}
          autoComplete={field.input === 'password' ? 'off' : undefined}
          placeholder={field.input === 'password' ? t(($) => $['core-settings-ui-password-placeholder']) : undefined}
          onInput={change}
        />
      )}
    </Fragment>
  );
}

function FormField({ field, inherited }: { field: Field; inherited?: Extract<Block, { type: 'inherited' }> }) {
  const { t } = useTranslation();
  const text = useSettingsText();
  const label = translateKnown(
    t,
    settingsFields,
    field.id,
    field.formatLabel ? field.formatLabel(text) : uiLabel(text, field.label),
  );
  const uid = useId();
  const id = field.elementId ?? uid;
  const sourceId = uid + '-source';
  const helpId = uid + '-help';
  const descriptionId = [inherited && sourceId, field.help && helpId].filter(Boolean).join(' ') || undefined;

  return (
    <div
      className="settings-field grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,clamp(180px,44cqi,310px))] items-center gap-x-(--panel-gap) gap-y-(--control-gap) py-2.5"
      id={inherited?.id}
      data-layout={field.input === 'textarea' ? 'stacked' : undefined}
    >
      <div className="settings-field-copy min-w-0">
        <Label htmlFor={id}>{label}</Label>
        {inherited && (
          <p id={sourceId}>
            {inherited.sourceValue === undefined
              ? inherited.source
              : text(($) => $['settings-platform-default'], {
                  value: inherited.sourceValue.selector
                    ? text(inherited.sourceValue.selector)
                    : translateKnown(
                        t,
                        settingsOptions,
                        `${inherited.sourceValue.fieldId}.${inherited.sourceValue.value}`,
                        inherited.sourceValue.label,
                      ),
                })}
          </p>
        )}
        {field.help && <p id={helpId}>{uiLabel(text, field.help)}</p>}
      </div>
      <div className="settings-field-control flex min-w-0 flex-wrap items-center justify-end gap-x-[12px] gap-y-[6px]">
        {inherited && (
          <div className="settings-override me-auto inline-flex items-center gap-[7px]">
            <Label htmlFor={uid + '-override'}>
              <span className="sr-only">{label} </span>
              {uiLabel(text, inherited.override.label)}
            </Label>
            <FormControl field={inherited.override} id={uid + '-override'} />
          </div>
        )}
        <FormControl field={field} id={id} descriptionId={descriptionId} />
      </div>
    </div>
  );
}

const noteClasses = {
  'settings-intro': 'settings-intro mb-[18px] text-[12px] leading-[1.9] text-muted-foreground',
  help: 'help',
  source: 'source',
};

const groups = {
  grid: 'settings-field-group mt-[4px] mb-[10px] grid',
  actions: 'setting-actions flex flex-wrap gap-[10px] mt-[15px]',
  connections: 'connection-list grid gap-2.5 mb-5',
  card: 'connection-card min-w-0 rounded-[8px] border border-border bg-card px-4 py-3 [overflow-wrap:anywhere] transition-[border-color] duration-150',
  plain: undefined,
  fieldset: undefined,
  stepper: 'links-subnav flex flex-wrap items-center gap-1.5 mb-4 pb-3 border-b border-border',
  callout: 'links-callout mb-4 flex flex-wrap items-center justify-between gap-3 py-2 text-[12.5px] text-muted-foreground',
  'purpose-grid': 'purpose-stack',
  'purpose-card': undefined,
  collapsible: undefined,
};

const badgeTones = {
  ok: 'bg-primary/12 text-primary border-primary/25',
  accent: 'bg-primary/12 text-primary border-primary/25',
  warn: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
  muted: 'bg-muted text-muted-foreground border-border',
};

function HeaderSwitch({ field }: { field: Field }) {
  const uid = useId();
  const text = useSettingsText();
  const label = uiLabel(text, field.label);
  return (
    <label
      htmlFor={uid}
      className="settings-header-switch inline-flex shrink-0 cursor-pointer items-center gap-2 text-[12px] font-medium text-muted-foreground select-none"
    >
      <span>{label}</span>
      <FormControl field={field} id={uid} />
    </label>
  );
}

function Blocks({ blocks, busy }: { blocks: Block[]; busy: boolean }) {
  const text = useSettingsText();
  return blocks.map((block, index) => {
    const key = ('id' in block && block.id) || index;
    switch (block.type) {
      case 'field':
        return (
          <Fragment key={key}>
            <FormField field={block} />
          </Fragment>
        );
      case 'inherited':
        return (
          <Fragment key={key}>
            <FormField field={block.field} inherited={block} />
          </Fragment>
        );
      case 'heading':
        return (
          <div key={key} className="settings-section-heading mx-0 mt-[6px] mb-[20px]">
            <h3>{uiLabel(text, block.title)}</h3>
            {block.help && <p>{uiLabel(text, block.help)}</p>}
          </div>
        );
      case 'note':
        return block.pre ? (
          <pre key={key} id={block.id} className={cn(block.style && noteClasses[block.style], 'select-text')}>
            {block.format ? block.format(text) : uiLabel(text, block.text)}
          </pre>
        ) : (
          <p
            key={key}
            id={block.id}
            className={block.style && noteClasses[block.style]}
            role={block.live ? 'status' : undefined}
            aria-live={block.live ? 'polite' : undefined}
          >
            {block.format ? block.format(text) : uiLabel(text, block.text)}
          </p>
        );
      case 'action':
        return (
          <Button
            key={key}
            id={block.id}
            type="button"
            data-contribution-id={block.contributionId}
            aria-pressed={block.selected}
            variant={block.compact ? 'ghost' : block.primary ? 'default' : 'outline'}
            size="sm"
            disabled={busy || block.disabled}
            onClick={block.run}
          >
            {uiLabel(text, block.label)}
          </Button>
        );
      case 'group': {
        if (block.kind === 'stepper') {
          return (
            <nav key={key} id={block.id} className={groups.stepper} aria-label={text(($) => $['settings-links-navigation'])}>
              {block.blocks.map((item, stepIndex) => {
                if (item.type !== 'action') return null;
                return (
                  <div
                    key={item.id || stepIndex}
                    data-active={item.primary ? 'true' : undefined}
                    onClick={() => {
                      if (!busy && !item.disabled) item.run();
                    }}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-2 rounded-[7px] px-3 py-1.5 text-[13px] transition-colors',
                      item.primary
                        ? 'bg-secondary font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      (busy || item.disabled) && 'pointer-events-none opacity-60',
                    )}
                  >
                    <button
                      type="button"
                      id={item.id}
                      disabled={busy || item.disabled}
                      aria-current={item.primary ? 'page' : undefined}
                      onClick={(event) => {
                        event.stopPropagation();
                        item.run();
                      }}
                      className="bg-transparent p-0 text-left text-inherit outline-none focus-visible:underline"
                    >
                      {uiLabel(text, item.label)}
                    </button>
                    {item.badge && (
                      <span className="text-[11px] font-normal text-muted-foreground">{item.badge}</span>
                    )}
                  </div>
                );
              })}
            </nav>
          );
        }
        const children = <Blocks blocks={block.blocks} busy={busy} />;
        if (block.kind === 'purpose-card') {
          return (
            <fieldset
              key={key}
              id={block.id}
              className="purpose-section min-w-0"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  {block.title && (
                    <legend className="float-left m-0 p-0 text-[14px] font-semibold text-foreground">
                      {uiLabel(text, block.title)}
                    </legend>
                  )}
                  {block.subtitle && (
                    <p className="mt-0.5 mb-0 clear-left text-[12px] text-muted-foreground">
                      {uiLabel(text, block.subtitle)}
                    </p>
                  )}
                </div>
                {block.headerToggle && <HeaderSwitch field={block.headerToggle} />}
              </div>
              <div className="purpose-section-body">{children}</div>
            </fieldset>
          );
        }
        if (block.kind === 'collapsible') {
          const summary = block.formatSummary?.(text) ?? (block.summary ? uiLabel(text, block.summary) : '');
          return (
            <details
              key={key}
              id={block.id}
              open={block.defaultOpen}
              className="settings-collapsible"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1.5 text-[12.5px] font-medium text-muted-foreground select-none hover:text-foreground">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <ChevronRight className="settings-collapsible-chevron size-3.5 shrink-0 transition-transform duration-150" />
                  <span className="truncate">
                    {uiLabel(text, block.title ?? (($) => $['settings-advanced-parameters']))}
                  </span>
                </span>
                {summary && (
                  <span className="shrink-0 truncate text-[11.5px] font-normal text-muted-foreground/80">
                    {summary}
                  </span>
                )}
              </summary>
              <div className="pt-1">{children}</div>
            </details>
          );
        }
        if (block.kind === 'fieldset')
          return (
            <fieldset key={key} id={block.id}>
              {block.title && <legend>{uiLabel(text, block.title)}</legend>}
              {children}
            </fieldset>
          );
        if (block.kind === 'card') {
          const tone = block.badgeTone ?? 'muted';
          return (
            <article
              key={key}
              id={block.id}
              className={cn(
                groups.card,
                block.active && 'border-primary/60 ring-2 ring-primary/15',
              )}
            >
              {(block.title || block.badge) && (
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  {block.title && (
                    <h3 className="m-0 text-[14px] font-semibold text-foreground">{uiLabel(text, block.title)}</h3>
                  )}
                  <div className="flex items-center gap-1.5">
                    {block.active && (
                      <span className="rounded-full border border-primary/30 bg-primary/12 px-2 py-0.5 text-[11px] font-medium leading-none text-primary">
                      {text(($) => $['settings-editing'])}
                      </span>
                    )}
                    {block.badge && (
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none',
                          badgeTones[tone],
                        )}
                      >
                        {uiLabel(text, block.badge)}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {block.url && (
                <p className="mt-0 mb-2 truncate font-mono text-[11.5px] text-muted-foreground" title={block.url}>
                  {block.url}
                </p>
              )}
              {block.meta && block.meta.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {block.meta.map((chip, chipIndex) => (
                    <span
                      key={chipIndex}
                      className="rounded-md bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
                    >
                      {typeof chip === 'object' ? chip.format(text) : uiLabel(text, chip)}
                    </span>
                  ))}
                </div>
              )}
              {children}
            </article>
          );
        }
        return (
          <div key={key} id={block.id} className={groups[block.kind]}>
            {children}
          </div>
        );
      }
    }
  });
}

export function SettingsTabs({ mode, children, alternateSelected = false, onSelectTab }: {
  mode: 'platform' | 'role';
  children?: ReactNode;
  alternateSelected?: boolean;
  onSelectTab?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const settingsText = useSettingsText();
  const { tabs, busy } = (mode === 'platform' ? platform : role).useSnapshot();
  const active = alternateSelected ? 'diagnostics' : tabs.find((tab) => tab.selected)?.id;

  return (
    <SegmentedControl
      as="nav"
      value={active}
      className="max-[880px]:relative min-[881px]:sticky min-[881px]:top-(--workspace-sticky-top) min-[881px]:grid min-[881px]:w-full"
      id={mode === 'platform' ? 'global-settings-tabs' : 'role-settings-tabs'}
      aria-label={
        mode === 'platform'
          ? t(($) => $['core-settings-ui-platform-categories'])
          : t(($) => $['core-settings-ui-role-categories'])
      }
    >
      {tabs.map((tab) => (
        <Button
          key={tab.id}
          type="button"
          size="sm"
          variant="ghost"
          className="min-w-0 whitespace-normal min-[881px]:h-auto min-[881px]:min-h-8 min-[881px]:justify-start min-[881px]:py-1.5 min-[881px]:text-start"
          aria-current={!alternateSelected && tab.selected ? 'page' : undefined}
          disabled={busy}
          onClick={alternateSelected ? () => onSelectTab?.(tab.id) : tab.selected ? undefined : tab.activate}
        >
          {translateKnown(
            t,
            mode === 'platform' ? platformSettingsTabs : roleSettingsTabs,
            tab.id,
            uiLabel(settingsText, tab.title),
          )}
        </Button>
      ))}
      {children}
    </SegmentedControl>
  );
}

export function RoleGrouping() {
  const model = role.useSnapshot();
  return (
    <div
      id="role-grouping"
      className="settings-role-grouping border border-border flex flex-wrap items-center gap-[4px_12px] max-w-[1100px] p-[8px_14px] m-[0_auto_16px] rounded-(--radius) bg-card text-[color:var(--card-foreground)]"
      key={model.epoch}
      hidden={!model.grouping?.length}
    >
      {model.grouping && <Blocks blocks={model.grouping} busy={model.busy} />}
    </div>
  );
}

export function SettingsBody({
  mode,
  renderAssets,
  identityControls,
}: {
  mode: 'platform' | 'role';
  renderAssets?: (owner: Model['assets']) => ReactNode;
  identityControls?: ReactNode;
}) {
  const { t } = useTranslation();
  const model = (mode === 'platform' ? platform : role).useSnapshot();
  const body = useRef<HTMLDivElement>(null);
  const active = model.tabs.find((tab) => tab.selected)?.id;
  useLayoutEffect(() => {
    const panel = body.current;
    if (panel?.getClientRects().length && active) {
      panel.closest('[data-slot=scroll-area-viewport]')?.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [active]);

  return (
    <div
      ref={body}
      id={mode === 'platform' ? 'global-settings-body' : 'role-settings-body'}
      className="settings-body platform-enter min-w-0"
      key={model.epoch}
    >
      {model.header && model.header.length > 0 && <Blocks blocks={model.header} busy={model.busy} />}
      <div
        className={cn(
          model.layout === 'split' &&
            'settings-split grid min-w-0 items-start gap-5 min-[940px]:grid-cols-[minmax(0,1fr)_minmax(340px,420px)]',
        )}
      >
        {model.content.length > 0 && (
          <div className="min-w-0">
            <Blocks blocks={model.content} busy={model.busy} />
          </div>
        )}
        {model.save && (
          <form
            key={model.formEpoch}
            className={cn(
              'settings-editor min-w-0 rounded-[10px] border border-border bg-card p-(--panel-padding)',
              model.layout === 'split' && 'min-[940px]:sticky min-[940px]:top-(--workspace-sticky-top)',
            )}
            onSubmit={(event) => {
              event.preventDefault();
              model.save();
            }}
          >
            <Blocks blocks={model.controls} busy={model.busy} />
            <div className="settings-save flex items-center gap-[16px] pt-[20px] mt-[25px] border-t border-border">
              <small>{t(($) => $['core-settings-ui-save-hint'])}</small>
              <Button type="submit" disabled={model.busy}>
                {t(($) => $['core-settings-ui-save-section'])}
              </Button>
            </div>
          </form>
        )}
      </div>
      {model.assets && renderAssets?.(model.assets)}
      {active === 'persona' && identityControls}
    </div>
  );
}

declare global {
  interface Window {
    renderPlatformSettings: typeof settingsView.publish;
  }
}
