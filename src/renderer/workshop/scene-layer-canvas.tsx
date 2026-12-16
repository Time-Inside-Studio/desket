import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { LockKeyhole, Move } from 'lucide-react';
import type { SceneLayout, SceneTransform } from '../../runtime/scene-positions.cts';
import { useSceneText } from '../shared/scene-text';
import { Button } from '../shared/ui/button';

export type Layer = {
  id: string;
  label: string;
  nodes: HTMLElement[];
  thumbnail?: string;
  apply: (value: SceneTransform) => void;
};

type Gesture = {
  pointer: number;
  layer: Layer;
  start: SceneTransform;
  left: number;
  top: number;
  resize?: { horizontal: number; vertical: number };
};

type CanvasProps = {
  layers: Layer[];
  selected: Layer;
  layout: SceneLayout;
  select: (id: string) => void;
  preview: (id: string, value: SceneTransform) => void;
  finish: (save: boolean) => void;
  reset: () => void;
};

function visibleBoxes(layer: Layer) {
  return layer.nodes
    .filter((node) => node.getClientRects().length && getComputedStyle(node).visibility === 'visible')
    .map((node) => node.getBoundingClientRect());
}

function pickLayer(layers: Layer[], horizontal: number, vertical: number) {
  const sample = document.createElement('canvas');
  sample.width = sample.height = 1;
  const context = sample.getContext('2d', { willReadFrequently: true });
  function hit(node: HTMLElement) {
    const box = node.getBoundingClientRect();
    if (horizontal < box.left || horizontal >= box.right || vertical < box.top || vertical >= box.bottom) return false;
    if (getComputedStyle(node).visibility !== 'visible') return false;
    if (!(node instanceof HTMLImageElement || node instanceof HTMLCanvasElement)) {
      return node.classList.contains('placeholder') || Array.from(node.querySelectorAll('img')).some(hit);
    }
    const width = node instanceof HTMLImageElement ? node.naturalWidth : node.width;
    const height = node instanceof HTMLImageElement ? node.naturalHeight : node.height;
    if (!width || !height) return false;
    if (!context) return true;
    const sourceX = Math.floor(((horizontal - box.left) / box.width) * width);
    const sourceY = Math.floor(((vertical - box.top) / box.height) * height);
    try {
      context.clearRect(0, 0, 1, 1);
      context.drawImage(node, sourceX, sourceY, 1, 1, 0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3] > 20;
    } catch {
      return true;
    }
  }
  return layers.find((layer) => layer.nodes.some(hit));
}

