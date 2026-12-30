import { isPresentationReceipt, type PresentationReceipts } from '../core/presentation';

type Point = { x: number; y: number };
type Bounds = { X: number; Y: number; Width: number; Height: number };
type Rectangle = { x: number; y: number; width: number; height: number };
type Display = {
  id: number;
  bounds: Rectangle;
  workArea?: Rectangle;
  size?: { width: number; height: number };
  scaleFactor?: number;
  label?: string;
  rotation?: number;
  internal?: boolean;
};
const windowEvents = [
  'close',
  'closed',
  'focus',
  'blur',
  'show',
  'hide',
  'move',
  'resize',
  'maximize',
  'unmaximize',
  'minimize',
  'restore',
  'ready-to-show',
  'did-finish-load',
  'media-started-playing',
  'media-paused',
] as const;
const pointerPhases = ['press', 'drag', 'release', 'move', 'pose', 'peek', 'unpeek', 'handoff'] as const;
const powerEvents = ['suspend', 'resume', 'lock-screen', 'unlock-screen'] as const;
type WindowEvent = {
  id: number;
  event: (typeof windowEvents)[number];
  args?: unknown[] | null;
  boundsSeq?: number;
  bounds?: Partial<Rectangle>;
};
type Receipt<Kind extends keyof PresentationReceipts> = { id: number } & PresentationReceipts[Kind];
type Pointer = {
  ScreenX: number;
  ScreenY: number;
  X?: number;
  Y?: number;
  U?: number;
  V?: number;
  Distance?: number;
  Bounds?: Bounds | null;
  Restore?: Bounds | null;
  Visible?: Bounds | null;
  Canceled?: boolean;
  Local?: boolean;
  OnSprite?: boolean;
  Pose?: string;
  Side?: string;
  Event?: string;
};

