interface TrayItem {
  characterId: string;
  version: string;
  name?: string;
  current?: boolean;
  builtin?: boolean;
  presentation?: { localized?: Record<string, { name?: string }> };
}

interface TrayRole {
  characterId: string;
  version: string;
  phase: string;
  visible: boolean;
  surface?: string;
  leaseHeld: boolean;
}

function displayName(role: Pick<TrayRole, 'characterId' | 'version'>, items: TrayItem[], locale: string) {
  const item = items.find(candidate => candidate.characterId === role.characterId && candidate.version === role.version) ??
    items.find(candidate => candidate.characterId === role.characterId);
  return item?.presentation?.localized?.[locale]?.name || item?.name || role.characterId;
}

function roleLabel(role: TrayRole, items: TrayItem[], locale: string, hiddenLabel: string, phaseLabel: string) {
  const status = role.phase === 'running' && !role.visible && role.surface !== 'scene' ? hiddenLabel : phaseLabel;
  return `${displayName(role, items, locale)} · ${status}`;
}

function launchChoices(items: TrayItem[], active: TrayRole[]) {
  return items
    .filter(item => item.current || item.builtin || !items.some(candidate =>
      candidate.characterId === item.characterId && (candidate.current || candidate.builtin)))
    .filter(item => !active.some(role => role.characterId === item.characterId));
}

type Selector = (labels: Record<string, string>) => string;
type WindowSetting = 'alwaysOnTop' | 'lockPosition' | 'lockSize' | 'focusMode' | 'clickThrough';
type ActiveRole = TrayRole &
  Partial<Record<WindowSetting, boolean>> & { instanceId: string; pendingOutfit?: boolean; error?: string };
