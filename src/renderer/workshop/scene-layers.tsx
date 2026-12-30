import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  ImageIcon,
  Layers3,
  LockKeyhole,
  LockKeyholeOpen,
  Redo2,
  Trash2,
  Undo2,
  UserRound,
  X,
} from 'lucide-react';
import { useSceneText } from '../shared/scene-text';
import { Action, Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { Collapsible } from '../shared/ui/collapsible';
import { Field } from '../shared/ui/field';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { ScrollArea } from '../shared/ui/scroll-area';
import { createWindowView } from '../shared/window-view';
import { LayerCanvas, type Layer } from './scene-layer-canvas';
import { placeSceneLayer } from './scene-layer-order';
import type { SceneLayer, SceneLayout, SceneLocks, SceneTransform } from '../../runtime/scene-positions.cts';

const unlocked = { position: false, scale: false };
const initial: SceneTransform = { position: [0, 0], scale: 1 };
const empty: SceneLayer = { transform: initial, locks: unlocked, marks: {} };
const view = createWindowView<{
  layers: Layer[];
  layout: SceneLayout;
  status: 'idle' | 'saving' | 'saved' | 'error';
  canUndo: boolean;
  canRedo: boolean;
}>({
  layers: [],
  layout: { locks: unlocked, layers: {} },
  status: 'idle',
  canUndo: false,
  canRedo: false,
});
const editor = createWindowView({ open: false, selected: '' });

function orderedLayers(layers: Layer[], order: string[] = []) {
  const byId = new Map(layers.map((item) => [item.id, item]));
  const saved = order.filter((id) => byId.has(id));
  const placed = new Set(saved);
  const pending = saved.values();
  return layers.map((item) => (placed.has(item.id) ? byId.get(pending.next().value)! : item));
}

function moveSceneElement(element: HTMLElement, { position: [x, y], scale }: SceneTransform) {
  element.classList.add('scene-editable-layer');
  element.style.translate = `${x * 100}cqw calc(${y * 100}cqw / var(--scene-aspect))`;
  element.style.scale = String(scale);
}

function installSceneLayers(layers: Layer[], layout: SceneLayout, save: (value: SceneLayout) => Promise<unknown>) {
  let current: SceneLayout = { ...layout, order: orderedLayers(layers, layout.order).map((item) => item.id) };
  let revision = 0;
  let displayed = new Map<string, SceneTransform>();
  let displayedOrder: string[] | undefined;
  let preview: { id: string; transform: SceneTransform } | undefined;
  let status: ReturnType<typeof view.read>['status'] = 'idle';
  const snapshot = () => ({
    layout: current,
    displayed: new Map(displayed),
    displayedOrder,
    selected: editor.read().selected,
  });
  const past: ReturnType<typeof snapshot>[] = [];
  const future: typeof past = [];
  const layer = (id: string) => (Object.hasOwn(current.layers, id) ? current.layers[id] : empty);
  const visibleTransform = (id: string) => displayed.get(id) ?? layer(id).transform;
  const visibleOrder = () => displayedOrder ?? current.order;
  function render() {
    const visible = Object.fromEntries([...displayed].map(([id, transform]) => [id, { ...layer(id), transform }]));
    if (preview) visible[preview.id] = { ...layer(preview.id), transform: preview.transform };
    const ordered = orderedLayers(layers, visibleOrder());
    ordered.forEach((item, index) =>
      item.nodes.forEach((node) => {
        node.style.zIndex = String(ordered.length - index);
        node.toggleAttribute('data-scene-layer-hidden', layer(item.id).hidden === true);
      }),
    );
    view.publish({
      layers: ordered,
      layout: { ...current, order: visibleOrder(), layers: { ...current.layers, ...visible } },
      status: preview && status === 'saved' ? 'idle' : status,
      canUndo: !preview && !!past.length,
      canRedo: !preview && !!future.length,
    });
  }
  function persist() {
    status = 'saving';
    render();
    const turn = ++revision;
    function finish(result: 'saved' | 'error') {
      if (turn !== revision || active !== controller) return;
      status = result;
      render();
    }
    void save(current).then(
      () => finish('saved'),
      () => finish('error'),
    );
  }
  function commit(next: SceneLayout, changed?: { id: string; transform: SceneTransform; order?: string[] }) {
    past.push(snapshot());
    if (past.length > 60) past.shift();
    future.length = 0;
    if (changed?.order || next.order !== current.order) displayedOrder = changed?.order;
    current = next;
    if (changed) displayed.set(changed.id, changed.transform);
    persist();
  }
  function history(redo: boolean) {
    if (preview) return;
    const previous = (redo ? future : past).pop();
    if (!previous) return;
    (redo ? past : future).push(snapshot());
    current = previous.layout;
    displayed = previous.displayed;
    displayedOrder = previous.displayedOrder;
    layers.forEach((item) => item.apply(visibleTransform(item.id)));
    selectSceneLayer(previous.selected);
    persist();
  }
  const locked = (id: string, key: keyof SceneLocks) => current.locks[key] || layer(id).locked || layer(id).locks[key];
  function update(id: string, next: SceneLayer) {
    commit({ ...current, layers: { ...current.layers, [id]: next } });
  }
  function transform(
    id: string,
    proposed: SceneTransform,
    mode: 'save' | 'preview' | 'play' = 'save',
    markOrder?: string[],
  ) {
    if (preview && mode !== 'preview') return;
    const before = layer(id);
    const visible = visibleTransform(id);
    const order = markOrder ? placeSceneLayer(visibleOrder(), id, markOrder) : visibleOrder();
    const [horizontal, vertical] = proposed.position;
    const next: SceneTransform = {
      position: locked(id, 'position')
        ? visible.position
        : [Math.max(-1, Math.min(1, horizontal)), Math.max(-1, Math.min(1, vertical))],
      scale: locked(id, 'scale') ? visible.scale : Math.max(0.25, Math.min(3, proposed.scale)),
    };
    layers.find((item) => item.id === id)?.apply(next);
    if (mode === 'preview') preview = { id, transform: next };
    else if (mode === 'play') {
      displayed.set(id, next);
      displayedOrder = order;
    } else {
      const savedOrder = markOrder ? placeSceneLayer(current.order, id, markOrder) : current.order;
      const saved = {
        position: locked(id, 'position') ? before.transform.position : next.position,
        scale: locked(id, 'scale') ? before.transform.scale : next.scale,
      };
      const unchanged = (first: SceneTransform, second: SceneTransform) =>
        first.scale === second.scale && first.position.every((value, index) => value === second.position[index]);
      if (
        order === visibleOrder() &&
        savedOrder === current.order &&
        unchanged(next, visible) &&
        (!markOrder || unchanged(saved, before.transform))
      ) {
        render();
        return;
      }
      commit(
        { ...current, order: savedOrder, layers: { ...current.layers, [id]: { ...before, transform: saved } } },
        { id, transform: next, order: markOrder ? order : undefined },
      );
      return;
    }
    render();
  }
  function finishPreview(saveChange: boolean) {
    if (!preview) return false;
    const pending = preview;
    preview = undefined;
    if (saveChange) transform(pending.id, pending.transform);
    else {
      layers.find((item) => item.id === pending.id)?.apply(visibleTransform(pending.id));
      render();
    }
    return true;
  }
  function mark(id: string, name: string, remove = false) {
    if (!name.trim() || name.length > 40 || Array.from(name).some((character) => character.charCodeAt(0) < 32)) return;
    const before = layer(id);
    const marks = { ...before.marks };
    if (remove) delete marks[name];
    else if (Object.hasOwn(marks, name) || Object.keys(marks).length < 12) {
      Object.defineProperty(marks, name, {
        value: { ...visibleTransform(id), order: visibleOrder() },
        enumerable: true,
        configurable: true,
      });
    } else return;
    update(id, { ...before, marks });
  }
  const controller = {
    canPlay(id: string) {
      return !preview && !editor.read().open && !layer(id).hidden && !locked(id, 'position') && !locked(id, 'scale');
    },
    markTarget(id: string, name: string) {
      const { marks } = layer(id);
      return Object.hasOwn(marks, name) ? marks[name] : undefined;
    },
    current(id: string) {
      const transform = visibleTransform(id);
      const marks = layer(id).marks;
      const mark = Object.entries(marks).find(
        ([, value]) =>
          Math.abs(value.scale - transform.scale) < 0.0001 &&
          value.position?.every((part, index) => Math.abs(part - transform.position[index]) < 0.0001),
      )?.[0];
      return { transform, ...(mark ? { mark } : {}) };
    },
    locked,
    transform,
    finishPreview,
    history,
    retry: persist,
    mark,
    toggleLock(id: string) {
      update(id, { ...layer(id), locked: !layer(id).locked });
    },
    hide(id: string) {
      if (layer(id).locked) return;
      update(id, { ...layer(id), hidden: !layer(id).hidden });
    },
    reorder(id: string, target: string, after: boolean) {
      if (id === target || layer(id).locked) return;
      const order = [...visibleOrder()];
      const from = order.indexOf(id);
      if (from < 0 || !order.includes(target)) return;
      order.splice(from, 1);
      order.splice(order.indexOf(target) + Number(after), 0, id);
      if (order[from] === id) return;
      commit({ ...current, order });
    },
    lock(id: string | null, key: keyof SceneLocks, enabled: boolean) {
      if (id === null) commit({ ...current, locks: { ...current.locks, [key]: enabled } });
      else update(id, { ...layer(id), locks: { ...layer(id).locks, [key]: enabled } });
    },
    go(id: string, name: string, persist = true) {
      const { marks } = layer(id);
      if (
        !Object.hasOwn(marks, name) ||
        layer(id).locked ||
        layer(id).hidden ||
        (!persist && (editor.read().open || locked(id, 'position')))
      )
        return;
      const mark = marks[name];
      transform(id, mark, persist ? 'save' : 'play', mark.order);
    },
    reset(id: string) {
      transform(id, initial);
    },
  };
  layers.forEach((item) => item.apply(layer(item.id).transform));
  active = controller;
  if (!layers.some((item) => item.id === editor.read().selected)) {
    editor.publish({
      ...editor.read(),
      selected: layers.find((item) => !item.id.startsWith('scenery:'))?.id ?? layers[0]?.id ?? '',
    });
  }
  render();
  return controller;
}

let active: ReturnType<typeof installSceneLayers> | undefined;
window.installSceneLayers = installSceneLayers;
window.moveSceneElement = moveSceneElement;

function selectSceneLayer(id: string) {
  const state = editor.read();
  if (!state.open || !view.read().layers.some((layer) => layer.id === id)) return false;
  if (id !== state.selected) editor.publish({ ...state, selected: id });
  return true;
}

window.selectSceneLayer = selectSceneLayer;

export function closeSceneLayers() {
  active?.finishPreview(false);
  if (editor.read().open) editor.publish({ ...editor.read(), open: false });
}

export function SceneLayersToggle() {
  const text = useSceneText();
  const { layers } = view.useSnapshot();
  const { open } = editor.useSnapshot();
  const title = text(($) => $['scene-layers']);
  return (
    <Button
      id="scene-layers-trigger"
      className="scene-layer-tools"
      type="button"
      size="compact"
      variant={open ? 'default' : 'outline'}
      hidden={!layers.length}
      aria-label={title}
      title={title}
      aria-expanded={open}
      aria-controls="scene-layers-panel"
      onClick={() => {
        if (open) closeSceneLayers();
        else editor.publish({ ...editor.read(), open: true });
      }}
    >
      <Layers3 aria-hidden="true" />
      <span>{title}</span>
    </Button>
  );
}

export function SceneLayers() {
  const text = useSceneText();
  const { layers, layout, status, canUndo, canRedo } = view.useSnapshot();
  const { open, selected } = editor.useSnapshot();
  const [dragged, setDragged] = useState('');
  const [drop, setDrop] = useState<{ id: string; after: boolean }>();
  const layer = layers.find((item) => item.id === selected) ?? layers[0];
  const layerLocked = layer && layout.layers[layer.id]?.locked;
  const index = layer ? layers.indexOf(layer) : -1;
  const title = text(($) => $['scene-layers']);
  const forward = text(($) => $['scene-layer-forward']);
  const backward = text(($) => $['scene-layer-backward']);
  const close = text(($) => $['scene-layer-close']);
  const undo = text(($) => $['scene-layer-undo']);
  const redo = text(($) => $['scene-layer-redo']);
  const posLabel = text(($) => $['scene-layer-lock-position']);
  const scaleLabel = text(($) => $['scene-layer-lock-scale']);
  function move(direction: -1 | 1) {
    const target = layers[index + direction];
    if (layer && target) active?.reorder(layer.id, target.id, direction > 0);
  }
  function closeDock() {
    closeSceneLayers();
    requestAnimationFrame(() => document.getElementById('scene-layers-trigger')?.focus());
  }
  useEffect(() => {
    if (open) document.querySelector<HTMLElement>('.scene-layer-select[aria-pressed=true]')?.focus();
  }, [open]);
  useEffect(() => {
    if (open) document.querySelector('.scene-layer-stack [data-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [open, selected, index]);
  useEffect(() => {
    if (!open) return;
    function shortcuts(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || document.querySelector(':popover-open')) return;
      const target = event.target as HTMLElement;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!active?.finishPreview(false)) closeDock();
        return;
      }
      if (
        target.closest('input:not([type=range], [type=checkbox]), textarea, select, [contenteditable=true]') ||
        event.altKey
      )
        return;
      if (event.ctrlKey || event.metaKey) {
        const key = event.key.toLowerCase();
        if (key === 'z' || key === 'y') {
          event.preventDefault();
          active?.history(key === 'y' || event.shiftKey);
        }
        return;
      }
      if (!target.closest('.scene-layer-select, .scene-layer-canvas')) return;
      const horizontal = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
      const vertical = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
      if (!horizontal && !vertical) return;
      event.preventDefault();
      const id = editor.read().selected;
      const current = view.read().layout.layers[id] ?? empty;
      if (current.hidden || active?.locked(id, 'position')) return;
      const { position, scale } = current.transform;
      const step = event.shiftKey ? 0.01 : 0.001;
      active?.transform(id, { position: [position[0] + horizontal * step, position[1] + vertical * step], scale });
    }
    document.addEventListener('keydown', shortcuts);
    return () => document.removeEventListener('keydown', shortcuts);
  }, [open]);
  return (
    <aside id="scene-layers-panel" className="scene-layer-dock" aria-label={title} hidden={!open || !layer}>
      <header className="scene-layer-dock-header">
        <Layers3 aria-hidden="true" />
        <strong>{title}</strong>
        <span role="status">
          {status === 'saving' && text(($) => $['scene-layer-saving'])}
          {status === 'saved' && text(($) => $['scene-layer-saved'])}
        </span>
        <IconTooltipButton
          type="button"
          size="icon-xs"
          variant="ghost"
          ariaLabel={undo}
          tooltip={undo}
          disabled={!canUndo}
          onClick={() => active?.history(false)}
        >
          <Undo2 />
        </IconTooltipButton>
        <IconTooltipButton
          type="button"
          size="icon-xs"
          variant="ghost"
          ariaLabel={redo}
          tooltip={redo}
          disabled={!canRedo}
          onClick={() => active?.history(true)}
        >
          <Redo2 />
        </IconTooltipButton>
        <IconTooltipButton
          type="button"
          size="icon-xs"
          variant="ghost"
          ariaLabel={close}
          tooltip={close}
          onClick={closeDock}
        >
          <X />
        </IconTooltipButton>
      </header>
      <p className="scene-layer-hint">{text(($) => $['scene-layer-hint'])}</p>
      <div className="scene-layer-stack-header">
        <span>{text(($) => $['scene-layer-stack'])}</span>
        <div>
          <IconTooltipButton
            type="button"
            size="icon-xs"
            variant="ghost"
            ariaLabel={forward}
            tooltip={forward}
            disabled={layerLocked || index <= 0}
            onClick={() => move(-1)}
          >
            <ChevronUp />
          </IconTooltipButton>
          <IconTooltipButton
            type="button"
            size="icon-xs"
            variant="ghost"
            ariaLabel={backward}
            tooltip={backward}
            disabled={layerLocked || index < 0 || index >= layers.length - 1}
            onClick={() => move(1)}
          >
            <ChevronDown />
          </IconTooltipButton>
        </div>
      </div>
      <ScrollArea className="scene-layer-stack" viewport={{ tabIndex: -1 }}>
        <ol>
          {layers.map((item, rowIndex) => {
            const properties = layout.layers[item.id];
            const hidden = properties?.hidden === true;
            const locked = properties?.locked === true;
            const lock = text(($) => $['scene-layer-lock'], { name: item.label });
            const unlock = text(($) => $['scene-layer-unlock'], { name: item.label });
            const visibility = text(hidden ? ($) => $['scene-layer-show'] : ($) => $['scene-layer-hide'], {
              name: item.label,
            });
            const thumb =
              item.thumbnail || item.nodes.find((node) => node instanceof HTMLImageElement)?.getAttribute('src');
            return (
              <li
                key={item.id}
                data-selected={item.id === layer?.id}
                data-layer-visible={!hidden}
                data-insert={drop?.id === item.id ? (drop.after ? 'after' : 'before') : undefined}
                onDragOver={(event) => {
                  if (!dragged) return;
                  if (dragged === item.id) {
                    setDrop(undefined);
                    return;
                  }
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  const row = event.currentTarget.getBoundingClientRect();
                  const after = event.clientY > row.top + row.height / 2;
                  if (drop?.id !== item.id || drop.after !== after) setDrop({ id: item.id, after });
                }}
                onDrop={(event) => {
                  if (!dragged || dragged === item.id) return;
                  event.preventDefault();
                  const row = event.currentTarget.getBoundingClientRect();
                  active?.reorder(dragged, item.id, event.clientY > row.top + row.height / 2);
                  setDrop(undefined);
                  setDragged('');
                }}
              >
                <IconTooltipButton
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  tooltip={visibility}
                  ariaLabel={visibility}
                  disabled={locked}
                  onClick={() => active?.hide(item.id)}
                >
                  {hidden ? <EyeOff /> : <Eye />}
                </IconTooltipButton>
                <Action
                  type="button"
                  className="scene-layer-select"
                  aria-pressed={item.id === layer?.id}
                  aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Alt+ArrowUp Alt+ArrowDown"
                  onFocus={() => selectSceneLayer(item.id)}
                  onClick={() => selectSceneLayer(item.id)}
                  onKeyDown={(event) => {
                    if (locked || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
                    event.preventDefault();
                    const after = event.key === 'ArrowDown';
                    const target = layers[rowIndex + (after ? 1 : -1)];
                    if (target) active?.reorder(item.id, target.id, after);
                  }}
                >
                  <span className="scene-layer-thumb" aria-hidden="true">
                    {thumb ? (
                      <img src={thumb} alt="" draggable={false} />
                    ) : item.id.startsWith('scenery:') ? (
                      <ImageIcon />
                    ) : (
                      <UserRound />
                    )}
                  </span>
                  <span className="scene-layer-label" title={item.label}>
                    {item.label}
                  </span>
                </Action>
                <IconTooltipButton
                  type="button"
                  className="scene-layer-lock"
                  size="icon-xs"
                  variant="ghost"
                  ariaLabel={lock}
                  aria-pressed={locked}
                  tooltip={locked ? unlock : lock}
                  onClick={() => active?.toggleLock(item.id)}
                >
                  {locked ? <LockKeyhole /> : <LockKeyholeOpen />}
                </IconTooltipButton>
                <span
                  className="scene-layer-grip"
                  title={locked ? unlock : text(($) => $['scene-layer-reorder'])}
                  draggable={!locked}
                  data-locked={locked || undefined}
                  aria-hidden="true"
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', item.id);
                    const row = event.currentTarget.parentElement;
                    if (row) event.dataTransfer.setDragImage(row, 12, 18);
                    selectSceneLayer(item.id);
                    setDragged(item.id);
                  }}
                  onDragEnd={() => {
                    setDragged('');
                    setDrop(undefined);
                  }}
                >
                  <GripVertical />
                </span>
              </li>
            );
          })}
        </ol>
      </ScrollArea>
      {layer && (
        <div key={layer.id} className="scene-layer-properties">
          <LayerProperties layer={layer} layout={layout} />
        </div>
      )}
      <fieldset className="scene-layer-global">
        <legend>{text(($) => $['scene-layer-global'])}</legend>
        <Label className="gap-compact text-caption">
          <Input
            type="checkbox"
            checked={layout.locks.position}
            onChange={(event) => active?.lock(null, 'position', event.target.checked)}
          />
          {posLabel}
        </Label>
        <Label className="gap-compact text-caption">
          <Input
            type="checkbox"
            checked={layout.locks.scale}
            onChange={(event) => active?.lock(null, 'scale', event.target.checked)}
          />
          {scaleLabel}
        </Label>
      </fieldset>
      {status === 'error' && (
        <span className="scene-layer-error" role="alert">
          {text(($) => $['scene-layer-save-failed'])}
          <Button type="button" variant="outline" size="xs" onClick={() => active?.retry()}>
            {text(($) => $['scene-retry'])}
          </Button>
        </span>
      )}
    </aside>
  );
}

