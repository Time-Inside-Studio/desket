type Selector = (labels: Record<string, string>) => string;
const controls = [
  ['alwaysOnTop', ($) => $['native-always-top']],
  ['lockPosition', ($) => $['native-lock-position']],
  ['lockSize', ($) => $['native-lock-size']],
  ['focusMode', ($) => $['native-focus-mode']],
  ['clickThrough', ($) => $['native-click-through-disable-from-tray']],
] as const satisfies ReadonlyArray<readonly [string, Selector]>;
type Control = (typeof controls)[number][0];

// Both menus capture one role and one target state for each native action.
function roleMenu({ prefix = '', text, shortcuts, settings, ready, visible, canStop, retry = false, actions }: {
  prefix?: string;
  shortcuts?: Record<string, string>;
  text: (selector: Selector) => string;
  settings: Partial<Record<Control, boolean>>;
  ready: boolean;
  visible: boolean;
  canStop: boolean;
  retry?: boolean;
  actions: {
    quickChat(): void;
    chatWindow(): void;
    journal(): void;
    appearance(): void;
    configure(): void;
    toggle(): void;
    change(patch: Partial<Record<Control, boolean>>): void;
    stop(): void;
  };
}) {
  const item = (id: string, label: Selector, click: () => void, enabled = ready, shortcut?: string) =>
    ({ id: prefix + id, label: [text(label), shortcut].filter(Boolean).join('  '), enabled, click });
  return {
    chat: [
      item('quick-chat', ($) => $['native-tray-quick-chat'], actions.quickChat, ready, shortcuts?.quickChat),
      item('chat-window', ($) => $['native-tray-chat-window'], actions.chatWindow),
    ],
    journal: item('journal', ($) => $['native-companion-journal'], actions.journal),
    appearance: item('appearance', ($) => $['native-restore-appearance'], actions.appearance, ready, shortcuts?.appearance),
    controls: {
      label: text(($) => $['native-tray-window-controls']),
      enabled: ready,
      submenu: controls.map(([key, label]) => {
        const checked = !!settings[key];
        return {
          ...item(key + ':' + !checked, label, () => actions.change({ [key]: !checked }), ready,
            key === 'focusMode' ? shortcuts?.focus : undefined),
          type: 'checkbox',
          checked,
        };
      }),
    },
    settings: item('settings', ($) => $['native-tray-settings'], actions.configure, true),
    visibility: visible
      ? item('hide', ($) => $['native-tray-hide-pet'], actions.toggle)
      : item('show', ($) => $['native-tray-show-pet'], actions.toggle),
    stop: item('stop', retry ? ($) => $['native-tray-retry-stop'] : ($) => $['native-tray-stop'], actions.stop, canStop),
  };
}
module.exports = { roleMenu };
