import { useCompanionText } from '../shared/companion-text';
import { libraryText, useLibraryText } from '../shared/dialogue-library-text';
import { localizedDialogueCombo } from '../shared/dialogue-library-label.mts';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { Fragment, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { Textarea } from '../shared/ui/textarea';

type Combo = {
  id: string;
  label: string;
  scope: string;
  scene?: string;
  outfit?: string;
  helmet?: boolean;
  display?: {
    scene: string;
    outfit: string;
    pose: string;
    localized?: Record<string, { outfit?: string; pose?: string }>;
  };
  restricted?: boolean;
  parts: string[];
};
type ComboSettings = { id: string; counts: Record<string, number> };
type Category = 'normal' | 'special';
type Row = {
  id: string;
  comboId: string;
  part: string;
  text: string;
  category: Category;
  consumed?: boolean;
  librarySource: string;
  day: string;
  context: { relationshipLabel?: string };
  canon?: { status: string; reason?: string };
  suitable?: boolean;
};
type Labels = Record<string, string>;
type Option = readonly [value: string, label: string];
type OptionsId = 'local-combo' | 'local-part' | 'filter-combo' | 'filter-part';
type Config = {
  catalog: Combo[];
  combos: ComboSettings[];
  defaults: Record<string, number>;
  labels: Labels;
  adultMode: boolean;
  choose: (combo: Combo, checked: boolean) => void;
  setCount: (comboId: string, part: string, count: number) => void;
};
type Candidates = {
  rows: Row[];
  catalog: Combo[];
  labels: Labels;
  view: 'drafts' | 'retained';
  version: number;
  select: (id: string, checked: boolean) => void;
  edit: (rowId: string, text: string, category: Category) => Promise<void>;
};

function createView<T>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    publish(next: T) {
      state = next;
      for (const listener of listeners) listener();
    },
  };
}

const options = createView<Partial<Record<OptionsId, Option[]>>>({});
const config = createView<Config | null>(null);
const candidates = createView<Candidates | null>(null);
const selected = createView<ReadonlySet<string>>(new Set());

export const dialogueLibraryView = {
  comboLabel: (combo: Combo) => localizedDialogueCombo(combo, i18n.language, libraryText),
  setOptions(id: OptionsId, entries: Option[]) {
    // The existing selection controller reads the native select immediately after a catalog refresh.
    flushSync(() => options.publish({ ...options.getSnapshot(), [id]: entries }));
  },
  setConfig: config.publish,
  setCandidates: candidates.publish,
  setSelected: (ids: Iterable<string>) => selected.publish(new Set(ids)),
};

