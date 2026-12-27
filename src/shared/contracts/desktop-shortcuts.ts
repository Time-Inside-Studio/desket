export const roleShortcuts = {
  visibility: 'Control+Alt+H',
  quickChat: 'Control+Alt+C',
  focus: 'Control+Alt+F',
  appearance: 'Control+Alt+R',
} as const;

export const navigationShortcut = 'Control+Shift+S';

export type RoleShortcut = keyof typeof roleShortcuts;
export type ShortcutAction = RoleShortcut | 'navigation';
export type ShortcutBindings = Record<ShortcutAction, string>;
export type ShortcutStatus = 'idle' | 'pending' | 'ready' | 'unavailable';
export type ShortcutStatuses = Partial<Record<string, ShortcutStatus>>;

export const roleShortcutActions = Object.keys(roleShortcuts) as RoleShortcut[];
export const shortcutModifiers = ['Control', 'Alt', 'Shift', 'Meta'] as const;
// MyGo's macOS key map supports F1 through F20. Use the same keys in both hosts.
export const shortcutKeys = [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  ...Array.from({ length: 20 }, (_, index) => 'F' + (index + 1)),
  'Space',
  'Enter',
  'Left',
  'Right',
  'Up',
  'Down',
];

export function defaultShortcuts(mac: boolean): ShortcutBindings {
  return { ...roleShortcuts, navigation: mac ? 'Shift+Meta+S' : navigationShortcut };
}

export function validShortcut(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parts = value.split('+');
  const key = parts.pop();
  const modifiers = shortcutModifiers.filter((name) => parts.includes(name));
  return (
    !!key &&
    shortcutKeys.includes(key) &&
    modifiers.some((name) => name !== 'Shift') &&
    [...modifiers, key].join('+') === value
  );
}

export function readShortcuts(saved: unknown, mac: boolean): ShortcutBindings {
  const defaults = defaultShortcuts(mac);
  if (!saved || typeof saved !== 'object') return defaults;
  const bindings = { ...defaults };
  for (const action of [...roleShortcutActions, 'navigation'] as const) {
    const value = (saved as Partial<ShortcutBindings>)[action];
    if (validShortcut(value)) bindings[action] = value;
  }
  const values = Object.values(bindings);
  return new Set(values).size === values.length ? bindings : defaults;
}

const macLabels: Record<string, string> = { Control: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘', Enter: '↩' };
const windowsLabels: Record<string, string> = { Control: 'Ctrl', Meta: 'Win' };
const arrows: Record<string, string> = { Left: '←', Right: '→', Up: '↑', Down: '↓' };

export function formatShortcut(value: string, mac: boolean): string {
  const labels = mac ? macLabels : windowsLabels;
  return value
    .split('+')
    .map((part) => labels[part] ?? arrows[part] ?? part)
    .join(mac ? '' : '+');
}

export function shortcutFromEvent(event: {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}) {
  const flags = { Control: event.ctrlKey, Alt: event.altKey, Shift: event.shiftKey, Meta: event.metaKey };
  const key = event.code.replace(/^(Key|Digit|Arrow)/, '');
  return [...shortcutModifiers.filter((name) => flags[name]), key].join('+');
}
