export type ScenePosition = [number, number];

type DragOptions = {
  figure: HTMLElement;
  coordinates: HTMLElement;
  position: () => ScenePosition | null;
  bounds: () => [left: number, right: number, top: number, bottom: number];
  move: (position: ScenePosition | null) => void;
  save: (position: ScenePosition) => void;
  canStart?: (event: PointerEvent) => boolean;
};

function bindSceneDrag({ figure, coordinates, position, bounds, move, save, canStart }: DragOptions) {
  let drag: { id: number; x: number; y: number; original: ScenePosition | null; moved: boolean } | undefined;
  let suppressClick = false;
  figure.addEventListener('pointerdown', (event) => {
    if (drag || !event.isPrimary || event.button !== 0 || canStart?.(event) === false) return;
    suppressClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, original: position(), moved: false };
  });
  window.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    const { width, height } = coordinates.getBoundingClientRect();
    if (!width || !height) return;
    if (!drag.moved) {
      drag.moved = true;
      if (figure.isConnected) figure.setPointerCapture(event.pointerId);
      coordinates.dataset.dragging = 'true';
      figure.dataset.dragging = 'true';
    }
    const [x, y] = drag.original ?? [0, 0];
    const [left, right, top, bottom] = bounds();
    move([Math.max(left, Math.min(right, x + dx / width)), Math.max(top, Math.min(bottom, y + dy / height))]);
  });
  function finish(id: number | undefined, commit: boolean) {
    if (!drag || id !== drag.id) return;
    const { moved, original } = drag;
    drag = undefined;
    if (!moved) return;
    delete coordinates.dataset.dragging;
    delete figure.dataset.dragging;
    suppressClick = true;
    const current = position();
    if (commit && current) save(current);
    else move(original);
  }
  window.addEventListener('pointerup', (event) => finish(event.pointerId, true));
  window.addEventListener('pointercancel', (event) => finish(event.pointerId, false));
  figure.addEventListener('lostpointercapture', (event) => finish(event.pointerId, false));
  figure.addEventListener(
    'click',
    (event) => {
      if (!suppressClick || event.detail === 0) return;
      suppressClick = false;
      event.stopImmediatePropagation();
    },
    true,
  );
  return () => finish(drag?.id, false);
}

window.bindSceneDrag = bindSceneDrag;

declare global {
  interface Window {
    bindSceneDrag: typeof bindSceneDrag;
  }
}
