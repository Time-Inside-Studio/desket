(function (root: typeof globalThis) {
  type CursorPoint = Pick<PointerEvent, 'clientX' | 'clientY'>;
  class PetCursor {
    readonly canvas: HTMLCanvasElement;
    readonly doc: Document;
    readonly hit: (point: CursorPoint) => boolean;
    readonly listeners: Array<() => void> = [];
    point: CursorPoint | null = null;
    pointer: number | null = null;
    dragging = false;
    scale = 100;
    images: HTMLImageElement[] | null = null;
    disposed = false;

    constructor(canvas: HTMLCanvasElement, hit: (point: CursorPoint) => boolean) {
      this.canvas = canvas;
      this.hit = hit;
      const doc = canvas.ownerDocument,
        view = doc.defaultView;
      this.doc = doc;
      const listen = <Name extends keyof DocumentEventMap>(
        target: EventTarget,
        event: Name,
        handler: (event: DocumentEventMap[Name]) => void,
      ) => {
        target.addEventListener(event, handler, true);
        this.listeners.push(() => target.removeEventListener(event, handler, true));
      };
      const locate = (event: PointerEvent) => {
        this.point = { clientX: event.clientX, clientY: event.clientY };
      };
      listen(doc, 'pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        locate(e);
        // A scene press can be released outside the window without a pointerup.
        if (e.pointerId === this.pointer && typeof e.buttons === 'number' && !(e.buttons & 1)) this.release();
        else this.refresh();
      });
      listen(doc, 'pointerdown', (e) => {
        if (e.button !== 0 || e.pointerType === 'touch') return;
        locate(e);
        if (this.over()) this.pointer = e.pointerId;
        this.refresh();
      });
      listen(doc, 'pointerup', (e) => {
        if (e.pointerId !== this.pointer || e.button !== 0) return;
        locate(e);
        this.release();
      });
      listen(doc, 'pointercancel', (e) => {
        if (e.pointerId === this.pointer) this.reset();
      });
      listen(canvas, 'lostpointercapture', () => this.release());
      listen(doc, 'pointerout', (e) => {
        if (!e.relatedTarget && this.pointer === null) {
          this.point = null;
          this.refresh();
        }
      });
      listen(view, 'blur', () => this.reset());
      listen(doc, 'visibilitychange', () => {
        if (doc.hidden) this.reset();
      });
      listen(view, 'resize', () => this.refresh());
      this.refresh();
    }
    over() {
      if (!this.point) return false;
      const { clientX: x, clientY: y } = this.point;
      return this.doc.elementFromPoint(x, y) === this.canvas && this.hit(this.point);
    }
    refresh() {
      const next = this.pointer !== null || this.dragging ? 'grip' : this.over() ? 'hand' : 'default';
      if (this.canvas.dataset.petCursor !== next) this.canvas.dataset.petCursor = next;
    }
    setScale(value: number) {
      const next = Number.isFinite(value) ? Math.round(Math.min(200, Math.max(50, value))) : 100;
      if (this.disposed || next === this.scale) return;
      this.scale = next;
      if (next === 100) {
        this.clearScale();
        return;
      }
      if (!this.images) {
        this.images = ['hand', 'grip'].map((name) => {
          const image = this.doc.createElement('img');
          image.onload = () => this.applyScale();
          image.src = new URL(`../assets/ui/pet-${name}.png`, this.doc.baseURI).href;
          return image;
        });
      }
      this.applyScale();
    }
    applyScale() {
      if (this.disposed || this.scale === 100 || !this.images?.every((image) => image.complete && image.naturalWidth))
        return;
      const size = Math.round((64 * this.scale) / 100),
        x = Math.round((18 * this.scale) / 100),
        y = Math.round((16 * this.scale) / 100);
      const buffer = this.doc.createElement('canvas');
      buffer.width = buffer.height = size;
      const ctx = buffer.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      // Both hands use the same dimensions and scaled hotspot to keep the grab anchored.
      for (const [index, name] of ['hand', 'grip'].entries()) {
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(this.images[index], 0, 0, size, size);
        this.canvas.style.setProperty(`--pet-${name}-cursor`, `url("${buffer.toDataURL()}") ${x} ${y}`);
      }
    }
    clearScale() {
      for (const name of ['hand', 'grip']) this.canvas.style.removeProperty(`--pet-${name}-cursor`);
    }
    setDragging(value: boolean) {
      this.dragging = value;
      if (!value) this.pointer = null;
      this.refresh();
    }
    release() {
      this.pointer = null;
      this.dragging = false;
      this.refresh();
    }
    reset() {
      this.point = null;
      this.release();
    }
    dispose() {
      this.disposed = true;
      for (const image of this.images || []) image.onload = null;
      for (const off of this.listeners) off();
      this.reset();
      this.clearScale();
      delete this.canvas.dataset.petCursor;
    }
  }
  if (typeof module === 'object' && module.exports) module.exports = PetCursor;
  else Reflect.set(root, 'DesketPetCursor', PetCursor);
})(typeof window === 'object' ? window : globalThis);