type Instance = { instanceId: string };
type CommandResult = Promise<{ error?: string } | undefined>;
interface TrayPorts {
  controller: {
    view(): {
      instances: ActiveRole[];
      items: TrayItem[];
      canManage: boolean;
      canStart: boolean;
      lastRoster?: unknown[];
    };
    command(input: Instance & { command: string; value?: unknown }): CommandResult;
    stop(input: Instance): CommandResult;
    hide(input: Instance): Promise<unknown>;
    show(input: Instance): Promise<unknown>;
    chat(input: Instance): Promise<unknown>;
    start(input: { characterId: string; version: string }): CommandResult;
    restore(): Promise<{ ok: boolean }>;
  };
  Language: { DEFAULT: string; nativeText(locale: string, key: Selector): string };
  runtimeServices: {
    windowsHidden(): boolean;
    quiet(): boolean;
    setWindowsHidden(hidden: boolean): unknown;
    allowQuiet(previous: boolean, next: boolean): unknown;
  };
  currentLanguage(): string;
  show(): void;
  updateTray(): void;
  nativeUi(selector: Selector): string;
  navigate(target: { page: string; characterId?: string; version?: string }): void;
  startupServices: Promise<unknown>;
  openMultiChat(): Promise<unknown>;
  settings?: { busy: boolean };
  plugins?: { get(id: string, service: string): unknown };
  app: { quit(): void };
}
function buildTrayTemplate({
  controller,
  Language,
  runtimeServices,
  currentLanguage,
  show,
  updateTray,
  nativeUi,
  navigate,
  startupServices,
  openMultiChat,
  settings,
  plugins,
  app,
}: TrayPorts) {
  const view = controller.view();
  let locale;
  try {
    locale = currentLanguage();
  } catch {
    locale = Language.DEFAULT;
  }
  const tr = (key: Selector) => Language.nativeText(locale, key),
    hidden = runtimeServices?.windowsHidden() === true,
    quiet = runtimeServices?.quiet() === true;
  const active = view.instances.filter((row) => row.leaseHeld),
    canManage = view.canManage && !hidden;

  const run = (row: ActiveRole, command: string, value?: unknown) => {
    void Promise.resolve()
      .then(() => controller.command({ instanceId: row.instanceId, command, value }))
      .then((result) => {
        if (result?.error) show();
      })
      .catch(() => show());
  };
  const runSimple = (row: ActiveRole, command: 'hide' | 'show' | 'chat') => {
    void Promise.resolve()
      .then(() => controller[command]({ instanceId: row.instanceId }))
      .catch(() => show());
  };
  const roleItems = (row: ActiveRole) => {
    const ready = row.phase === 'running' && canManage,
      prefix = 'role:' + row.instanceId + ':';
    const settings: Array<[WindowSetting, Selector]> = [
      ['alwaysOnTop', ($) => $['native-always-top']],
      ['lockPosition', ($) => $['native-lock-position']],
      ['lockSize', ($) => $['native-lock-size']],
      ['focusMode', ($) => $['native-focus-mode-ctrl-alt-f']],
      ['clickThrough', ($) => $['native-click-through-disable-from-tray']],
    ];
    const toggles = settings.map(([key, label]) => ({
      id: prefix + key + ':' + !row[key],
      label: tr(label),
      type: 'checkbox',
      checked: !!row[key],
      enabled: ready,
      click: () => run(row, 'settings', { [key]: !row[key] }),
    }));
    return [
      ...(row.focusMode || row.clickThrough
        ? [
            {
              id: prefix + 'restore-input:' + !row.visible,
              label: tr(
                !row.visible && row.surface !== 'scene'
                  ? ($) => $['native-tray-show-restore-input']
                  : ($) => $['native-tray-restore-input'],
              ),
              enabled: ready,
              click: () => run(row, 'restoreInteraction', { show: !row.visible && row.surface !== 'scene' }),
            },
          ]
        : []),
      {
        id: prefix + (row.visible ? 'hide' : 'show'),
        label: tr(row.visible ? ($) => $['native-tray-hide-pet'] : ($) => $['native-tray-show-pet']),
        enabled: ready,
        click: () => runSimple(row, row.visible ? 'hide' : 'show'),
      },
      {
        id: prefix + 'locate',
        label: tr(($) => $['native-tray-locate']),
        enabled: ready,
        click: () => run(row, 'locate'),
      },
      {
        id: prefix + 'quick-chat',
        label: tr(($) => $['native-tray-quick-chat']),
        enabled: ready,
        click: () => runSimple(row, 'chat'),
      },
      {
        id: prefix + 'chat-window',
        label: tr(($) => $['native-tray-chat-window']),
        enabled: ready,
        click: () => run(row, 'chatWindow'),
      },
      { label: tr(($) => $['native-tray-window-controls']), enabled: ready, submenu: toggles },
      ...(row.pendingOutfit
        ? [
            {
              id: prefix + 'pending',
              label: tr(($) => $['native-wardrobe-pending']),
              enabled: ready,
              click: () => run(row, 'wardrobe', 'outfit'),
            },
            {
              id: prefix + 'cancel-pending',
              label: tr(($) => $['native-wardrobe-cancel-pending']),
              enabled: ready,
              click: () => run(row, 'cancelPending'),
            },
          ]
        : []),
      {
        id: prefix + 'settings',
        label: tr(($) => $['native-tray-settings']),
        click: () => navigate({ page: 'role', characterId: row.characterId, version: row.version }),
      },
      {
        id: prefix + 'stop',
        label: tr(row.phase === 'save-failed' ? ($) => $['native-tray-retry-stop'] : ($) => $['native-tray-stop']),
        enabled: view.canManage,
        click: () => {
          void controller
            .stop({ instanceId: row.instanceId })
            .then((result) => {
              updateTray();
              if (result?.error) show();
            })
            .catch(() => {
              updateTray();
              show();
            });
        },
      },
    ];
  };
  const roles = active.map((row) => ({
    row,
    label: roleLabel(
      row,
      view.items,
      locale,
      tr(($) => $['native-tray-hidden']),
      require('./native-dialog-i18n.cjs').translatePhase(row.phase, nativeUi),
    ),
  }));
  const choices = launchChoices(view.items, active);
  const launchRole = (item: TrayItem) => {
    void Promise.resolve()
      .then(async () => {
        await startupServices;
        if (settings?.busy) throw Error('正在保存设置');
        if (plugins && !plugins.get('character.runtime', 'desktop')) throw Error('桌面陪伴不可用');
        return controller.start({ characterId: item.characterId, version: item.version });
      })
      .then((result) => {
        if (result?.error) show();
      })
      .catch(() => show());
  };
  return [
    { id: 'platform:open', label: tr(($) => $['native-tray-open']), click: show },
    ...(active.length || hidden
      ? [
          {
            id: 'platform:visibility:' + hidden,
            label: tr(hidden ? ($) => $['native-tray-restore-all'] : ($) => $['native-tray-hide-all']),
            click: () => {
              void runtimeServices.setWindowsHidden(!hidden);
            },
          },
        ]
      : []),
    {
      id: 'platform:quiet:' + !quiet,
      label: tr(($) => $['native-tray-quiet']),
      type: 'checkbox',
      checked: quiet,
      click: () => runtimeServices.allowQuiet(quiet, !quiet),
    },
    { type: 'separator' },
    ...(active.length > 1
      ? [
          {
            id: 'platform:chat',
            label: tr(($) => $['native-tray-multi-chat']),
            click: () => {
              void openMultiChat().catch(() => show());
            },
          },
          { type: 'separator' },
        ]
      : []),
    ...roles.map(({ row, label }) => ({
      label,
      submenu: [...(row.error ? [{ label: row.error, enabled: false }] : []), ...roleItems(row)],
    })),
    ...(roles.length ? [{ type: 'separator' }] : []),
    ...(choices.length
      ? [
          {
            label: tr(($) => $['native-tray-launch']),
            enabled: view.canStart && view.canManage,
            submenu: choices.map((item) => ({
              id: 'launch:' + item.characterId + ':' + item.version,
              label: displayName(item, view.items, locale),
              click: () => launchRole(item),
            })),
          },
        ]
      : []),
    ...(view.lastRoster?.length
      ? [
          {
            id: 'platform:restore-roster',
            label: tr(($) => $['native-tray-restore-roster']),
            enabled: view.canStart && view.canManage,
            click: () => {
              void controller
                .restore()
                .then((result) => {
                  if (!result.ok) navigate({ page: 'runtime' });
                })
                .catch(() => navigate({ page: 'runtime' }));
            },
          },
        ]
      : []),
    {
      id: 'platform:library',
      label: tr(($) => $['native-character-library']),
      click: () => navigate({ page: 'library' }),
    },
    {
      id: 'platform:settings',
      label: tr(($) => $['native-platform-settings']),
      click: () => navigate({ page: 'settings' }),
    },
    { type: 'separator' },
    { id: 'platform:quit', label: tr(($) => $['native-tray-quit']), click: () => app.quit() },
  ];
}
module.exports = { displayName, roleLabel, launchChoices, buildTrayTemplate };
