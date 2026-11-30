import { Fragment, memo, useLayoutEffect, useRef, type SyntheticEvent } from 'react';
import { AlertTriangle, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { localizedGraphName } from '../shared/graph-display.mts';
import { useGraphText, type GraphSelector } from '../shared/graph-text';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { Textarea } from '../shared/ui/textarea';
import { createWindowView } from '../shared/window-view';

type Field = {
  id: string;
  label: GraphSelector;
  labelKey?: GraphSelector;
  labelValues?: Record<string, string>;
  labelNames?: Record<string, { name: string; localizedNames?: Record<string, string>; userNameOverride?: boolean }>;
  value: string;
  max: number;
  change: (value: string) => void;
  multiline?: boolean;
  required?: boolean;
  direction?: string;
};
type Check = { value: boolean; change: (checked: boolean) => void };
type Addition = { id: string; kind: string; change: (kind: string) => void; fields: Field[]; remove: () => void };
type Original = {
  id: string;
  heading: string;
  text: string;
  source: string;
  conditions: string[];
  hidden: Check;
  field: Field;
};
type Profile = {
  version: number;
  fields: Field[];
  additions: Addition[];
  kinds: Record<string, GraphSelector>;
  add: () => void;
  focus?: string;
  originals: Original[];
  stale: number;
};
type Relation = { version: number; fields: Field[]; spoiler: Check & { disabled: boolean } };
type Review = { id: string; heading: string; reason: string; json: string; button: GraphSelector; remove: () => void };

const profile = createWindowView<Profile | null>(null);
const relation = createWindowView<Relation | null>(null);
const review = createWindowView<Review[]>([]);

const EditField = memo(function EditField({ field }: { field: Field }) {
  const text = useGraphText();
  const { i18n } = useTranslation();
  const values = field.labelNames
    ? Object.fromEntries(
        Object.entries(field.labelNames).map(([key, item]) => [key, localizedGraphName(item, i18n.language)]),
      )
    : field.labelValues;
  const props = {
    defaultValue: field.value,
    maxLength: field.max,
    required: field.required,
    'data-direction': field.direction,
    onInput: (event: SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      field.change(event.currentTarget.value);
    },
  };

  return (
    <Label className="edit-field flex flex-col items-stretch gap-1.5 text-xs leading-snug text-foreground">
      <span>{text(field.labelKey || field.label, values)}</span>
      {field.multiline ? (
        <Textarea {...props} rows={3} className="min-h-[84px] text-xs" />
      ) : (
        <Input {...props} className="h-9 text-xs" />
      )}
    </Label>
  );
});

export const GraphProfileFields = memo(function GraphProfileFields() {
  const __graphText = useGraphText();
  const data = profile.useSnapshot();
  const additions = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!data?.focus) return;
    const target = additions.current?.querySelector<HTMLTextAreaElement>(
      `[data-addition="${CSS.escape(data.focus)}"] textarea`,
    );
    target?.focus();
  }, [data?.focus]);

  return (
    <div id="editor-fields" className="flex flex-col gap-5">
      {data ? (
        <Fragment key={data.version}>
          <div className="flex flex-col gap-3.5">
            {data.fields.map((field) => (
              <EditField key={field.id} field={field} />
            ))}
          </div>

          <section className="detail-section flex flex-col gap-3 border-t border-border pt-4">
            <h3 className="m-0 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              {__graphText(($) => $['graph-add-personal-information'])}
            </h3>
            <div ref={additions} className="flex flex-col gap-3">
              {data.additions.map((item) => (
                <div
                  key={item.id}
                  className="edit-card flex flex-col gap-3 rounded-lg border border-border bg-card p-3.5"
                  data-addition={item.id}
                >
                  <div className="flex items-center justify-between gap-2">
                    <NativeSelect
                      aria-label={__graphText(($) => $['graph-information-category'])}
                      defaultValue={item.kind}
                      className="h-8 flex-1 text-xs"
                      onChange={(event) => item.change(event.currentTarget.value)}
                    >
                      {Object.entries(data.kinds).map(([id, label]) => (
                        <option key={id} value={id}>
                          {__graphText(label)}
                        </option>
                      ))}
                    </NativeSelect>
                    <Button
                      variant="ghost"
                      size="xs"
                      type="button"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={item.remove}
                    >
                      <Trash2 data-icon="inline-start" />
                      {__graphText(($) => $['graph-remove-entry'])}
                    </Button>
                  </div>
                  {item.fields.map((field) => (
                    <EditField key={field.id} field={field} />
                  ))}
                </div>
              ))}
            </div>
            <Button
              id="editor-add"
              variant="outline"
              size="sm"
              type="button"
              className="self-start"
              disabled={data.additions.length >= 100}
              onClick={data.add}
            >
              <Plus data-icon="inline-start" />
              {__graphText(($) => $['graph-add-information'])}
            </Button>
          </section>

          <section className="detail-section flex flex-col gap-3 border-t border-border pt-4">
            <h3 className="m-0 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              {__graphText(($) => $['graph-edit-pack-entries'])}
            </h3>
            <p className="editor-note m-0 rounded-md border border-border bg-(--surface-subtle) px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              {__graphText(
                ($) =>
                  $['graph-expand-an-entry-to-edit-or-hide-it-original-text-sources-and-story-conditions-are-retained'],
              )}
            </p>
            <div className="flex flex-col gap-2.5">
              {data.originals.map((item) => (
                <details
                  key={item.id}
                  className="edit-card group rounded-lg border border-border bg-card p-3.5"
                  data-original={item.id}
                >
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-foreground">
                    <ChevronRight
                      className="size-3.5 shrink-0 transition-transform group-open:rotate-90"
                      aria-hidden="true"
                    />
                    <span>{item.heading}</span>
                  </summary>
                  <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
                    <p className="original-text m-0 rounded-md border border-border bg-(--surface-subtle) px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground select-text">
                      <strong className="mr-1.5 font-medium text-foreground">
                        {__graphText(($) => $['graph-original-pack-text'])}
                      </strong>
                      {item.text}
                    </p>
                    {item.conditions.length > 0 ? (
                      <div className="flex flex-col gap-1.5">
                        {item.conditions.map((conditionText) => (
                          <p
                            className="condition m-0 rounded-md border border-border bg-(--surface-subtle) px-2.5 py-1.5 text-[11px] leading-relaxed text-muted-foreground"
                            key={conditionText}
                          >
                            {conditionText}
                          </p>
                        ))}
                      </div>
                    ) : null}
                    <p className="source m-0 border-t border-border pt-2.5 text-[11px] leading-relaxed text-muted-foreground">
                      {item.source}
                    </p>
                    <Label className="hide-original flex cursor-pointer items-center gap-2 text-xs font-normal text-foreground">
                      <Input
                        type="checkbox"
                        defaultChecked={item.hidden.value}
                        onChange={(event) => item.hidden.change(event.currentTarget.checked)}
                      />
                      <span>{__graphText(($) => $['graph-hide-this-entry-in-the-current-details'])}</span>
                    </Label>
                    <EditField field={item.field} />
                  </div>
                </details>
              ))}
            </div>
          </section>

          {data.stale > 0 ? (
            <div
              role="status"
              className="condition flex items-start gap-2 rounded-md border border-(--warning)/35 bg-(--warning-soft) px-3 py-2 text-xs leading-relaxed text-foreground"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-(--warning)" aria-hidden="true" />
              <span>
                {__graphText(
                  ($) =>
                    $[
                      'graph-old-revisions-need-review-and-will-be-kept-when-saving-leave-the-editor-to-review-them-from-the-top-of-the-page'
                    ],
                  {
                    count: data.stale,
                  },
                )}
              </span>
            </div>
          ) : null}
        </Fragment>
      ) : null}
    </div>
  );
});

