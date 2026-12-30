import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { Maximize, Minus, Plus, Redo2, Undo2 } from 'lucide-react';
import { IconTooltipButton } from '../../shared/ui/tooltip';
import type { EditorLabels } from './character-editor-translation';

const expression = require('../../../shared/domain/expression.cts') as {
  isBlinking(now: number, sleeping?: boolean): boolean;
  breathingScale(now: number, sleeping?: boolean): number;
  mouthFrame(now: number): number;
};

export type Point = { x: number; y: number };
export type Anchor = 'feet' | 'speech';
export type Motion = 'idle' | 'talk' | 'eat' | 'sleep';
type Rect = Point & { width: number; height: number };
export type Artwork = { image: HTMLImageElement; thumbnail: string; bounds: Rect };
export type Palette = {
  width: number;
  height: number;
  slots: Record<string, string | null>;
  extras: Record<string, { kind: 'part' | 'headwear' | 'waist'; name?: string; outfits?: string[]; default?: boolean }>;
  motions: Partial<Record<Motion, { name: string; description: string }>>;
  layers: Record<
    string,
    Rect & {
      order: number;
      file: string;
      image: boolean;
      label: string;
      description: string;
      restricted: boolean;
      hidden: boolean;
    }
  >;
  anchors: Record<Anchor, Point>;
};
export type Move = { slot: string; before: Point; after: Point };
type Labels = EditorLabels;

export async function decodeArtwork(url: string): Promise<Artwork> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const sample = document.createElement('canvas');
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = (sample.width = Math.max(1, Math.round(image.naturalWidth * scale)));
  const height = (sample.height = Math.max(1, Math.round(image.naturalHeight * scale)));
  const ctx = sample.getContext('2d');
  ctx.drawImage(image, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let left = width,
    right = 0,
    top = height,
    bottom = 0;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      if (!pixels[(row * width + column) * 4 + 3]) continue;
      left = Math.min(left, column);
      right = Math.max(right, column + 1);
      top = Math.min(top, row);
      bottom = row + 1;
    }
  }
  const bounds = bottom
    ? { x: left / width, y: top / height, width: (right - left) / width, height: (bottom - top) / height }
    : { x: 0, y: 0, width: 1, height: 1 };
  const sourceWidth = bounds.width * image.naturalWidth;
  const sourceHeight = bounds.height * image.naturalHeight;
  const fit = Math.min(180 / sourceWidth, 104 / sourceHeight);
  sample.width = Math.max(1, Math.round(sourceWidth * fit));
  sample.height = Math.max(1, Math.round(sourceHeight * fit));
  ctx.drawImage(
    image,
    bounds.x * image.naturalWidth,
    bounds.y * image.naturalHeight,
    sourceWidth,
    sourceHeight,
    0,
    0,
    sample.width,
    sample.height,
  );
  const blob = await new Promise<Blob>((resolve, reject) => {
    sample.toBlob((result) => (result ? resolve(result) : reject(Error('PNG encoding failed'))));
  });
  return { image, bounds, thumbnail: URL.createObjectURL(blob) };
}