function LayerProperties({ layer, layout }: { layer: Layer; layout: SceneLayout }) {
  const text = useSceneText();
  const [name, setName] = useState('');
  const [point, setPoint] = useState('');
  const { id } = layer;
  const current = layout.layers[id] ?? empty;
  const { transform } = current;
  const marks = Object.keys(current.marks);
  const chosen = marks.includes(point) ? point : (marks[0] ?? '');
  const posLabel = text(($) => $['scene-layer-lock-position']);
  const scaleLabel = text(($) => $['scene-layer-lock-scale']);
  const markLabel = text(($) => $['scene-layer-mark']);
  const fixed = layout.locks.position || current.locks.position;
  const scaleLocked = layout.locks.scale || current.locks.scale;
  const atDefault = (fixed || transform.position.every((value) => !value)) && (scaleLocked || transform.scale === 1);
  const scaleLabelText = text(($) => $['scene-layer-scale']);
  return (
    <ScrollArea className="scene-layer-properties-scroll" viewport={{ tabIndex: -1 }}>
      <div className="scene-layer-properties-fields">
        <div className="scene-layer-section-title">
          <strong title={layer.label}>{layer.label}</strong>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={current.locked || atDefault}
            onClick={() => active?.reset(id)}
          >
            {text(($) => $['scene-layer-reset'])}
          </Button>
        </div>
        {current.hidden && (
          <Button type="button" size="xs" variant="outline" disabled={current.locked} onClick={() => active?.hide(id)}>
            <EyeOff /> {text(($) => $['scene-layer-reveal'])}
          </Button>
        )}
        <div className="grid grid-cols-3 gap-compact">
          {(
            [
              [text(($) => $['scene-layer-horizontal']), transform.position[0], -100, 100, 'position'],
              [text(($) => $['scene-layer-vertical']), transform.position[1], -100, 100, 'position'],
              [scaleLabelText, transform.scale, 25, 300, 'scale'],
            ] as const
          ).map(([label, value, min, max, lock], index) => (
            <Field key={label} label={label} className="my-0 gap-tight">
              <Input
                key={value}
                type="number"
                className="h-action px-tight text-caption tabular-nums"
                min={min}
                max={max}
                step="0.1"
                defaultValue={Math.round(value * 1000) / 10}
                disabled={current.locked || current.hidden || layout.locks[lock] || current.locks[lock]}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.currentTarget.value = event.currentTarget.defaultValue;
                    event.currentTarget.blur();
                  }
                }}
                onBlur={(event) => {
                  const numeric = event.currentTarget.valueAsNumber;
                  if (!Number.isFinite(numeric) || numeric === Number(event.currentTarget.defaultValue)) {
                    event.currentTarget.value = event.currentTarget.defaultValue;
                    return;
                  }
                  const next = Math.max(min, Math.min(max, numeric)) / 100;
                  event.currentTarget.value = String(Math.round(next * 1000) / 10);
                  const [x, y] = transform.position;
                  active?.transform(id, {
                    position: [index === 0 ? next : x, index === 1 ? next : y],
                    scale: index === 2 ? next : transform.scale,
                  });
                }}
              />
            </Field>
          ))}
        </div>
        <Input
          className="scene-layer-scale-slider"
          type="range"
          aria-label={scaleLabelText}
          min={25}
          max={300}
          step={1}
          value={Math.round(transform.scale * 100)}
          disabled={current.locked || current.hidden || scaleLocked}
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onChange={(event) =>
            active?.transform(id, { ...transform, scale: event.currentTarget.valueAsNumber / 100 }, 'preview')
          }
          onPointerUp={() => active?.finishPreview(true)}
          onPointerCancel={() => active?.finishPreview(false)}
          onLostPointerCapture={() => active?.finishPreview(false)}
          onKeyUp={() => active?.finishPreview(true)}
          onBlur={() => active?.finishPreview(true)}
        />
        <div className="scene-layer-locks">
          <Label className="gap-compact text-caption">
            <Input
              type="checkbox"
              checked={fixed}
              disabled={current.locked || layout.locks.position}
              onChange={(event) => active?.lock(id, 'position', event.target.checked)}
            />
            {posLabel}
          </Label>
          <Label className="gap-compact text-caption">
            <Input
              type="checkbox"
              checked={scaleLocked}
              disabled={current.locked || layout.locks.scale}
              onChange={(event) => active?.lock(id, 'scale', event.target.checked)}
            />
            {scaleLabel}
          </Label>
        </div>
        {current.locked ? (
          <span className="scene-layer-lock-note">{text(($) => $['scene-layer-locked-hint'])}</span>
        ) : (
          (fixed || scaleLocked) && (
            <span className="scene-layer-lock-note">
              {text(
                layout.locks.position || layout.locks.scale
                  ? ($) => $['scene-layer-global-hint']
                  : ($) => $['scene-layer-lock-hint'],
              )}
            </span>
          )
        )}
        <Collapsible
          className="border-t border-border pt-tight"
          label={
            <>
              {text(($) => $['scene-layer-marks'])} / {marks.length}/12
            </>
          }
        >
          <p className="mb-compact text-muted-foreground">{text(($) => $['scene-layer-mark-order-hint'])}</p>
          <form
            className="scene-layer-row"
            onSubmit={(event) => {
              event.preventDefault();
              active?.mark(id, name.trim());
              setPoint(name.trim());
              setName('');
            }}
          >
            <Input
              className="h-action text-caption"
              aria-label={markLabel}
              placeholder={markLabel}
              value={name}
              maxLength={40}
              onChange={(event) => setName(event.target.value)}
            />
            <Button
              type="submit"
              size="compact"
              variant="outline"
              disabled={!name.trim() || (marks.length >= 12 && !marks.includes(name.trim()))}
            >
              {text(
                marks.includes(name.trim()) ? ($) => $['scene-layer-update-mark'] : ($) => $['scene-layer-save-mark'],
              )}
            </Button>
          </form>
          {!!marks.length && (
            <div className="scene-layer-row mt-compact">
              <NativeSelect
                className="h-action text-caption"
                aria-label={markLabel}
                value={chosen}
                onChange={(event) => setPoint(event.target.value)}
              >
                {marks.map((mark) => (
                  <option key={mark}>{mark}</option>
                ))}
              </NativeSelect>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={current.locked || current.hidden || (!current.marks[chosen]?.order && fixed && scaleLocked)}
                onClick={() => active?.go(id, chosen)}
              >
                {text(($) => $['scene-layer-use-mark'])}
              </Button>
              <IconTooltipButton
                type="button"
                size="icon-compact"
                variant="ghost"
                ariaLabel={text(($) => $['scene-layer-delete-mark'])}
                tooltip={text(($) => $['scene-layer-delete-mark'])}
                onClick={() => active?.mark(id, chosen, true)}
              >
                <Trash2 />
              </IconTooltipButton>
            </div>
          )}
        </Collapsible>
      </div>
    </ScrollArea>
  );
}

export function SceneLayerOutline() {
  const { open, selected } = editor.useSnapshot();
  const { layers, layout } = view.useSnapshot();
  const layer = layers.find((item) => item.id === selected);
  if (!open || !layer) return null;
  return (
    <LayerCanvas
      layers={layers}
      selected={layer}
      layout={layout}
      select={selectSceneLayer}
      preview={(id, value) => active?.transform(id, value, 'preview')}
      finish={(save) => active?.finishPreview(save)}
      reset={() => active?.reset(layer.id)}
    />
  );
}

declare global {
  interface Window {
    installSceneLayers: typeof installSceneLayers;
    moveSceneElement: typeof moveSceneElement;
    selectSceneLayer: typeof selectSceneLayer;
  }
}
