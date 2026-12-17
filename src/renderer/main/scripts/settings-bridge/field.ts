import type { Field } from '../../platform/settings-model';

type FieldValue = string | number | boolean;
type FieldSpec = {
  type?: string;
  label?: Field['label'];
  options?: Field['options'];
  min?: number;
  max?: number;
  step?: number | string;
  maxLength?: number;
};
type FieldExtra = Partial<Field> & { onChange?: (value: FieldValue) => void };
type FieldContext = {
  displays: Array<{ id: string; label: string }>;
  localized?: Record<string, { labels?: Record<string, Record<string, string>> }>;
  isRole: boolean;
};

export function createFieldFactory(context: () => FieldContext) {
  return function field(id: string, spec: FieldSpec, initial: FieldValue | undefined, extra: FieldExtra = {}): Field {
    const input = spec.type === 'display' ? 'select' : spec.type || 'text';
    const current = context();
    const choices: NonNullable<Field['options']> =
      spec.type === 'display'
        ? {
            auto: (catalog) => catalog['settings-follow-current-location'],
            ...Object.fromEntries(current.displays.map((display) => [display.id, display.label])),
          }
        : spec.options || {};
    const parse = (value: FieldValue): FieldValue => (input === 'number' ? Number(value) : value);
    let draft = input === 'boolean' ? initial === true : parse(initial ?? '');
    let control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null = null;
    let renderedRevision: number | undefined;
    const labelKeys: Record<string, string> = {
      outfit: 'outfits',
      pose: 'poses',
      headwear: 'headwear',
      waist: 'waist',
    };
    const missing = input === 'select' && initial !== undefined && !Object.hasOwn(choices, String(initial));
    const field: Field = {
      type: 'field',
      id,
      label: spec.label || id,
      input,
      revision: 0,
      get value() {
        if (control && renderedRevision === field.revision) {
          return input === 'boolean' ? (control as HTMLInputElement).checked : parse(control.value);
        }
        return draft;
      },
      set value(value) {
        draft = value;
      },
      attach(next) {
        control = next;
        renderedRevision = field.revision;
      },
      options: missing ? { ...choices, [String(initial)]: String(initial) } : choices,
      unavailableOption: missing ? String(initial) : undefined,
      localizedOptions:
        current.isRole && Object.hasOwn(labelKeys, id)
          ? Object.fromEntries(
              Object.entries(current.localized || {}).map(([language, value]) => [
                language,
                value.labels?.[labelKeys[id]] || {},
              ]),
            )
          : undefined,
      min: spec.min,
      max: spec.max,
      step: spec.step,
      maxLength: input === 'textarea' ? spec.max || 3000 : spec.maxLength,
      change(next) {
        draft = parse(next);
        extra.onChange?.(draft);
      },
    };
    return Object.assign(field, extra);
  };
}

export function setField(field: Field, value: FieldValue) {
  field.value = value;
  field.revision++;
}
