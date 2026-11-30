import { useGraphText, type GraphSelector } from '../shared/graph-text';
import { Fragment, useLayoutEffect, useRef } from 'react';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { Textarea } from '../shared/ui/textarea';
import { localizedGraphName } from '../shared/graph-display.mts';
import { useTranslation } from 'react-i18next';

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

function EditField({ field }: { field: Field }) {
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
    onInput: (event) => field.change(event.currentTarget.value),
  };
  return (
    <Label className="edit-field my-4 block text-[12px]">
      <span>{text(field.labelKey || field.label, values)}</span>
      {field.multiline ? <Textarea {...props} rows={3} /> : <Input {...props} />}
    </Label>
  );
}

export function GraphProfileFields() {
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
    <div id="editor-fields">
      {data && (
        <Fragment key={data.version}>
          {data.fields.map((field) => (
            <Fragment key={field.id}>
              <EditField field={field} />
            </Fragment>
          ))}
          <section className="detail-section mt-6">
            <h3>{__graphText(($) => $['graph-add-personal-information'])}</h3>
            <div ref={additions}>
              {data.additions.map((item) => (
                <div
                  key={item.id}
                  className="edit-card my-3 rounded-[8px] border border-border bg-card p-[14px]"
                  data-addition={item.id}
                >
                  <NativeSelect
                    aria-label={__graphText(($) => $['graph-information-category'])}
                    defaultValue={item.kind}
                    onChange={(event) => item.change(event.currentTarget.value)}
                  >
                    {Object.entries(data.kinds).map(([id, label]) => (
                      <option key={id} value={id}>
                        {__graphText(label)}
                      </option>
                    ))}
                  </NativeSelect>
                  {item.fields.map((field) => (
                    <Fragment key={field.id}>
                      <EditField field={field} />
                    </Fragment>
                  ))}
                  <Button variant="ghost" type="button" onClick={item.remove}>
                    {__graphText(($) => $['graph-remove-entry'])}
                  </Button>
                </div>
              ))}
            </div>
            <Button
              id="editor-add"
              variant="ghost"
              type="button"
              disabled={data.additions.length >= 100}
              onClick={data.add}
            >
              {__graphText(($) => $['graph-add-information'])}
            </Button>
          </section>
          <section className="detail-section mt-6">
            <h3>{__graphText(($) => $['graph-edit-pack-entries'])}</h3>
            <p className="editor-note text-[12px] leading-[1.8] text-muted-foreground">
              {__graphText(
                ($) =>
                  $['graph-expand-an-entry-to-edit-or-hide-it-original-text-sources-and-story-conditions-are-retained'],
              )}
            </p>
            {data.originals.map((item) => (
              <details
                key={item.id}
                className="edit-card my-3 rounded-[8px] border border-border bg-card p-[14px]"
                data-original={item.id}
              >
                <summary>{item.heading}</summary>
                <p className="original-text select-text whitespace-pre-wrap text-[12px] leading-[1.8] text-muted-foreground">
                  <strong>{__graphText(($) => $['graph-original-pack-text'])}</strong>
                  {item.text}
                </p>
                {item.conditions.map((text) => (
                  <p className="condition mt-2! text-[11px]! text-foreground" key={text}>
                    {text}
                  </p>
                ))}
                <p className="source mt-5 border-t border-border pt-3 text-[10px] leading-[1.8] text-muted-foreground">
                  {item.source}
                </p>
                <Label className="hide-original mt-3 flex items-center gap-2 text-[12px]">
                  <Input
                    type="checkbox"
                    defaultChecked={item.hidden.value}
                    onChange={(event) => item.hidden.change(event.currentTarget.checked)}
                  />
                  <span>{__graphText(($) => $['graph-hide-this-entry-in-the-current-details'])}</span>
                </Label>
                <EditField field={item.field} />
              </details>
            ))}
          </section>
          {data.stale > 0 && (
            <p className="condition mt-2! text-[11px]! text-foreground">
              {__graphText(
                ($) =>
                  $[
                    'graph-old-revisions-need-review-and-will-be-kept-when-saving-leave-the-editor-to-review-them-from-the-top-of-the-page'
                  ],
                {
                  count: data.stale,
                },
              )}
            </p>
          )}
        </Fragment>
      )}
    </div>
  );
}

export function GraphRelationFields() {
  const __graphText = useGraphText();
  const data = relation.useSnapshot();
  return (
    <div id="relation-fields">
      {data && (
        <Fragment key={data.version}>
          {data.fields.map((field) => (
            <Fragment key={field.id}>
              <EditField field={field} />
            </Fragment>
          ))}
          <Label className="hide-original mt-3 flex items-center gap-2 text-[12px]">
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
      )}
    </div>
  );
}

export function GraphReview() {
  const __graphText = useGraphText();
  return (
    <div id="review-content">
      {review.useSnapshot().map((item) => (
        <section className="detail-section mt-6" key={item.id}>
          <h3>{item.heading}</h3>
          <p className="condition mt-2! text-[11px]! text-foreground">{item.reason}</p>
          <Textarea
            readOnly
            rows={8}
            value={item.json}
            aria-label={__graphText(($) => $['graph-edits-awaiting-review-copyable'])}
          />
          <Button variant="ghost" type="button" onClick={item.remove}>
            {__graphText(item.button)}
          </Button>
        </section>
      ))}
    </div>
  );
}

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
