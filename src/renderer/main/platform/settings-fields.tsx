import { Fragment, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { settingsFields, settingsOptions, translateKnown } from '../../shared/dynamic-selectors';
import { localizedOption } from '../../shared/i18n';
import { useSettingsText } from '../../shared/settings-text';
import { Input } from '../../shared/ui/input';
import { MultiSelect } from '../../shared/ui/multi-select';
import { NativeSelect } from '../../shared/ui/native-select';
import { FieldCopy } from '../../shared/ui/field';
import { Label } from '../../shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../shared/ui/select';
import { NativeSwitch } from '../../shared/ui/switch';
import { Textarea } from '../../shared/ui/textarea';
import { renderMultilineCopy } from '../../shared/ui/tooltip';
import { cn } from '../../shared/ui/utils';
import { uiLabel, type Block, type Field } from './settings-model';
import { isVisualSelectField, VisualOptionCards } from './visual-settings-controls';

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
  const native = useRef<HTMLSelectElement>(null);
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
    // Live previews read the attached control before React commits this selection.
    if (native.current) native.current.value = next;
    setSelected(next);
    field.change(next);
  };
  return (
    <div className="relative w-full min-w-0">
      <NativeSelect
        name={field.id}
        id={id + '-native'}
        className={cn('sr-only', field.className)}
        tabIndex={-1}
        aria-hidden="true"
        disabled={field.disabled}
        ref={(node) => {
          native.current = node;
          field.attach?.(node);
        }}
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
      </NativeSelect>
      {isVisualSelectField(field.id) ? (
        <VisualOptionCards
          fieldId={field.id}
          id={id}
          descriptionId={descriptionId}
          disabled={field.disabled}
          selected={selected}
          options={options}
          onSelect={(nextKey) => handleSelect(encode(nextKey))}
        />
      ) : options.length >= 10 ? (
        <MultiSelect
          single
          id={id}
          label={translateKnown(
            t,
            settingsFields,
            field.id,
            field.formatLabel ? field.formatLabel(text) : uiLabel(text, field.label),
          )}
          descriptionId={descriptionId}
          disabled={field.disabled}
          value={[selected]}
          onChange={([next]) => handleSelect(encode(next))}
          options={options.map((item) => ({ value: item.key, label: item.text }))}
        />
      ) : (
        <Select value={encode(selected)} onValueChange={handleSelect} disabled={field.disabled}>
          <SelectTrigger
            id={id}
            aria-describedby={descriptionId}
            className="h-field-control w-full min-w-0 border-border bg-card px-row text-body text-foreground shadow-none"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((opt) => (
              <SelectItem key={opt.key} value={encode(opt.key)} className="text-body">
                {opt.text}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

export function FormControl({ field, id, descriptionId }: { field: Field; id: string; descriptionId?: string }) {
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
        <NativeSwitch
          {...common}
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
          onBlur={() => field.commit?.()}
          onKeyUp={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') field.commit?.();
          }}
          onPointerUp={() => field.commit?.()}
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

export function FormField({ field, inherited }: { field: Field; inherited?: Extract<Block, { type: 'inherited' }> }) {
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
  const impact = field.impact?.(text);
  const descriptionId =
    [inherited && sourceId, (field.help || impact) && helpId].filter(Boolean).join(' ') || undefined;

  const visualSelect = field.input === 'select' && isVisualSelectField(field.id);

  return (
    <div
      className={cn(
        'settings-field grid min-w-0 items-center gap-x-panel gap-y-control py-row',
        visualSelect
          ? 'grid-cols-1 @min-[680px]:grid-cols-[minmax(0,1fr)_minmax(260px,380px)]'
          : 'grid-cols-[minmax(0,1fr)_minmax(0,clamp(180px,44cqi,310px))]',
      )}
      id={inherited?.id}
      data-layout={field.input === 'textarea' || visualSelect ? 'stacked' : undefined}
    >
      <FieldCopy htmlFor={id} label={label} tip={field.tip ? uiLabel(text, field.tip) : undefined} tipLabel={label}>
        {inherited && (
          <p id={sourceId}>
            {inherited.sourceValue === undefined
              ? inherited.source
              : text(
                  inherited.override.value
                    ? ($) => $['settings-use-global-again']
                    : inherited.sourceValue.collection
                      ? ($) => $['settings-following-collection']
                      : ($) => $['settings-following-global'],
                  {
                    value: inherited.sourceValue.selector
                      ? text(inherited.sourceValue.selector)
                      : translateKnown(
                          t,
                          settingsOptions,
                          `${inherited.sourceValue.fieldId}.${inherited.sourceValue.value}`,
                          inherited.sourceValue.label,
                        ),
                  },
                )}
          </p>
        )}
        {(field.help || impact) && (
          <div
            id={helpId}
            className="mt-tight grid gap-0.5 text-caption leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"
          >
            {field.help && <p className="m-0">{renderMultilineCopy(uiLabel(text, field.help))}</p>}
            {impact && <p className="m-0">{renderMultilineCopy(impact)}</p>}
          </div>
        )}
      </FieldCopy>
      <div className="settings-field-control flex min-w-0 flex-wrap items-center justify-end gap-x-field gap-y-compact">
        {inherited && (
          <div
            data-guide-target={field.id}
            className="settings-override me-auto inline-flex items-center gap-control rounded-full border border-border/80 bg-surface-subtle px-control py-tight"
          >
            <Label htmlFor={uid + '-override'} className="text-caption leading-snug text-muted-foreground">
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
