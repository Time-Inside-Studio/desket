export const roleShortcuts = {
  visibility: 'Control+Alt+H',
  quickChat: 'Control+Alt+C',
  focus: 'Control+Alt+F',
  appearance: 'Control+Alt+R',
} as const;

export const navigationShortcut = 'Control+Shift+S';

export type ShortcutStatus = 'idle' | 'pending' | 'ready' | 'unavailable';
export type ShortcutStatuses = Partial<Record<(typeof roleShortcuts)[keyof typeof roleShortcuts], ShortcutStatus>>;