function visibleSlots(palette: Palette, motion: Motion, selected: string, now: number) {
  const { slots } = palette;
  const chewing = selected ? selected.startsWith('eat-') : motion === 'eat';
  let eyes = 'eyes-neutral';
  if ((chewing || (!selected && motion === 'sleep')) && slots['eyes-sleep']) eyes = 'eyes-sleep';
  else if (!selected && expression.isBlinking(now, motion === 'sleep') && slots['eyes-blink']) eyes = 'eyes-blink';
  let mouth = 'neutral-0';
  if (selected.startsWith('eyes-')) eyes = selected;
  else if (selected && selected !== 'body' && selected !== 'shoes' && !palette.extras[selected]) mouth = selected;
  else if (!selected && (chewing || motion === 'talk')) {
    const frame = `${chewing ? 'eat' : 'neutral'}-${expression.mouthFrame(now)}`;
    if (slots[frame]) mouth = frame;
  }
  return [selected === 'shoes' && palette.layers[slots.shoes]?.image ? 'shoes' : 'body', eyes, mouth];
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

type Drag = { id: number; start: Point; point: Point; slot: string };

export function EditorCanvas({
  palette,
  images,
  motion,
  selected,
  worn,
  anchor,
  labels,
  busy,
  onSelect,
  onMove,
  history,
  onHistory,
}: {
  palette: Palette;
  images: Map<string, Artwork>;
  motion: Motion;
  selected: string;
  worn: string[];
  anchor: Anchor | null;
  labels: Labels;
  busy: boolean;
  onSelect: (slot: string) => void;
  onMove: (move: Move) => void;
  history: { past: Move[]; future: Move[] };
  onHistory: (undo: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [zoom, setZoom] = useState(1);
  const [moving, setMoving] = useState<Point | null>(null);
  const { slots, layers, anchors, width, height } = palette;
  const layer = layers[slots[selected]];
  const point = moving || (anchor ? anchors[anchor] : layer);
  const scale = Math.min(1, 2048 / Math.max(width, height));
  const drawn = useRef<string[]>([]);
  useEffect(() => {
    if (selected || anchor) canvas.current?.focus({ preventScroll: true });
  }, [selected, anchor]);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element.getContext('2d');
    const colors = selected || anchor ? getComputedStyle(element) : null;
    const sx = element.width / width,
      sy = element.height / height;
    let last = -Infinity,
      frame: number;
    function paint(now: number) {
      if (!selected && !anchor) frame = requestAnimationFrame(paint);
      if (now - last < 30) return;
      last = now;
      const items = [...visibleSlots(palette, motion, selected, now), ...worn].map((slot) => ({
        slot,
        id: slots[slot],
      }));
      const visible = items
        .filter((item) => layers[item.id]?.image && images.has(item.id))
        .sort((first, second) => layers[first.id].order - layers[second.id].order);
      drawn.current = visible.map((item) => item.slot).filter(Boolean);
      ctx.clearRect(0, 0, element.width, element.height);
      ctx.save();
      const breath = selected || anchor ? 1 : expression.breathingScale(now, motion === 'sleep');
      ctx.translate(0, element.height);
      ctx.scale(sx, sy * breath);
      ctx.translate(0, -height);
      for (const { slot, id } of visible) {
        const asset = layers[id];
        const position = selected && slot === selected ? point : asset;
        ctx.drawImage(images.get(id).image, position.x, position.y, asset.width, asset.height);
      }
      ctx.restore();
      const unit = element.width / (element.clientWidth || element.width);
      const bounds = drawn.current.includes(selected) && images.get(slots[selected])?.bounds;
      if (colors && selected && bounds) {
        const x = (point.x + layer.width * bounds.x) * sx;
        const y = (point.y + layer.height * bounds.y) * sy;
        ctx.lineWidth = unit * 3;
        ctx.strokeStyle = colors.getPropertyValue('--guide-contrast').trim();
        ctx.globalAlpha = 0.87;
        ctx.strokeRect(x, y, layer.width * bounds.width * sx, layer.height * bounds.height * sy);
        ctx.globalAlpha = 1;
        ctx.lineWidth = unit * 1.5;
        ctx.strokeStyle = colors.getPropertyValue('--guide-outline').trim();
        ctx.strokeRect(x, y, layer.width * bounds.width * sx, layer.height * bounds.height * sy);
      }
      if (colors && anchor) {
        ctx.beginPath();
        ctx.arc(point.x * element.width, point.y * element.height, 7 * unit, 0, 2 * Math.PI);
        ctx.fillStyle = colors.getPropertyValue('--guide-anchor').trim();
        ctx.strokeStyle = colors.getPropertyValue('--guide-contrast').trim();
        ctx.lineWidth = 2 * unit;
        ctx.fill();
        ctx.stroke();
      }
    }
    paint(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [palette, images, motion, selected, anchor, point, layer, slots, layers, width, height, zoom, worn]);

  function position(event: PointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }
  function hit(at: Point) {
    return drawn.current.findLast((slot) => {
      const asset = layers[slots[slot]];
      const bounds = images.get(slots[slot])?.bounds;
      if (!asset || !bounds) return false;
      const x = (at.x * width - asset.x) / asset.width - bounds.x;
      const y = (at.y * height - asset.y) / asset.height - bounds.y;
      return x >= 0 && y >= 0 && x <= bounds.width && y <= bounds.height;
    });
  }
  function limit(slot: string, next: Point): Point {
    if (anchor) return { x: clamp(next.x, 0, 1), y: clamp(next.y, 0, 1) };
    const asset = layers[slots[slot]];
    const bounds = images.get(slots[slot]).bounds;
    return {
      x: clamp(
        Math.round(next.x),
        1 - Math.ceil((bounds.x + bounds.width) * asset.width),
        Math.ceil(width - bounds.x * asset.width) - 1,
      ),
      y: clamp(
        Math.round(next.y),
        1 - Math.ceil((bounds.y + bounds.height) * asset.height),
        Math.ceil(height - bounds.y * asset.height) - 1,
      ),
    };
  }
  function update(event: PointerEvent<HTMLCanvasElement>) {
    const current = drag.current;
    const at = position(event);
    return limit(
      current.slot,
      anchor
        ? at
        : {
            x: current.point.x + (at.x - current.start.x) * width,
            y: current.point.y + (at.y - current.start.y) * height,
          },
    );
  }
  function cancel() {
    drag.current = null;
    setMoving(null);
  }
  function adjust(event: KeyboardEvent<HTMLCanvasElement>) {
    if (event.key === 'Escape') {
      cancel();
      onSelect('');
      return;
    }
    if (!point || busy || drag.current || (!anchor && !drawn.current.includes(selected))) return;
    const delta = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key];
    if (!delta) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    const slot = anchor || selected;
    const next = limit(slot, {
      x: point.x + (delta[0] * step) / (anchor ? width : 1),
      y: point.y + (delta[1] * step) / (anchor ? height : 1),
    });
    onMove({ slot, before: point, after: next });
  }
  function magnify(next: number) {
    const viewport = board.current;
    const rect = canvas.current.getBoundingClientRect();
    const host = viewport.getBoundingClientRect();
    const center = {
      x: (host.left + host.width / 2 - rect.left) / rect.width,
      y: (host.top + host.height / 2 - rect.top) / rect.height,
    };
    const bounds = images.get(slots[selected])?.bounds;
    if (bounds && next > zoom) {
      center.x = (layer.x + (bounds.x + bounds.width / 2) * layer.width) / width;
      center.y = (layer.y + (bounds.y + bounds.height / 2) * layer.height) / height;
    }
    setZoom(next);
    requestAnimationFrame(() => {
      if (!canvas.current) return;
      const updated = canvas.current.getBoundingClientRect();
      viewport.scrollBy(
        updated.left + updated.width * center.x - host.left - host.width / 2,
        updated.top + updated.height * center.y - host.top - host.height / 2,
      );
    });
  }
  return (
    <>
      <div
        className="character-editor-board flex min-h-[120px] flex-1 overflow-auto rounded-panel border border-border bg-surface-subtle [container-type:size]"
        ref={board}
      >
        <canvas
          ref={canvas}
          width={Math.max(1, Math.round(width * scale))}
          height={Math.max(1, Math.round(height * scale))}
          style={{ width: `min(${zoom * 96}cqw, ${(zoom * 96 * width) / height}cqh)` }}
          className="character-editor-canvas m-auto block h-auto max-w-none flex-none cursor-pointer touch-none outline outline-border focus-visible:outline-guide data-[tool=anchor]:cursor-crosshair data-[tool=move]:cursor-move"
          data-tool={anchor ? 'anchor' : selected ? 'move' : 'select'}
          aria-label={anchor ? labels[anchor] : labels.preview}
          tabIndex={0}
          onKeyDown={adjust}
          onPointerDown={(event) => {
            if (busy || event.button !== 0 || drag.current) return;
            const start = position(event);
            const target = hit(start);
            const isDetail = target && target !== 'body' && target !== 'shoes';
            const slot = anchor || (isDetail || !drawn.current.includes(selected) ? target : selected);
            if (!slot || (!anchor && !images.has(slots[slot]))) return;
            if (!anchor && selected !== slot) onSelect(slot);
            const origin = anchor ? anchors[anchor] : layers[slots[slot]];
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id: event.pointerId, slot, start, point: { x: origin.x, y: origin.y } };
            if (anchor) setMoving(start);
          }}
          onPointerMove={(event) => {
            if (drag.current?.id === event.pointerId) setMoving(update(event));
          }}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onPointerUp={(event) => {
            if (drag.current?.id !== event.pointerId) return;
            const { slot, point: before } = drag.current;
            const after = update(event);
            cancel();
            onMove({ slot, before, after });
          }}
        />
      </div>
      <div className="character-editor-tools flex items-center gap-tight [&_small]:px-compact [&_small]:text-muted-foreground [&_small]:tabular-nums">
        <IconTooltipButton
          variant="ghost"
          size="icon-sm"
          tooltip={labels.undo}
          ariaLabel={labels.undo}
          disabled={busy || !history.past.length}
          onClick={() => onHistory(true)}
        >
          <Undo2 />
        </IconTooltipButton>
        <IconTooltipButton
          variant="ghost"
          size="icon-sm"
          tooltip={labels.redo}
          ariaLabel={labels.redo}
          disabled={busy || !history.future.length}
          onClick={() => onHistory(false)}
        >
          <Redo2 />
        </IconTooltipButton>
        <small className="mr-auto">
          {point && !anchor ? `X ${point.x}   Y ${point.y}` : `${width} × ${height} px`}
        </small>
        <IconTooltipButton
          variant="ghost"
          size="icon-sm"
          tooltip={labels.zoomOut}
          ariaLabel={labels.zoomOut}
          disabled={zoom <= 0.5}
          onClick={() => magnify(zoom / 2)}
        >
          <Minus />
        </IconTooltipButton>
        <small>{zoom * 100}%</small>
        <IconTooltipButton
          variant="ghost"
          size="icon-sm"
          tooltip={labels.zoomIn}
          ariaLabel={labels.zoomIn}
          disabled={zoom >= 8}
          onClick={() => magnify(zoom * 2)}
        >
          <Plus />
        </IconTooltipButton>
        <IconTooltipButton
          variant="ghost"
          size="icon-sm"
          tooltip={labels.fit}
          ariaLabel={labels.fit}
          onClick={() => magnify(1)}
        >
          <Maximize />
        </IconTooltipButton>
      </div>
    </>
  );
}