export function LibrarySelect({ name, placeholder }: { name: OptionsId; placeholder?: string }) {
  const entries = useSyncExternalStore(options.subscribe, options.getSnapshot)[name] ?? [];
  return (
    <NativeSelect id={`library-${name}`}>
      {placeholder && <option value="">{placeholder}</option>}
      {entries.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </NativeSelect>
  );
}

export function LibraryCombos() {
  const __companionText = useCompanionText();
  const data = useSyncExternalStore(config.subscribe, config.getSnapshot);
  if (!data) return <div id="library-combos" />;
  const edge = data.catalog.filter((combo) => combo.scope === 'edge');
  const body = data.catalog.filter((combo) => combo.scope !== 'edge');
  return (
    <div id="library-combos">
      {edge.length > 0 && (
        <h3>{__companionText(($) => $['companion-screen-edge-interaction-independent-settings-for-all-outfits'])}</h3>
      )}
      {edge.map((combo) => (
        <Fragment key={combo.id}>
          <LibraryCombo combo={combo} data={data} />
        </Fragment>
      ))}
      {body.length > 0 && <h3>{__companionText(($) => $['companion-body-touch-settings-per-pose-and-outfit'])}</h3>}
      {body.map((combo) => (
        <Fragment key={combo.id}>
          <LibraryCombo combo={combo} data={data} />
        </Fragment>
      ))}
    </div>
  );
}

function LibraryCombo({ combo, data }: { combo: Combo; data: Config }) {
  const __companionText = useCompanionText();
  const text = useLibraryText();
  const { i18n } = useTranslation();
  const name = localizedDialogueCombo(combo, i18n.language, text);
  const row = data.combos.find((item) => item.id === combo.id);
  const restricted = combo.restricted && !data.adultMode;
  return (
    <details className="library-combo p-[9px_0] border-t border-border" open={!!row}>
      <summary>
        <Label className="check">
          <Input
            type="checkbox"
            checked={!!row}
            disabled={restricted}
            aria-label={text(($) => $['dialogue-generate-for'], { name })}
            onChange={(event) => data.choose(combo, event.currentTarget.checked)}
          />
          {name}
          {restricted && __companionText(($) => $['companion-enable-adult-assets-first'])}
        </Label>
      </summary>
      <div className="library-counts gap-[8px] p-[12px_0_3px] grid grid-cols-[repeat(5,minmax(0,1fr))]" hidden={!row}>
        {combo.parts.map((part) => {
          const count = row?.counts[part] ?? data.defaults[part];
          return (
            <Label key={part}>
              {data.labels[part]}
              <Input
                key={count}
                type="number"
                min={0}
                max={10}
                step={1}
                defaultValue={count}
                disabled={restricted}
                aria-label={text(($) => $['dialogue-daily-count-for'], { combo: name, part: data.labels[part] })}
                onBlur={(event) => {
                  const input = event.currentTarget;
                  const value = Math.max(0, Math.min(10, Math.floor(Number(input.value) || 0)));
                  input.value = String(value);
                  if (value !== count) data.setCount(combo.id, part, value);
                }}
              />
            </Label>
          );
        })}
      </div>
    </details>
  );
}

export function LibraryRows() {
  const __companionText = useCompanionText();
  const data = useSyncExternalStore(candidates.subscribe, candidates.getSnapshot);
  const selectedIds = useSyncExternalStore(selected.subscribe, selected.getSnapshot);
  return (
    <div
      id="library-rows"
      className="library-rows grid gap-[9px]"
      aria-label={__companionText(($) => $['companion-candidates-and-local-dialogue-library'])}
    >
      {data && data.rows.length === 0 && (
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
          {data.view === 'drafts'
            ? __companionText(
                ($) => $['companion-no-candidates-for-today-select-combinations-and-save-settings-before-generating'],
              )
            : __companionText(($) => $['companion-no-saved-dialogue-matches-these-filters'])}
        </p>
      )}
      {data?.rows.map((row) => (
        <Fragment key={`${data.version}:${row.id}`}>
          <LibraryRow row={row} data={data} selected={selectedIds.has(row.id)} />
        </Fragment>
      ))}
    </div>
  );
}

function LibraryRow({ row, data, selected }: { row: Row; data: Candidates; selected: boolean }) {
  const __companionText = useCompanionText();
  const text = useLibraryText();
  const { i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const part = data.labels[row.part];
  const combination = data.catalog.find((combo) => combo.id === row.comboId);
  const category = text(
    row.category === 'special' ? ($) => $['dialogue-special-once-only'] : ($) => $['dialogue-daily-rotation'],
  );
  const source = text(
    row.librarySource === 'candidate'
      ? ($) => $['dialogue-today-s-model-candidate']
      : ($) => $['dialogue-local-dialogue-library'],
  );
  return (
    <article className="library-entry p-[12px_14px] bg-card border border-border border-l-[2px]">
      <Label className="library-entry-head text-foreground m-0 flex items-center gap-[8px] text-[12px] leading-none">
        <Input
          type="checkbox"
          value={row.id}
          checked={selected}
          aria-label={text(($) => $['dialogue-select-dialogue-for'], { part })}
          onChange={(event) => data.select(row.id, event.currentTarget.checked)}
        />
        <span>{`${part} · ${category}${row.consumed ? ' · ' + text(($) => $['dialogue-triggered']) : ''}`}</span>
      </Label>
      <p className="library-text whitespace-pre-wrap [overflow-wrap:anywhere] leading-[1.8] m-[9px_0] text-[13px] text-foreground">
        {row.text}
      </p>
      <small>{`${source} / ${row.day} / ${combination ? localizedDialogueCombo(combination, i18n.language, text) : row.comboId} / ${row.context.relationshipLabel || text(($) => $['dialogue-legacy-dialogue-original-text-retained'])}`}</small>
      <Button
        type="button"
        variant="ghost"
        className="text-button"
        disabled={editing}
        onClick={() => flushSync(() => setEditing(true))}
      >
        {__companionText(($) => $['companion-edit-dialogue'])}
      </Button>
      {row.canon?.status === 'ooc' && (
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground library-warning">
          {text(
            ($) =>
              $[
                'dialogue-source-consistency-check-failed-the-original-can-be-retained-but-it-will-not-play-automatically'
              ],
            {
              reason: row.canon.reason || '',
            },
          )}
        </p>
      )}
      {row.suitable === false && (
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground library-warning">
          {__companionText(
            ($) =>
              $[
                'companion-model-suggestion-check-whether-the-scene-or-character-is-appropriate-you-can-keep-the-original-text'
              ],
          )}
        </p>
      )}
      {editing && (
        <form
          className="library-edit flex gap-[8px] flex-wrap mt-[10px]"
          onSubmit={async (event) => {
            event.preventDefault();
            if (saving) return;
            const values = new FormData(event.currentTarget);
            setSaving(true);
            setError('');
            try {
              await data.edit(row.id, String(values.get('text')), values.get('category') as Category);
            } catch (error) {
              setError((error as Error).message);
            } finally {
              setSaving(false);
            }
          }}
        >
          <Textarea
            name="text"
            autoFocus
            defaultValue={row.text}
            rows={4}
            maxLength={2000}
            required
            aria-label={__companionText(($) => $['companion-edit-line-content'])}
          />
          <NativeSelect
            name="category"
            defaultValue={row.category}
            aria-label={__companionText(($) => $['companion-dialogue-category'])}
          >
            <option value="normal">{__companionText(($) => $['companion-daily-rotation'])}</option>
            <option value="special">{__companionText(($) => $['companion-special-once-only'])}</option>
          </NativeSelect>
          <Button type="submit" variant="ghost" className="primary" disabled={saving}>
            {__companionText(($) => $['companion-save-changes'])}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setEditing(false);
              setError('');
            }}
          >
            {__companionText(($) => $['companion-cancel'])}
          </Button>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground" role="status">
            {error}
          </p>
        </form>
      )}
    </article>
  );
}

declare global {
  interface Window {
    DesketLibraryView: typeof dialogueLibraryView;
  }
}
