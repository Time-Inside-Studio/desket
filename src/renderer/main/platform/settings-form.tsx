import { Fragment, useId, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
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
import { NativeSelect } from '../../shared/ui/native-select';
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
      kind: 'grid' | 'actions' | 'fieldset' | 'card' | 'connections' | 'plain';
      title?: UiLabel;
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
      run: () => void;
    };
type Tab = { id: string; title: UiLabel; selected: boolean; activate: () => void };
type SettingsTranslator = SettingsTranslate;
type Model = {
  epoch: number;
  formEpoch: number;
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

function FormControl({ field, id, descriptionId }: { field: Field; id: string; descriptionId?: string }) {
  const { t, i18n } = useTranslation();
  const text = useSettingsText();
  const common = {
    name: field.id,
    id,
    className: field.className,
    disabled: field.disabled,
    ref: field.attach,
    'aria-describedby': descriptionId,
  };
  const value = typeof field.value === 'boolean' ? '' : (field.value ?? '');
  const change = (event) => field.change(event.currentTarget.value);
  return (
    <Fragment key={field.revision}>
      {field.input === 'select' ? (
        <NativeSelect {...common} defaultValue={value} onChange={change}>
          {Object.entries(field.options ?? {}).map(([key, label]) => (
            <option key={key} value={key}>
              {field.formatOption
                ? field.formatOption(key, label, text)
                : key === field.unavailableOption
                  ? text(($) => $['settings-currently-unavailable'], { value: key })
                  : localizedOption(
                      field.localizedOptions,
                      i18n.language,
                      key,
                      translateKnown(t, settingsOptions, `${field.id}.${key}`, uiLabel(text, label)),
                    )}
            </option>
          ))}
        </NativeSelect>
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
  connections: 'connection-list grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[15px] mb-[22px]',
  card: 'connection-card min-w-0 rounded-[9px] border border-border bg-card p-(--panel-padding) [overflow-wrap:anywhere]',
  plain: undefined,
  fieldset: undefined,
};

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
        const children = <Blocks blocks={block.blocks} busy={busy} />;
        if (block.kind === 'fieldset')
          return (
            <fieldset key={key} id={block.id}>
              {block.title && <legend>{uiLabel(text, block.title)}</legend>}
              {children}
            </fieldset>
          );
        if (block.kind === 'card')
          return (
            <article key={key} id={block.id} className={groups.card}>
              {block.title && <h3>{uiLabel(text, block.title)}</h3>}
              {children}
            </article>
          );
        return (
          <div key={key} id={block.id} className={groups[block.kind]}>
            {children}
          </div>
        );
      }
    }
  });
}

export function SettingsTabs({ mode }: { mode: 'platform' | 'role' }) {
  const { t } = useTranslation();
  const settingsText = useSettingsText();
  const { tabs, busy } = (mode === 'platform' ? platform : role).useSnapshot();
  const active = tabs.find((tab) => tab.selected)?.id;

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
          aria-current={tab.selected ? 'page' : undefined}
          disabled={busy}
          onClick={tab.selected ? undefined : tab.activate}
        >
          {translateKnown(
            t,
            mode === 'platform' ? platformSettingsTabs : roleSettingsTabs,
            tab.id,
            uiLabel(settingsText, tab.title),
          )}
        </Button>
      ))}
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
      <Blocks blocks={model.content} busy={model.busy} />
      {model.save && (
        <form
          key={model.formEpoch}
          className="settings-editor min-w-0 rounded-[9px] border border-border bg-card p-(--panel-padding)"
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
