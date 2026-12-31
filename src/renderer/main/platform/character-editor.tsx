import { TaskGuide } from './guidance';
import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState } from 'react';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { useWindowAppearance } from '../../shared/window-appearance';
import type { DragEvent } from 'react';
import {
  CopyPlus,
  Download,
  FilePlus2,
  FolderOpen,
  ImagePlus,
  Layers,
  Lock,
  PackageOpen,
  Plus,
  Save,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button } from '../../shared/ui/button';
import { IconTooltipButton } from '../../shared/ui/tooltip';
import { Toolbar } from '../../shared/ui/page-layout';
import { Field } from '../../shared/ui/field';
import { Input } from '../../shared/ui/input';
import { NativeSelect } from '../../shared/ui/native-select';
import { SegmentedControl } from '../../shared/ui/segmented-control';
import { Textarea } from '../../shared/ui/textarea';
import { useEditorText } from './character-editor-translation';
import { EditorLayerTile } from './character-editor-tile';
import { ArtworkPreset } from './package-management/artwork-preset';
import { PlatformBrand, PlatformTitleBar } from './window-navigation';
import { EditorProperties, type Choice, type PropertyTarget } from './character-editor-properties';
import {
  decodeArtwork,
  EditorCanvas,
  type Anchor,
  type Artwork,
  type Motion,
  type Move,
  type Palette,
} from './character-editor-canvas';

type Details = { name: string; version: string; description: string; persona: string };
type Draft = Details & {
  token: string;
  characterId: string;
  sourceName: string;
  dirty: boolean;
  canAddSitting: boolean;
  defaultPose: string;
  defaultOutfit: string;
  poses: (Choice & { outfits: Choice[] })[];
};
type Call = (command: string, input?: Record<string, unknown>) => Promise<any>;
type Installed = { contentHash: string; name: string; version: string };
type History = { past: Move[]; future: Move[] };
const emptyHistory: History = { past: [], future: [] };
const groupOrder = ['body', 'part', 'headwear', 'waist', 'eyes', 'neutral', 'eat'];
function groupRank(group: string) {
  const index = groupOrder.indexOf(group);
  return index < 0 ? groupOrder.length : index;
}

function details(draft: Draft): Details {
  return { name: draft.name, version: draft.version, description: draft.description, persona: draft.persona };
}

async function readDrop(file: File, label: string) {
  if (file.size > 16 * 1024 * 1024) throw Error(label);
  const response = await fetch('/_media/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: file,
  });
  if (!response.ok) throw Error(label);
  return { upload: await response.json(), fileName: file.name };
}

function releaseArtwork(cache: Map<string, Artwork>, keep = new Map<string, Artwork>()) {
  const retained = new Set(keep.values());
  for (const item of new Set(cache.values())) if (!retained.has(item)) URL.revokeObjectURL(item.thumbnail);
}