export function LayerCanvas({ layers, selected, layout, select, preview, finish, reset }: CanvasProps) {
  const text = useSceneText();
  const surface = useRef<HTMLDivElement>(null);
  const outline = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture>(null);
  const [outside, setOutside] = useState(false);
  const current = layout.layers[selected.id];
  const fixed = layout.locks.position || current?.locked || current?.locks.position;
  const scalable = !layout.locks.scale && !current?.locked && !current?.locks.scale;
  const hidden = current?.hidden;

  useEffect(() => {
    const canvas = surface.current;
    const element = outline.current;
    if (hidden) return;
    selected.nodes.forEach((node) => node.toggleAttribute('data-scene-selected', true));
    let lastOutside: boolean;
    let frame: number;
    function update() {
      const bounds = canvas.getBoundingClientRect();
      const boxes = visibleBoxes(selected);
      const left = Math.max(bounds.left, Math.min(...boxes.map((box) => box.left)));
      const top = Math.max(bounds.top, Math.min(...boxes.map((box) => box.top)));
      const right = Math.min(bounds.right, Math.max(...boxes.map((box) => box.right)));
      const bottom = Math.min(bounds.bottom, Math.max(...boxes.map((box) => box.bottom)));
      const offscreen = right <= left || bottom <= top;
      if (lastOutside !== offscreen) {
        lastOutside = offscreen;
        setOutside(offscreen);
      }
      if (!offscreen) {
        Object.assign(element.style, {
          left: left - bounds.left + 'px',
          top: top - bounds.top + 'px',
          width: right - left + 'px',
          height: bottom - top + 'px',
        });
        element.style.setProperty('--label-top', top - bounds.top >= 32 ? '-31px' : '18px');
        element.style.setProperty(
          '--label-left',
          `${Math.min(Math.max(0, bounds.width - 132) - (left - bounds.left), 0)}px`,
        );
      }
      frame = requestAnimationFrame(update);
    }
    update();
    return () => {
      cancelAnimationFrame(frame);
      selected.nodes.forEach((node) => node.removeAttribute('data-scene-selected'));
    };
  }, [selected, hidden]);

  function end(save: boolean) {
    const drag = gesture.current;
    if (!drag) return;
    gesture.current = null;
    const canvas = surface.current;
    if (canvas.hasPointerCapture(drag.pointer)) canvas.releasePointerCapture(drag.pointer);
    delete canvas.dataset.dragging;
    finish(save);
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current || !event.isPrimary || event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;
    const handle = (event.target as HTMLElement).closest<HTMLElement>('[data-handle]')?.dataset.handle;
    const layer = handle ? selected : pickLayer(layers, event.clientX, event.clientY);
    event.currentTarget.focus({ preventScroll: true });
    if (!layer) return;
    select(layer.id);
    const properties = layout.layers[layer.id];
    const drag: Gesture = {
      pointer: event.pointerId,
      layer,
      start: properties?.transform ?? { position: [0, 0], scale: 1 },
      left: event.clientX,
      top: event.clientY,
    };
    if (handle === 'left' || handle === 'right') {
      const box = outline.current.getBoundingClientRect();
      drag.resize = {
        horizontal: (handle === 'right' ? 1 : -1) * box.width * 0.5,
        vertical: -box.height * (layer.id.startsWith('scenery:') ? 0.5 : 1),
      };
    } else if (layout.locks.position || properties?.locked || properties?.locks.position) return;
    gesture.current = drag;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const canvas = event.currentTarget;
    const deltaX = event.clientX - drag.left;
    const deltaY = event.clientY - drag.top;
    if (!canvas.dataset.dragging && Math.hypot(deltaX, deltaY) < 3) return;
    canvas.dataset.dragging = 'true';
    const { position, scale } = drag.start;
    if (drag.resize) {
      const { horizontal, vertical } = drag.resize;
      const ratio = (deltaX * horizontal + deltaY * vertical) / Math.max(1, horizontal ** 2 + vertical ** 2);
      preview(drag.layer.id, { position, scale: scale * (1 + ratio) });
    } else {
      const bounds = canvas.getBoundingClientRect();
      preview(drag.layer.id, {
        position: [position[0] + deltaX / bounds.width, position[1] + deltaY / bounds.height],
        scale,
      });
    }
  }

  return (
    <div
      ref={surface}
      className="scene-layer-canvas"
      tabIndex={0}
      role="group"
      aria-label={`${selected.label} · ${text(($) => $['scene-layer-hint'])}`}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={(event) => {
        if (event.pointerId === gesture.current?.pointer) end(true);
      }}
      onLostPointerCapture={() => end(false)}
      onPointerCancel={() => end(false)}
      onBlur={() => end(false)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && gesture.current) {
          event.preventDefault();
          end(false);
        }
      }}
    >
      {outside && !hidden && (
        <Button
          type="button"
          className="scene-layer-recover"
          size="sm"
          variant="outline"
          disabled={fixed && !scalable}
          onClick={reset}
        >
          {selected.label} · {text(($) => $['scene-layer-reset'])}
        </Button>
      )}
      <div ref={outline} className="scene-layer-outline" aria-hidden="true" hidden={hidden || outside}>
        <span data-handle="move" className="scene-layer-tag" data-fixed={!!fixed}>
          {fixed ? <LockKeyhole /> : <Move />}
          <span>{selected.label}</span>
        </span>
        {scalable &&
          ['left', 'right'].map((corner) => (
            <span
              key={corner}
              data-handle={corner}
              className="scene-layer-corner"
              title={text(($) => $['scene-layer-resize'])}
            />
          ))}
      </div>
    </div>
  );
}