export const GraphRelationFields = memo(function GraphRelationFields() {
  const __graphText = useGraphText();
  const data = relation.useSnapshot();
  return (
    <div id="relation-fields" className="flex flex-col gap-3.5">
      {data ? (
        <Fragment key={data.version}>
          {data.fields.map((field) => (
            <EditField key={field.id} field={field} />
          ))}
          <Label className="hide-original flex cursor-pointer items-center gap-2 rounded-md border border-border bg-(--surface-subtle) px-3 py-2.5 text-xs font-normal text-foreground">
            <Input
              id="relation-spoiler"
              type="checkbox"
              defaultChecked={data.spoiler.value}
              disabled={data.spoiler.disabled}
              onChange={(event) => data.spoiler.change(event.currentTarget.checked)}
            />
            <span>{__graphText(($) => $['graph-this-relationship-and-its-attitudes-contain-spoilers'])}</span>
          </Label>
        </Fragment>
      ) : null}
    </div>
  );
});

export const GraphReview = memo(function GraphReview() {
  const __graphText = useGraphText();
  const rows = review.useSnapshot();
  return (
    <div id="review-content" className="flex flex-col gap-4">
      {rows.map((item) => (
        <section
          className="detail-section flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
          key={item.id}
        >
          <h3 className="m-0 text-xs font-semibold text-foreground">{item.heading}</h3>
          <p className="condition m-0 rounded-md border border-(--warning)/35 bg-(--warning-soft) px-3 py-2 text-xs leading-relaxed text-foreground">
            {item.reason}
          </p>
          <Textarea
            readOnly
            rows={8}
            value={item.json}
            className="min-h-[168px] bg-(--surface-subtle) font-mono text-xs leading-relaxed"
            aria-label={__graphText(($) => $['graph-edits-awaiting-review-copyable'])}
          />
          <Button variant="outline" size="sm" type="button" className="self-start" onClick={item.remove}>
            <Trash2 data-icon="inline-start" />
            {__graphText(item.button)}
          </Button>
        </section>
      ))}
    </div>
  );
});

export const graphEditorView = {
  profile: profile.publishSync,
  relation: relation.publishSync,
  review: review.publishSync,
  reset() {
    profile.publish(null);
    relation.publish(null);
    review.publish([]);
  },
};