export function CharacterEditor({ call }: { call: Call }) {
  useWindowAppearance();
  const labels = useEditorText();
  const { t } = useTranslation();
  const [exported, setExported] = useState(false);
  const request = (command: string, input?: Record<string, unknown>) => call('character-editor:' + command, input);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [form, setForm] = useState<Details | null>(null);
  const [newForm, showNew] = useState(true);
  const [newName, setNewName] = useState('');
  const [newId, setNewId] = useState('');
  const [installed, setInstalled] = useState<Installed[]>([]);
  const [installedHash, setInstalledHash] = useState('');
  const [selected, setSelected] = useState({ pose: '', outfit: '' });
  const [palette, setPalette] = useState<Palette | null>(null);
  const [images, setImages] = useState(new Map<string, Artwork>());
  const [motion, setMotion] = useState<Motion>('idle');
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [slot, setSlot] = useState('');
  const [reveal, setReveal] = useState(false);
  const [wear, setWear] = useState<Record<string, string>>({});
  const [properties, setProperties] = useState<PropertyTarget | null>(null);
  const [history, setHistory] = useState<History>(emptyHistory);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [signing, setSigning] = useState<{ token: string; name: string } | null>(null);
  const [keyId, setKeyId] = useState('');
  const [preset, setPreset] = useState('balanced');
  const lock = useRef(false);
  const cache = useRef(new Map<string, Artwork>());
  useEffect(() => () => releaseArtwork(cache.current), []);
  const token = draft?.token;
  const selection = { token, ...selected, reveal };
  const activePose = draft?.poses.find((item) => item.id === selected.pose);
  const activeOutfit = activePose?.outfits.find((item) => item.id === selected.outfit);
  const worn = Object.keys(palette?.extras || {}).filter((key) => {
    const extra = palette.extras[key];
    if (extra.kind === 'part') return true;
    if (extra.outfits && !extra.outfits.includes(selected.outfit)) return false;
    return wear[extra.kind] === undefined ? extra.default : wear[extra.kind] === key;
  });
  const dirty = draft && (draft.dirty || Object.entries(details(draft)).some(([key, value]) => form[key] !== value));
  useEffect(() => {
    window.__desketCanRelease = () =>
      !lock.current && !busy && !dirty && !properties && !newName && !newId && !signing && !keyId;
    return () => {
      delete window.__desketCanRelease;
    };
  }, [busy, dirty, properties, newName, newId, signing, keyId]);

  function selectSlot(key: string) {
    setSlot(key);
    setAnchor(null);
    const extra = palette?.extras[key];
    if (extra && extra.kind !== 'part') setWear((current) => ({ ...current, [extra.kind]: key }));
  }

  function changePose(pose: Draft['poses'][number], outfit: string) {
    selectSlot('');
    setWear({});
    setHistory(emptyHistory);
    setPalette(null);
    releaseArtwork(cache.current);
    cache.current.clear();
    setImages(new Map());
    setSelected({ pose: pose.id, outfit: pose.outfits.find((item) => item.id === outfit)?.id || pose.outfits[0].id });
  }

  function openDraft(next: Draft) {
    setExported(false);
    setReveal(false);
    changePose(next.poses.find((item) => item.id === next.defaultPose) || next.poses[0], next.defaultOutfit);
    setDraft(next);
    setForm(details(next));
    showNew(false);
    setNewName('');
    setNewId('');
    setMotion('idle');
    setSigning(null);
    setKeyId('');
  }

  useEffect(() => {
    document.title = [dirty ? '*' : '', form?.name, labels.title].filter(Boolean).join(' ');
  }, [form?.name, dirty, labels]);

  useEffect(() => {
    let active = true;
    function refresh() {
      void request('roles')
        .then((rows) => {
          if (active) setInstalled(rows);
        })
        .catch((problem) => setError(problem.message));
    }
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    void request('view')
      .then((value) => {
        if (active && value && !lock.current) openDraft(value);
      })
      .catch((problem) => setError(problem.message));
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void request('palette', selection)
      .then((value) => {
        if (active) setPalette(value);
      })
      .catch((problem) => {
        if (active) setError(problem.message);
      });
    return () => {
      active = false;
    };
  }, [token, selected, reveal]);

  useEffect(() => {
    if (!palette) return;
    let active = true;
    const source = Object.keys(palette.layers).filter((id) => palette.layers[id].image);
    const available = new Map<string, Artwork>();
    for (const id of source) if (cache.current.has(id)) available.set(id, cache.current.get(id));
    releaseArtwork(cache.current, available);
    cache.current = available;
    setImages(new Map(available));
    async function load() {
      for (const id of source) {
        if (!active) return;
        if (available.has(id)) continue;
        try {
          const { url } = await request('image', { ...selection, id });
          if (!active) return;
          const artwork = await decodeArtwork(url);
          if (!active) return URL.revokeObjectURL(artwork.thumbnail);
          available.set(id, artwork);
          setImages(new Map(available));
        } catch (problem) {
          if (active) setError(`${palette.layers[id].file} / ${problem.message}`);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [palette]);

  async function run(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await task();
    } catch (problem) {
      setError(String(problem?.message || problem));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function open(command: string, input = {}) {
    if (dirty && !(await request('confirm', { message: labels.discard })).approved) return;
    const next = await request(command, input);
    if (!next.cancelled) openDraft(next);
  }

  function newCharacter(file?: File) {
    return run(async () => {
      const characterId = newId.trim();
      if (!newName.trim() || (characterId && !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(characterId)))
        throw Error(labels.badName);
      await open('new', {
        name: newName.trim(),
        characterId,
        ...(file ? await readDrop(file, labels.pngTooLarge) : {}),
      });
    });
  }
  function drop(event: DragEvent, useFile: (file: File) => void) {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file && !busy) useFile(file);
  }
  function replace(key: string, file?: File) {
    return run(async () => {
      const art = file ? await readDrop(file, labels.pngTooLarge) : {};
      const next = await request('replace', { ...selection, slot: key, ...art });
      if (next.cancelled) return;
      setPalette(next);
      selectSlot(key);
      setHistory(emptyHistory);
      setDraft((previous) => ({ ...previous, dirty: true }));
    });
  }
  function move(action: Move, direction: 'undo' | 'redo' | 'new' = 'new') {
    const { slot: key, before, after } = action;
    if (before.x === after.x && before.y === after.y) return;
    return run(async () => {
      const point = direction === 'undo' ? before : after;
      const isAnchor = key === 'feet' || key === 'speech';
      const id = palette.slots[key];
      const next = isAnchor
        ? await request('anchor', { ...selection, key, point })
        : await request('move', { ...selection, slot: key, id, point });
      if (isAnchor) {
        setSlot('');
        setAnchor(key);
      } else {
        const artwork = cache.current.get(id);
        if (artwork) {
          cache.current.set(next.slots[key], artwork);
          setImages(new Map(cache.current));
        }
        selectSlot(key);
      }
      setPalette(next);
      setDraft((previous) => ({ ...previous, dirty: true }));
      const { past, future } = history;
      setHistory(
        direction === 'undo'
          ? { past: past.slice(0, -1), future: [...future, action] }
          : { past: [...past.slice(-99), action], future: direction === 'redo' ? future.slice(0, -1) : [] },
      );
    });
  }
  function travel(undo: boolean) {
    const action = (undo ? history.past : history.future).at(-1);
    if (action) void move(action, undo ? 'undo' : 'redo');
  }
  function finish(command: 'save' | 'export') {
    return run(async () => {
      if (!form.version.trim()) throw Error(labels.badVersion);
      const values = { ...form, name: form.name.trim(), version: form.version.trim() };
      const next = await request(command, { token, ...values, keyToken: signing?.token, keyId, preset });
      if (!next.cancelled) {
        setExported(command === 'export');
        setForm(values);
        setDraft((previous) => ({ ...previous, ...values, dirty: false }));
        setMessage(
          (command === 'export' ? labels.exported : labels.saved) +
            ' / ' +
            next.fileName +
            (next.archiveBytes ? ` / ${(next.archiveBytes / 1048576).toFixed(1)} MiB` : ''),
        );
      }
    });
  }

  function showProperties(target: PropertyTarget) {
    setError('');
    setProperties(target);
  }
  function updateWardrobe(options: Record<string, unknown>) {
    return run(async () => {
      if (options.operation === 'detach' && !(await request('confirm', { message: labels.confirmDetach })).approved)
        return;
      const next = await request('wardrobe', { ...selection, ...options });
      if (next.cancelled) return;
      setDraft(next.draft);
      setHistory(emptyHistory);
      setProperties(null);
      if (next.outfit !== selected.outfit) {
        changePose(
          next.draft.poses.find((item) => item.id === selected.pose),
          next.outfit,
        );
        return;
      }
      setPalette(next.palette);
      setSlot(next.slot);
      setAnchor(null);
      const extra = next.palette.extras[next.slot];
      if (extra && extra.kind !== 'part') setWear((current) => ({ ...current, [extra.kind]: next.slot }));
    });
  }
  function propertyButton(target: PropertyTarget) {
    const title = labels[target] + ' / ' + labels.properties;
    return (
      <IconTooltipButton
        size="icon-sm"
        variant="ghost"
        disabled={busy || !palette}
        tooltip={title}
        ariaLabel={title}
        onClick={() => showProperties(target)}
      >
        <SlidersHorizontal />
      </IconTooltipButton>
    );
  }

  const names = {
    body: labels.body,
    shoes: labels.shoes,
    'eyes-neutral': labels.openEyes,
    'eyes-blink': labels.blink,
    'eyes-sleep': labels.sleep,
    'neutral-0': labels.closed,
    'neutral-1': labels.half,
    'neutral-2': labels.wide,
    'eat-0': labels.closed,
    'eat-1': labels.chew1,
    'eat-2': labels.chew2,
  };
  const groups = new Map<string, string[]>();
  for (const key of Object.keys(palette?.slots || {})) {
    const group =
      palette.extras[key]?.kind ||
      (key === 'body' || key === 'shoes'
        ? 'body'
        : key.startsWith('eyes-')
          ? 'eyes'
          : key.slice(0, key.lastIndexOf('-')));
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(key);
  }
  function slotName(key: string) {
    const asset = palette.layers[palette.slots[key]];
    return (
      palette.extras[key]?.name || (asset?.label !== key && asset?.label) || names[key] || key.replace(/^eyes-/, '')
    );
  }
  function tile(key: string) {
    const id = palette.slots[key];
    const title = slotName(key);
    const role = names[key] && names[key] !== title ? names[key] : '';
    const asset = palette.layers[id];
    const extra = palette.extras[key];
    const compatible = !extra?.outfits || extra.outfits.includes(selected.outfit);
    const thumbnail = images.get(id)?.thumbnail;
    const previous = key.replace(/-(\d+)$/, (_, index) => '-' + (Number(index) - 1));
    const blocked = !id && !key.startsWith('eyes-') && /-[12]$/.test(key) && !palette.slots[previous];
    return (
      <EditorLayerTile
        key={key}
        labels={labels}
        title={title}
        role={role}
        hint={
          blocked
            ? labels.previous
            : [role, title, asset?.description, asset?.file || labels.choose].filter(Boolean).join('\n')
        }
        thumbnail={thumbnail}
        hidden={asset?.hidden}
        selected={slot === key}
        busy={busy}
        disabled={blocked}
        onSelect={() => (id ? selectSlot(slot === key ? '' : key) : void replace(key))}
        onReplace={id ? () => void replace(key) : undefined}
        wearable={
          extra && extra.kind !== 'part'
            ? {
                worn: worn.includes(key),
                compatible,
                hint: compatible ? title : labels.compatible + ' / ' + extra.outfits.join(', '),
                toggle: () => {
                  const enabled = worn.includes(key);
                  setWear((current) => ({ ...current, [extra.kind]: enabled ? '' : key }));
                  if (enabled && slot === key) selectSlot('');
                },
              }
            : undefined
        }
        onDrop={(event) =>
          drop(event, (file) => {
            if (!blocked) void replace(key, file);
          })
        }
      />
    );
  }
  return (
    <main
      className="app-shell character-editor flex h-dvh flex-col overflow-auto bg-background text-body text-foreground"
      data-editor-unsaved={dirty ? labels.quit : undefined}
      onKeyDown={(event) => {
        if (!(event.ctrlKey || event.metaKey) || !draft || busy || properties) return;
        const key = event.key.toLowerCase();
        if (key === 's') {
          event.preventDefault();
          void finish('save');
        }
        if ((key === 'z' || key === 'y') && !(event.target as HTMLElement).closest('input, textarea')) {
          event.preventDefault();
          travel(key === 'z' && !event.shiftKey);
        }
      }}
    >
      <PlatformTitleBar>
        <div className="character-editor-title mr-auto flex min-w-0 items-baseline gap-panel">
          <PlatformBrand />
          <h2 className="flex-none text-reading">{labels.title}</h2>
          {draft && (
            <span className="truncate text-muted-foreground" title={draft.characterId}>
              {dirty ? '● ' : ''}
              {form.name} / {draft.sourceName}
            </span>
          )}
        </div>
        {draft && (
          <div className="character-editor-actions flex flex-none gap-control">
            <Button
              size="sm"
              variant="outline"
              title={labels.projectHint}
              disabled={busy}
              onClick={() => void finish('save')}
            >
              <Save />
              {labels.save}
            </Button>
            <Button
              data-guide-target="export"
              size="sm"
              title={labels.projectHint}
              disabled={busy || (!!signing && !keyId.trim())}
              onClick={() => void finish('export')}
            >
              <Download />
              {labels.export}
            </Button>
          </div>
        )}
      </PlatformTitleBar>
      <Toolbar className="character-editor-files flex-none gap-tight border-b border-border bg-card px-inset py-compact">
        <Button
          size="sm"
          variant={newForm ? 'secondary' : 'ghost'}
          disabled={busy}
          onClick={() => showNew(!newForm)}
          aria-expanded={newForm}
        >
          <FilePlus2 />
          {labels.new}
        </Button>
        {(['archive', 'project'] as const).map((command) => (
          <Button key={command} size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => open(command))}>
            {command === 'archive' ? <PackageOpen /> : <FolderOpen />}
            {labels[command]}
          </Button>
        ))}
        {installed.length > 0 && (
          <div className="character-editor-installed ml-auto flex max-w-[300px] min-w-0 items-center gap-control">
            <NativeSelect
              className="max-w-[190px]"
              aria-label={labels.installed}
              value={installedHash}
              disabled={busy}
              onChange={(event) => setInstalledHash(event.target.value)}
            >
              <option value="">{labels.installed}</option>
              {installed.map((role) => (
                <option key={role.contentHash} value={role.contentHash}>
                  {role.name} / {role.version}
                </option>
              ))}
            </NativeSelect>
            <Button
              size="sm"
              disabled={busy || !installed.some((role) => role.contentHash === installedHash)}
              variant="outline"
              onClick={() => void run(() => open('installed', { hash: installedHash }))}
            >
              {labels.open}
            </Button>
          </div>
        )}
      </Toolbar>
      {newForm && (
        <form
          className={
            draft && form
              ? 'character-editor-new mx-inset my-field flex flex-wrap items-end gap-control rounded-panel border border-dashed border-guide bg-card p-panel'
              : 'character-editor-new m-auto grid w-[min(420px,90%)] gap-panel rounded-surface border border-dashed border-guide bg-card p-wide shadow-raised'
          }
          onSubmit={(event) => {
            event.preventDefault();
            void newCharacter();
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => drop(event, (file) => void newCharacter(file))}
        >
          <Field className="my-0" label={labels.name}>
            <Input
              value={newName}
              disabled={busy}
              onChange={(event) => setNewName(event.target.value)}
              maxLength={60}
              required
            />
          </Field>
          <Field className="my-0" label={labels.id}>
            <Input
              value={newId}
              disabled={busy}
              onChange={(event) => setNewId(event.target.value)}
              placeholder={labels.autoId}
              maxLength={100}
            />
          </Field>
          <Button disabled={busy} type="submit">
            <ImagePlus />
            {labels.start}
          </Button>
        </form>
      )}
      {!error && !properties && !busy && (!exported || dirty) && (
        <TaskGuide
          task="editor"
          target={
            newForm
              ? '.character-editor-new input'
              : !draft
                ? '.character-editor-files button'
                : dirty || !form?.version.trim()
                  ? '[data-guide-target=version]'
                  : '[data-guide-target=export]'
          }
          title={t(
            newForm || !draft
              ? ($) => $['core-guide-create']
              : dirty || !form?.version.trim()
                ? ($) => $['core-guide-edit']
                : ($) => $['core-guide-export'],
          )}
        >
          {t(newForm || !draft ? ($) => $['core-guide-createHint'] : ($) => $['core-guide-editHint'])}
        </TaskGuide>
      )}
      {(error || message) && (
        <p
          className={
            error
              ? 'character-editor-error bg-destructive-soft px-inset py-compact text-destructive wrap-anywhere'
              : 'character-editor-result bg-success-soft px-inset py-compact text-success wrap-anywhere'
          }
          role={error ? 'alert' : 'status'}
        >
          {error || message}
        </p>
      )}
      {draft && form && (
        <div className="character-editor-workspace grid min-h-[330px] flex-[1_0_330px] grid-cols-[minmax(0,1fr)_clamp(310px,32%,400px)] grid-rows-[minmax(0,1fr)]">
          <section className="character-editor-preview flex min-w-0 flex-col gap-control px-panel py-field">
            <Toolbar className="character-editor-filters gap-compact">
              <label
                className="flex max-w-[38%] min-w-0 items-center gap-compact whitespace-nowrap"
                title={activePose.description}
              >
                {labels.pose}
                <NativeSelect
                  value={selected.pose}
                  disabled={busy}
                  onChange={(event) =>
                    changePose(
                      draft.poses.find((pose) => pose.id === event.target.value),
                      selected.outfit,
                    )
                  }
                >
                  {draft.poses.map((pose) => (
                    <option key={pose.id} value={pose.id}>
                      {pose.name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              {propertyButton('pose')}
              <label
                className="flex max-w-[38%] min-w-0 items-center gap-compact whitespace-nowrap"
                title={activeOutfit.description}
              >
                {labels.outfit}
                <NativeSelect
                  value={selected.outfit}
                  disabled={busy}
                  onChange={(event) => changePose(activePose, event.target.value)}
                >
                  {activePose?.outfits.map((outfit) => (
                    <option key={outfit.id} value={outfit.id}>
                      {outfit.name}
                      {outfit.restricted ? ' / ' + labels.restricted : ''}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              {propertyButton('outfit')}
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !palette}
                onClick={() => showProperties('duplicate')}
              >
                <CopyPlus />
                {labels.duplicate}
              </Button>
              {draft.canAddSitting && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const next = await request('sitting', { token });
                      if (!next.cancelled) {
                        setDraft(next);
                        changePose(
                          next.poses.find((pose) => pose.id === 'sitting'),
                          selected.outfit,
                        );
                      }
                    })
                  }
                >
                  <Plus />
                  {labels.sitting}
                </Button>
              )}
            </Toolbar>
            {activeOutfit.restricted && !reveal ? (
              <div className="flex items-center justify-center gap-control">
                <Lock size={16} />
                {labels.restricted}
              </div>
            ) : palette ? (
              <EditorCanvas
                palette={palette}
                images={images}
                motion={motion}
                selected={slot}
                worn={worn}
                anchor={anchor}
                labels={labels}
                busy={busy}
                onSelect={selectSlot}
                onMove={move}
                history={history}
                onHistory={travel}
              />
            ) : (
              <PageSkeleton layout="article" label={labels.loading} />
            )}
            <Toolbar className="character-editor-modes justify-between gap-compact">
              <SegmentedControl value={slot || anchor || motion} aria-label={labels.preview}>
                {(['idle', 'talk', 'eat', 'sleep'] as const).map((mode) => (
                  <Button
                    key={mode}
                    size="sm"
                    variant="ghost"
                    aria-pressed={!anchor && !slot && motion === mode}
                    title={palette?.motions[mode]?.description || undefined}
                    onClick={() => {
                      selectSlot('');
                      setMotion(mode);
                    }}
                  >
                    {palette?.motions[mode]?.name || (mode === 'sleep' ? labels.rest : labels[mode])}
                  </Button>
                ))}
              </SegmentedControl>
              {propertyButton('motion')}
              <div className="flex gap-tight">
                {(['feet', 'speech'] as const).map((key) => (
                  <Button
                    key={key}
                    size="sm"
                    variant={anchor === key ? 'secondary' : 'ghost'}
                    aria-pressed={anchor === key}
                    onClick={() => {
                      setSlot('');
                      setAnchor(anchor === key ? null : key);
                    }}
                  >
                    {labels[key]}
                  </Button>
                ))}
              </div>
            </Toolbar>
          </section>
          <aside className="character-editor-inspector min-w-0 overflow-y-auto border-l border-border bg-card px-panel pb-wide">
            <div className="character-editor-selection sticky top-0 z-1 flex h-[48px] items-center justify-between gap-control bg-card">
              <h3
                className="flex-1 truncate text-heading"
                title={slot ? palette.layers[palette.slots[slot]]?.description : undefined}
              >
                {slot ? slotName(slot) : anchor ? labels[anchor] : labels.files}
              </h3>
              {slot && propertyButton('layer')}
              <Button size="sm" variant="outline" disabled={busy || !palette} onClick={() => showProperties('addPart')}>
                <Layers />
                {labels.addPart}
              </Button>
              {(slot || anchor) && (
                <IconTooltipButton
                  variant="ghost"
                  size="icon-sm"
                  tooltip={labels.preview}
                  ariaLabel={labels.preview}
                  onClick={() => selectSlot('')}
                >
                  <X />
                </IconTooltipButton>
              )}
            </div>
            <label className="character-editor-reveal mb-row flex cursor-pointer items-center gap-compact text-muted-foreground">
              <Input
                type="checkbox"
                checked={reveal}
                disabled={busy}
                onChange={(event) => {
                  setReveal(event.target.checked);
                  changePose(activePose, selected.outfit);
                }}
              />
              {labels.reveal}
            </label>
            {Array.from(groups)
              .sort(([first], [second]) => groupRank(first) - groupRank(second))
              .map(([group, keys]) => (
                <section key={group}>
                  {group !== 'body' && (
                    <h4 className="mt-panel mb-compact text-body wrap-anywhere">
                      {group === 'eat'
                        ? labels.chewing
                        : group === 'neutral'
                          ? labels.neutral
                          : group === 'eyes'
                            ? labels.eyes
                            : groupOrder.includes(group)
                              ? labels[group]
                              : group}
                    </h4>
                  )}
                  <ul className="character-editor-grid m-0 grid list-none grid-cols-3 gap-control p-0">
                    {keys.map(tile)}
                  </ul>
                </section>
              ))}
            {properties && palette && (
              <EditorProperties
                target={properties}
                labels={labels}
                palette={palette}
                slot={slot}
                title={
                  properties === 'motion'
                    ? motion === 'sleep'
                      ? labels.rest
                      : labels[motion]
                    : slot
                      ? slotName(slot)
                      : ''
                }
                pose={activePose}
                outfit={{ ...activeOutfit, isDefault: activeOutfit.id === draft.defaultOutfit }}
                outfits={Array.from(
                  new Map<string, Choice>(
                    draft.poses.flatMap((item) => item.outfits).map((item) => [item.id, item] as const),
                  ).values(),
                )}
                motion={motion}
                busy={busy}
                error={error}
                onClose={() => {
                  setProperties(null);
                  setError('');
                }}
                onSubmit={updateWardrobe}
              />
            )}
            <div className="character-editor-fields mt-panel grid gap-row border-t border-border py-panel">
              {(['name', 'version', 'description'] as const).map((key) => (
                <Field key={key} className="my-0" label={labels[key]}>
                  <Input
                    data-guide-target={key}
                    value={form[key]}
                    disabled={busy}
                    onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                  />
                </Field>
              ))}
              <Field className="my-0" label={labels.persona}>
                <Textarea
                  rows={3}
                  value={form.persona}
                  disabled={busy}
                  onChange={(event) => setForm({ ...form, persona: event.target.value })}
                />
              </Field>
            </div>
            <ArtworkPreset value={preset} disabled={busy} onChange={setPreset} />
            <details>
              <summary>
                {labels.sign} / {labels.optional}
              </summary>
              <div className="flex flex-wrap items-end gap-control pt-control">
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const key = await request('key');
                      if (!key.cancelled) setSigning(key);
                    })
                  }
                >
                  {signing?.name || labels.key}
                </Button>
                {signing && (
                  <Field className="my-0" label={labels.keyId}>
                    <Input value={keyId} onChange={(event) => setKeyId(event.target.value)} />
                  </Field>
                )}
              </div>
            </details>
          </aside>
        </div>
      )}
    </main>
  );
}