export type HostEventPayloads = {
  'pet.playback-resync': { id: number };
  'pet.action-receipt': Receipt<'action'>;
  'pet.preparation-receipt': Receipt<'preparation'>;
  'pet.presentation-receipt': Receipt<'presentation'>;
  'pet.pointer': { id: number; phase: (typeof pointerPhases)[number]; pointer: Pointer };
  'pet.resize': { id: number; height: number; bounds: Bounds };
  'pet.render-error': { id: number; count?: number };
  'pet.render-recovered': { id: number; count?: number };
  'pet.render-panic': { id: number };
  'window.event': WindowEvent;
  'display.update': { cursor?: Point; idle?: number; displays?: Display[] | null; primaryDisplayId?: number };
  'power.event': { event?: (typeof powerEvents)[number]; idle?: number };
  'shortcut.event': { accelerator: string; registration?: number };
  'shortcut.rejected': { accelerator: string; registration?: number };
  'shortcut.registered': { accelerator: string; registration: number };
  'tray.event': { id: number; event: 'select' | 'activate'; action: number };
  'app.shutdown': null | undefined | Record<string, never>;
  'app.activate': { packagePath: string };
  'app.window-all-closed': null | undefined | Record<string, never>;
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function id(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024 && !value.includes('\0');
}

function bounds(value: unknown): value is Bounds {
  return (
    record(value) &&
    ['X', 'Y', 'Width', 'Height'].every((key) => finite(value[key])) &&
    Number(value.Width) >= 0 &&
    Number(value.Height) >= 0
  );
}

function rectangle(value: unknown, partial = false): boolean {
  if (!record(value)) return false;
  const keys = ['x', 'y', 'width', 'height'];
  return (
    Object.keys(value).every(
      (key) =>
        keys.includes(key) && finite(value[key]) && (!['width', 'height'].includes(key) || Number(value[key]) >= 0),
    ) &&
    (partial || keys.every((key) => Object.hasOwn(value, key)))
  );
}

function display(value: unknown): value is Display {
  return (
    record(value) &&
    Number.isSafeInteger(value.id) &&
    rectangle(value.bounds) &&
    (value.workArea === undefined || rectangle(value.workArea)) &&
    (value.size === undefined ||
      (record(value.size) &&
        finite(value.size.width) &&
        value.size.width >= 0 &&
        finite(value.size.height) &&
        value.size.height >= 0)) &&
    (value.scaleFactor === undefined || (finite(value.scaleFactor) && value.scaleFactor > 0)) &&
    (value.label === undefined || typeof value.label === 'string') &&
    (value.rotation === undefined || finite(value.rotation)) &&
    (value.internal === undefined || typeof value.internal === 'boolean')
  );
}

function displayState(value: unknown): boolean {
  if (!record(value)) return false;
  if (value.cursor !== undefined && (!record(value.cursor) || !finite(value.cursor.x) || !finite(value.cursor.y)))
    return false;
  if (value.idle !== undefined && (!finite(value.idle) || value.idle < 0)) return false;
  if (value.primaryDisplayId !== undefined && !Number.isSafeInteger(value.primaryDisplayId)) return false;
  return (
    value.displays == null ||
    (Array.isArray(value.displays) && value.displays.length <= 128 && value.displays.every(display))
  );
}

export function isHostEvent(method: string, value: unknown): boolean | undefined {
  if (method === 'app.activate')
    return (
      record(value) &&
      typeof value.packagePath === 'string' &&
      (value.packagePath === '' ||
        (value.packagePath.length < 4096 && /^[a-z]:[\\/][^\0]+\.petpkg$/i.test(value.packagePath)))
    );
  if (method === 'app.shutdown' || method === 'app.window-all-closed') return value == null || record(value);
  if (method === 'display.update') return displayState(value);
  if (method === 'power.event')
    return (
      record(value) &&
      (value.event === undefined ||
        (typeof value.event === 'string' && powerEvents.includes(value.event as (typeof powerEvents)[number]))) &&
      (value.idle === undefined || (finite(value.idle) && value.idle >= 0))
    );
  if (method === 'shortcut.event' || method === 'shortcut.rejected' || method === 'shortcut.registered') {
    return (
      record(value) &&
      text(value.accelerator) &&
      (id(value.registration) || (method !== 'shortcut.registered' && value.registration === undefined))
    );
  }
  if (method === 'tray.event')
    return (
      record(value) &&
      id(value.id) &&
      (value.event === 'select' || value.event === 'activate') &&
      Number.isSafeInteger(value.action)
    );
  if (method === 'window.event') {
    return (
      record(value) &&
      id(value.id) &&
      typeof value.event === 'string' &&
      windowEvents.includes(value.event as (typeof windowEvents)[number]) &&
      (value.args == null || (Array.isArray(value.args) && value.args.length <= 64)) &&
      (value.boundsSeq === undefined || (Number.isSafeInteger(value.boundsSeq) && Number(value.boundsSeq) >= 0)) &&
      (value.bounds === undefined || rectangle(value.bounds, true))
    );
  }
  if (method === 'pet.pointer') {
    if (
      !record(value) ||
      !id(value.id) ||
      typeof value.phase !== 'string' ||
      !pointerPhases.includes(value.phase as (typeof pointerPhases)[number]) ||
      !record(value.pointer)
    )
      return false;
    const pointer = value.pointer;
    return (
      finite(pointer.ScreenX) &&
      finite(pointer.ScreenY) &&
      ['X', 'Y', 'U', 'V', 'Distance'].every((key) => pointer[key] === undefined || finite(pointer[key])) &&
      ['Canceled', 'Local', 'OnSprite'].every(
        (key) => pointer[key] === undefined || typeof pointer[key] === 'boolean',
      ) &&
      ['Pose', 'Side', 'Event'].every(
        (key) =>
          pointer[key] === undefined ||
          (typeof pointer[key] === 'string' &&
            (pointer[key] as string).length <= 1024 &&
            !(pointer[key] as string).includes('\0')),
      ) &&
      ['Bounds', 'Restore', 'Visible'].every((key) => pointer[key] == null || bounds(pointer[key]))
    );
  }
  if (method === 'pet.resize')
    return record(value) && id(value.id) && finite(value.height) && value.height >= 0 && bounds(value.bounds);
  if (
    method === 'pet.playback-resync' ||
    method === 'pet.render-error' ||
    method === 'pet.render-recovered' ||
    method === 'pet.render-panic'
  ) {
    return (
      record(value) &&
      id(value.id) &&
      (value.count === undefined || (Number.isSafeInteger(value.count) && Number(value.count) >= 0))
    );
  }
  if (
    method === 'pet.action-receipt' ||
    method === 'pet.preparation-receipt' ||
    method === 'pet.presentation-receipt'
  ) {
    const kind =
      method === 'pet.action-receipt'
        ? 'action'
        : method === 'pet.preparation-receipt'
          ? 'preparation'
          : 'presentation';
    return record(value) && id(value.id) && isPresentationReceipt(kind, value);
  }
  return undefined;
}
