import { EventEmitter } from 'node:events';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createWindowMedia } from './window-media';
import { NativeSpeech } from './native-speech';
import { pathToFileURL } from 'node:url';
import { createSafeStorage } from './safe-storage';
import { isProtocolRequest, isRendererInvoke } from '../src/shared/contracts/desktop-requests';
import { isHostEvent } from '../src/shared/contracts/host-events';
import { createPresentationStream } from '../src/shared/core/presentation';

export interface Host {
  send(method: string, args: unknown): void;
  call(method: string, args: unknown): Promise<any>;
}
export interface Config {
  dataDir: string;
  appPath: string;
  version?: string;
  packaged?: boolean;
  frontendDev?: boolean;
  inspectHeap?: () => Promise<unknown>;
}

const require = createRequire(import.meta.url);
const windowGeometryKeys = ['x', 'y', 'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight'] as const;

// Layout keeps subpixel precision; the native window protocol uses integer pixels.
function nativeWindowGeometry<T extends Record<string, any>>(value: T): T {
  const result = { ...value };
  for (const key of windowGeometryKeys) {
    if (result[key] == null) continue;
    if (typeof result[key] !== 'number' || !Number.isFinite(result[key])) throw new TypeError(`Invalid window geometry: ${key}`);
    Reflect.set(result, key, Math.round(result[key]));
  }
  return result;
}

type Geometry = {
  displayForBounds<T>(displays: T[], bounds: { x: number; y: number; width: number; height: number }): T;
};

export function createDesktopHost(host: Host, config: Config) {
  if (!config.dataDir || !config.appPath) throw new Error('Desket desktop host requires dataDir and appPath');
  const windows = new Map<number, BrowserWindow>();
  const media = createWindowMedia();
  let focusedWindow: BrowserWindow | undefined;
  const handlers = new Map<string, Function>();
  const protocols = new Map<string, Function>();
  const sessions = new Map<string, any>();
  let nextId = 1;
  let displays: any[] = [{ id: 1, label: 'Primary display', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, size: { width: 1920, height: 1080 }, scaleFactor: 1 }];
  let cursor = { x: 0, y: 0 };
  let primaryDisplayId: number | undefined;
  const paths: Record<string, string> = { userData: config.dataDir, appData: path.join(config.dataDir, 'appdata'), temp: path.join(config.dataDir, 'temp'), sessionData: path.join(config.dataDir, 'session'), crashDumps: path.join(config.dataDir, 'crashes'), logs: path.join(config.dataDir, 'logs'), home: os.homedir(), documents: path.join(os.homedir(), 'Documents'), downloads: path.join(os.homedir(), 'Downloads'), exe: process.execPath };
  const trays = new Map<number, Tray>();
  const packageOpens = new Set<string>();
  let nextTrayId = 1;
  let idleTime = 0;
  const app = Object.assign(new EventEmitter(), {
    packageOpens,
    isPackaged: config.packaged === true, commandLine: { appendSwitch() {} },
    getPath(name: string) {
      if (!(name in paths)) throw new Error(`Unsupported app path: ${name}`);
      return paths[name];
    },
    setPath(name: string, value: string) {
      if (name === 'userData') return;
      if (!['appData', 'temp', 'sessionData', 'crashDumps', 'logs'].includes(name)) throw new Error(`Unsupported app.setPath: ${name}`);
      const relative = path.relative(config.dataDir, value);
      paths[name] = relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? value : path.join(config.dataDir, name);
    },
    getAppPath: () => config.appPath, getVersion: () => config.version || '0.0.0',
    ...(config.frontendDev && !config.packaged ? {
      async getDesketMemory(detail: boolean) {
        const [desktop, heap] = await Promise.all([
          host.call('diagnostics.memory', { detail }),
          detail ? config.inspectHeap?.() : undefined,
        ]);
        return { desktop, heap };
      },
    } : {}),
    isReady: () => true, whenReady: () => Promise.resolve(), requestSingleInstanceLock: () => true,
    supportsVibrancy: () => host.call('desktop.supportsVibrancy', {}),
    listSystemFonts: () => host.call('desktop.listSystemFonts', {}) as Promise<string[]>,
    desketProfileReady() { host.send('app.profile-ready', {}); },
    preloadManagementWindow() { host.send('app.preload-management', {}); },
    disableHardwareAcceleration() {}, setName(_name: string) {}, getName: () => 'Desket', setAppLogsPath(value: string) { app.setPath('logs', value); },
    getFileIcon: async (file: string) => nativeImage.createFromPath(file),
    quit() { const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; app.emit('before-quit', event); if (!event.defaultPrevented) { app.emit('will-quit', event); host.send('app.quit', {}); } },
    exit(code = 0) { host.send('app.exit', { code }); }, relaunch() { host.send('app.relaunch', {}); },
  });
  const ipcMain = Object.assign(new EventEmitter(), {
    handle(channel: string, handler: Function) { if (handlers.has(channel)) throw new Error(`Handler already registered: ${channel}`); handlers.set(channel, handler); },
    removeHandler(channel: string) { handlers.delete(channel); },
    invokeNative(contents: WebContents, channel: string, ...args: unknown[]) {
      return dispatch('renderer.invoke', { id: contents.id, channel, args });
    },
    sendNative(contents: WebContents, channel: string, ...args: unknown[]) {
      return dispatch('renderer.invoke', { id: contents.id, channel, args, kind: 'send' });
    },
  });
  function protocolFor(handlers: Map<string, Function>) {
    return {
      registerSchemesAsPrivileged(_schemes: unknown) {},
      handle(scheme: string, handler: Function) { handlers.set(scheme, handler); },
      unhandle(scheme: string) { handlers.delete(scheme); },
    };
  }
  const protocol = protocolFor(protocols);
  function makeSession(handlers = new Map<string, Function>(), partition = '') {
    return {
      handlers, partition, protocol: protocolFor(handlers),
      setPermissionRequestHandler(_handler: Function) {},
      setPermissionCheckHandler(_handler: Function) {},
      closeAllConnections: async () => {},
      clearCache: async () => {},
      clearStorageData: async () => {},
      webRequest: { onBeforeRequest() {}, onHeadersReceived() {} },
    };
  }
  const session = { defaultSession: makeSession(protocols), fromPartition(partition: string) { if (!sessions.has(partition)) sessions.set(partition, makeSession(new Map(), partition)); return sessions.get(partition); } };
  class WebContents extends EventEmitter {
    readonly previews = media.scope();
    private upload?: { token: string; data: Buffer; timer: ReturnType<typeof setTimeout> };
    storeUpload(file: string) {
      const data = readFileSync(file);
      if (data.length > 16 * 1024 * 1024 || !data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw Error('Invalid PNG');
      const token = randomUUID();
      clearTimeout(this.upload?.timer);
      this.upload = { token, data, timer: setTimeout(() => { this.upload = undefined; }, 60000).unref() };
      return token;
    }
    takeUpload(token: string) {
      if (!this.upload || this.upload.token !== token) return;
      const { data, timer } = this.upload;
      clearTimeout(timer);
      this.upload = undefined;
      return data;
    }
    clearMedia() {
      clearTimeout(this.upload?.timer);
      this.upload = undefined;
      this.previews.clear();
    }
    id: number; mainFrame: { readonly url: string }; session: any; url = ''; loading = false;
    private muted = false;
    private nativeInputKey = '';
    private readonly publishPlayback = createPresentationStream(randomUUID(), (message) => {
      host.send('window.send', { id: this.id, channel: 'native-pet:playback', args: [message] });
    }, { plans: true });
    constructor(readonly owner: BrowserWindow, preferences: any) {
      super();
      this.id = owner.id;
      this.once('destroyed', () => this.clearMedia());
      this.session = preferences?.session || session.defaultSession;
      const getURL = () => this.getURL();
      this.mainFrame = { get url() { return getURL(); } };
    }
    send(channel: string, ...args: unknown[]) {
      if (this.owner.nativeFrames) {
        this.owner.nativeFrames.update(channel, args[0], (payload: unknown, kind = 'describe') => {
          this.publishPlayback({ kind, payload });
        });
        if (channel === 'state:update') {
          const state = args[0] as {
            settings: { clickThrough?: boolean; focusMode?: boolean; lockPosition?: boolean; displayId?: string; activityArea?: string; lockSize?: boolean; height?: number; edgePeekMode?: string };
            nativeDrag?: boolean; interactionLocked?: boolean; bodyInteractionBlocked?: boolean;
            nativePoses?: string[]; nativeWorldHeld?: boolean; nativeAllowPeek?: boolean;
            sleeping?: boolean; characterPack?: { characterId?: string };
          };
          const { settings } = state;
          const policy = {
            ignore: !!(settings.clickThrough || settings.focusMode),
            lockPosition: !!settings.lockPosition, displayId: settings.displayId, activityArea: settings.activityArea,
            directDrag: !!state.nativeDrag, interactionLocked: !!state.interactionLocked, bodyBlocked: !!state.bodyInteractionBlocked,
            lockSize: !!settings.lockSize, height: settings.height, peekMode: settings.edgePeekMode,
            characterId: state.characterPack?.characterId, poses: state.nativePoses,
            worldHeld: !!state.nativeWorldHeld, sleeping: !!state.sleeping, allowPeek: !!state.nativeAllowPeek,
          };
          const key = JSON.stringify(policy);
          if (key !== this.nativeInputKey) {
            this.nativeInputKey = key;
            host.send('window.send', { id: this.id, channel: 'native-pet:input', args: [policy] });
          }
        }
        return;
      }
      if (this.owner.nativeConversation) {
        if (this.owner.nativeSpeech) {
          this.owner.nativeSpeech.update(channel, args[0]);
          if (channel !== 'state:update') return;
        }
        if (['state:update', 'composer:focus', 'pet:activity'].includes(channel)) {
          host.send('window.send', { id: this.id, channel, args });
        }
        return;
      }
      if (this.owner.nativeToolbar) {
        if (channel === 'toolbar:layout' || channel === 'state:update') host.send('window.send', { id: this.id, channel, args });
        return;
      }
      if (this.owner.nativeWardrobe) {
        if (channel === 'wardrobe:update' || channel === 'wardrobe:invalidate') host.send('window.send', { id: this.id, channel, args });
        return;
      }
      this.previews.grant(args);
      host.send('window.send', { id: this.id, channel, args });
    }
    getURL() { return this.url; }
    isDestroyed() { return this.owner.isDestroyed(); }
    isLoading() { return this.loading; }
    isAudioMuted() { return this.muted; }
    setAudioMuted(muted: boolean) {
      this.muted = muted;
      if (!this.owner.nativeFrames && !this.owner.nativeToolbar && !this.owner.nativeWardrobe && !this.owner.nativeConversation) this.owner.command('setAudioMuted', muted);
    }
    invalidate() { this.owner.command('invalidate'); }
    setWindowOpenHandler(_handler: Function) {}
    executeJavaScript(code: string) { return host.call('window.command', { id: this.id, method: 'executeJavaScript', args: [code] }); }
    openDevTools() { host.send('window.command', { id: this.id, method: 'openDevTools', args: [] }); }
  }
  class BrowserWindow extends EventEmitter {
    id: number; webContents: WebContents; bounds: any; title: string; visible: boolean; alwaysOnTop: boolean; destroyed = false; minimized = false;
    boundsSeq = 0;
    private readonly useContentSize: boolean;
    private readonly diagnosticTraceId?: string;
    private readonly diagnosticInstanceId?: string;
    nativeFrames?: {
      update(channel: string, value: unknown, send: (frame: unknown, kind?: string) => void): void;
      candidate?(settings: unknown, pose: string): unknown;
      pointer(phase: string, point: unknown): Promise<void>;
      resync?(): void;
      stageFinished?(token: string): void;
      preparationFinished?(token: string, ok: boolean, message?: string): void;
      presentationFinished?(token: string, ok: boolean, message?: string): void;
      dispose(): void;
    };
    nativeToolbar = false;
    nativeWardrobe = false;
    nativeConversation = '';
    nativeSpeech?: NativeSpeech;
    private nativeToolbarCreation?: Promise<unknown>;
    constructor(options: any = {}) {
      options = nativeWindowGeometry(options);
      super(); this.id = nextId++; this.title = options.title || ''; this.visible = options.show !== false;
      this.alwaysOnTop = options.alwaysOnTop === true;
      this.useContentSize = options.useContentSize === true;
      this.diagnosticTraceId = options.desketTraceId;
      this.diagnosticInstanceId = options.desketInstanceId;
      const { desketNativeFrames, ...windowOptions } = options;
      this.nativeFrames = desketNativeFrames;
      this.nativeToolbar = options.desketNativeToolbar === true;
      this.nativeWardrobe = options.desketNativeWardrobe === true;
      this.nativeConversation = options.desketNativeConversation || '';
      this.bounds = { x: options.x ?? 0, y: options.y ?? 0, width: options.width ?? 800, height: options.height ?? 600 };
      this.webContents = new WebContents(this, options.webPreferences); windows.set(this.id, this);
      const serializable = { ...windowOptions, webPreferences: { ...options.webPreferences, session: undefined, partition: this.webContents.session.partition } };
      const creation = { id: this.id, options: serializable };
      if (this.nativeConversation === 'speech') this.nativeSpeech = new NativeSpeech(
        require(path.join(config.appPath, 'dist/runtime/playback.js')),
        require(path.join(config.appPath, 'dist/runtime/voice.js')),
        (channel, value) => { void dispatch('renderer.invoke', { id: this.id, kind: 'send', channel, args: [value] }); },
        (channel, value) => dispatch('renderer.invoke', { id: this.id, kind: 'invoke', channel, args: [value] }),
        (channel, value) => { if (!this.destroyed) host.send('window.send', { id: this.id, channel, args: [value] }); },
      );
      if (this.nativeToolbar || this.nativeWardrobe || this.nativeConversation) this.nativeToolbarCreation = host.call('window.create', creation);
      else host.send('window.create', creation);
    }
    static getAllWindows() { return [...windows.values()]; }
    static fromWebContents(contents: WebContents) { return windows.get(contents.id) || null; }
    command(method: string, ...args: unknown[]) { host.send('window.command', { id: this.id, method, args }); }
    async readyNativeSurface() {
      this.webContents.loading = true;
      try {
        if (this.nativeToolbarCreation) await this.nativeToolbarCreation;
        if (this.destroyed) return;
        await host.call('window.command', { id: this.id, method: 'ready-native', args: [], traceId: this.diagnosticTraceId, instanceId: this.diagnosticInstanceId });
      } finally {
        this.webContents.loading = false;
      }
    }
    async loadFile(file: string, options: any = {}) { const url = pathToFileURL(file); if (options.hash) url.hash = options.hash; if (options.query) for (const [key, value] of Object.entries(options.query)) url.searchParams.set(key, String(value)); return this.loadURL(url.href); }
    async loadURL(url: string) {
      this.webContents.clearMedia();
      this.webContents.url = url;
      this.webContents.loading = true;
      try {
        await host.call('window.command', { id: this.id, method: 'loadURL', args: [url] });
      } finally {
        this.webContents.loading = false;
      }
    }
    show() { this.visible = true; this.command('show'); this.nativeSpeech?.setVisible(true); }
    showInactive() { this.visible = true; this.command('showInactive'); this.nativeSpeech?.setVisible(true); }
    showMinimizedInactive() {
      this.visible = true;
      this.minimized = true;
      this.nativeSpeech?.setVisible(false);
      this.command('showMinimizedInactive');
    }
    hide() {
      this.visible = false;
      this.nativeSpeech?.setVisible(false);
      if (focusedWindow === this) focusedWindow = undefined;
      this.command('hide');
    }
    focus() { this.command('focus'); }
    minimize() { this.minimized = true; this.command('minimize'); }
    restore() { this.minimized = false; this.command('restore'); }
    close() { const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; this.emit('close', event); if (!event.defaultPrevented) this.destroy(); }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.visible = false;
      if (focusedWindow === this) focusedWindow = undefined;
      this.nativeFrames?.dispose();
      this.nativeSpeech?.dispose();
      windows.delete(this.id);
      if (this.nativeToolbarCreation) {
        void this.nativeToolbarCreation.then(() => this.command('destroy'), () => {});
      } else this.command('destroy');
      this.emit('closed');
      this.webContents.emit('destroyed');
    }
    isDestroyed() { return this.destroyed; } isVisible() { return this.visible; } isMinimized() { return this.minimized; }
    isFocused() { return focusedWindow === this && this.visible && !this.minimized; }
    getBounds() { return { ...this.bounds }; } getTitle() { return this.title; }
    setBounds(bounds: any) {
      bounds = nativeWindowGeometry(bounds);
      if (Object.keys(bounds).every(key => this.bounds[key] === bounds[key])) return;
      this.bounds = { ...this.bounds, ...bounds };
      this.command(this.useContentSize ? 'setContentBounds' : 'setBounds', this.bounds, ++this.boundsSeq);
    }
    setPosition(x: number, y: number) { this.setBounds({ x, y }); }
    setSize(width: number, height: number) { this.setBounds({ width, height }); }
    setTitle(title: string) { this.title = title; this.command('setTitle', title); }
    setBackgroundColor(color: string) { this.command('setBackgroundColor', color); }
    setVibrancy(vibrancy: string) { this.command('setVibrancy', vibrancy); }
    setHideOnFullscreen(enabled: boolean) { this.command('setHideOnFullscreen', enabled); }
    setThemeSource(source: 'system' | 'light' | 'dark') { this.command('setThemeSource', source); }
    setTitleBarOverlay(options: any) { this.command('setTitleBarOverlay', options); }
    setWindowButtonsTheme(theme: 'light' | 'dark') { this.command('setWindowButtonsTheme', theme); }
    setNativeTheme(appearance: 'light' | 'dark', palette: Record<string, string>) {
      this.command('setNativeTheme', appearance, palette);
    }
    setIgnoreMouseEvents(ignore: boolean, options?: any) { if (!this.nativeFrames) this.command('setIgnoreMouseEvents', ignore, options); }
    setInputRegion(region: { x: number; y: number; width: number; height: number }[]) { this.command('setInputRegion', region); }
    preloadNativeImages(paths: string[]) {
      return host.call('window.command', { id: this.id, method: 'preloadNativeImages', args: [paths] });
    }
    isAlwaysOnTop() { return this.alwaysOnTop; }
    setAlwaysOnTop(value: boolean) { this.alwaysOnTop = value; this.command('setAlwaysOnTop', value); }
    setVisibleOnAllWorkspaces(...args: unknown[]) { this.command('setVisibleOnAllWorkspaces', ...args); }
    setSkipTaskbar(...args: unknown[]) { this.command('setSkipTaskbar', ...args); }
    moveTop() { this.command('moveTop'); }
  }
  const screen = Object.assign(new EventEmitter(), {
    getAllDisplays: () => displays,
    getPrimaryDisplay: () => displays.find(display => display.id === primaryDisplayId) ?? displays[0],
    getDisplayMatching(bounds: { x: number; y: number; width: number; height: number }) {
      const geometry: Geometry = require(path.join(config.appPath, 'dist/runtime/geometry.cjs'));
      return geometry.displayForBounds(displays, bounds);
    },
    getCursorScreenPoint: () => cursor,
    dipToScreenPoint: (point: any) => point, dipToScreenRect: (_window: any, rect: any) => rect, screenToDipRect: (_window: any, rect: any) => rect,
  });
  function requestDialog(method: string, args: unknown[]) {
    const owner = args.length === 2 && args[0] instanceof BrowserWindow ? args[0] : undefined;
    return host.call(method, { ownerId: owner?.id, options: args.at(-1) });
  }
  const dialog = {
    showOpenDialog: (...args: unknown[]) => requestDialog('dialog.showOpenDialog', args),
    showSaveDialog: (...args: unknown[]) => requestDialog('dialog.showSaveDialog', args),
    showMessageBox: (...args: unknown[]) => requestDialog('dialog.showMessageBox', args),
    showErrorBox: (title: string, content: string) => host.send('dialog.showErrorBox', { title, content }),
  };
  type MenuEntry = {
    id?: string;
    label?: string;
    type?: string;
    checked?: boolean;
    enabled?: boolean;
    visible?: boolean;
    submenu?: MenuEntry[];
    click?: () => void;
  };
  let nextMenuAction = 0;
  function encodeMenu(items: MenuEntry[], actions: Map<number, () => void>, keys?: Map<string, number>, activeKeys?: Set<string>, parentEnabled = true): unknown[] {
    return items.map(({ id, click, submenu, ...item }) => {
      let action = 0;
      const enabled = parentEnabled && item.enabled !== false && item.visible !== false;
      if (click && enabled) {
        action = id && keys ? keys.get(id) || ++nextMenuAction : ++nextMenuAction;
        if (id && keys) { keys.set(id, action); activeKeys?.add(id); }
        actions.set(action, click);
      }
      return { ...item, action, submenu: submenu && encodeMenu(submenu, actions, keys, activeKeys, enabled) };
    });
  }
  class Tray extends EventEmitter {
    readonly id = nextTrayId++;
    private destroyed = false;
    private actions = new Map<number, () => void>();
    private actionKeys = new Map<string, number>();

    constructor(icon: { value?: unknown }) {
      super();
      trays.set(this.id, this);
      const value = icon?.value;
      const iconPath = typeof value === 'string' && value.toLowerCase().endsWith('.png') ? value : undefined;
      const image = Buffer.isBuffer(value) ? value.toString('base64') : undefined;
      host.send('tray.create', { id: this.id, iconPath, image });
    }

    setToolTip(text: string) {
      if (!this.destroyed) host.send('tray.setToolTip', { id: this.id, text });
    }

    setContextMenu(menu: { items: MenuEntry[] } | null) {
      if (this.destroyed) return;
      const actions = new Map<number, () => void>();
      const activeKeys = new Set<string>();
      const items = encodeMenu(menu?.items ?? [], actions, this.actionKeys, activeKeys);
      for (const key of this.actionKeys.keys()) if (!activeKeys.has(key)) this.actionKeys.delete(key);
      this.actions = actions;
      host.send('tray.setContextMenu', { id: this.id, items });
    }

    select(action: number) { this.actions.get(action)?.(); }
    async isRegistered() {
      return !this.destroyed && await host.call('tray.isRegistered', {}) === true;
    }
    isDestroyed() { return this.destroyed; }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.actions.clear();
      this.actionKeys.clear();
      trays.delete(this.id);
      host.send('tray.destroy', { id: this.id });
    }
  }
  const Menu = {
    buildFromTemplate: (items: MenuEntry[]) => ({
      items,
      popup: async ({ window, callback }: { window?: BrowserWindow; callback?: () => void } = {}) => {
        try {
          if (window && !window.isDestroyed()) {
            const actions = new Map<number, () => void>();
            const entries = encodeMenu(items, actions);
            const action = await host.call('menu.popup', { id: window.id, items: entries });
            actions.get(action)?.();
          }
        } catch (error) {
          console.error('Desket context menu:', error);
        } finally {
          callback?.();
        }
      },
    }),
    setApplicationMenu() {},
  };
  const nativeImage = {
    createFromPath: (value: string) => ({ value, isEmpty: () => false }),
    createFromBuffer: (value: Buffer) => ({ value, isEmpty: () => false }),
    createFromDataURL: (value: string) => ({ value, isEmpty: () => false }),
    createFromBitmap: (value: Buffer) => ({ value, isEmpty: () => false }),
    async normalizeForModel(buffer: Buffer, width = 0, height = 0) {
      const jpeg = await host.call('image.normalize', { data: buffer.toString('base64'), width, height });
      return Buffer.from(jpeg, 'base64');
    },
  };
  const safeStorage = createSafeStorage(config.appPath, app.isPackaged);
  const shortcuts = new Map<string, { registration: number; callback: () => void }>();
  let nextRegistration = 0;
  const globalShortcut = {
    register(accelerator: string, callback: () => void) {
      if (shortcuts.has(accelerator)) return false;
      const registration = ++nextRegistration;
      shortcuts.set(accelerator, { registration, callback });
      try {
        host.send('shortcut.register', { accelerator, registration });
      } catch (error) {
        shortcuts.delete(accelerator);
        throw error;
      }
      return true;
    },
    unregister(accelerator: string) {
      if (shortcuts.delete(accelerator)) host.send('shortcut.unregister', { accelerator });
    },
    unregisterAll() {
      shortcuts.clear();
      host.send('shortcut.unregisterAll', {});
    },
  };
  const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleTime: () => idleTime });
  const clipboard = {
    writeText: (text: string) => host.send('clipboard.writeText', { text }),
    copyText: (text: string) => host.call('clipboard.writeText', { text }),
    writeImage: (png: string) => host.call('clipboard.writeImage', { png }),
  };
  const shell = { openExternal: (url: string) => host.call('shell.openExternal', { url }), openPath: (target: string) => host.call('shell.openPath', { path: target }), showItemInFolder: (target: string) => host.send('shell.showItemInFolder', { path: target }) };
  async function dispatch(method: string, payload: any) {
    if (isHostEvent(method, payload) === false) throw new Error('rpc-invalid-host-event');
    if (method === 'pet.playback-resync') {
      windows.get(payload.id)?.nativeFrames?.resync?.();
      return;
    }
    if (method === 'pet.action-receipt') {
      windows.get(payload.id)?.nativeFrames?.stageFinished?.(payload.token);
      return;
    }
    if (method === 'pet.preparation-receipt') {
      windows.get(payload.id)?.nativeFrames?.preparationFinished?.(payload.token, payload.ok === true, payload.message);
      return;
    }
    if (method === 'pet.presentation-receipt') {
      windows.get(payload.id)?.nativeFrames?.presentationFinished?.(payload.token, payload.ok === true, payload.message);
      return;
    }
    if (method === 'pet.pointer') {
      const window = windows.get(payload.id);
      const frames = window?.nativeFrames;
      if (!frames) return;
      if (!payload.pointer.Canceled && !['peek', 'unpeek'].includes(payload.phase)) {
        cursor = { x: payload.pointer.ScreenX, y: payload.pointer.ScreenY };
      }
      const bounds = payload.pointer.Bounds;
      if (bounds) window.bounds = { x: bounds.X, y: bounds.Y, width: bounds.Width, height: bounds.Height };
      return frames.pointer(payload.phase, payload.pointer);
    }
    if (method === 'pet.resize') {
      const window = windows.get(payload.id);
      if (!window?.nativeFrames) return;
      const { X: x, Y: y, Width: width, Height: height } = payload.bounds;
      window.bounds = { x, y, width, height };
      return dispatch('renderer.invoke', { id: window.id, channel: 'pet:native-resized', kind: 'send', args: [payload.height] });
    }
    if (method === 'renderer.invoke') {
      if (!isRendererInvoke(payload)) throw new Error('rpc-invalid-renderer-request');
      const window = windows.get(payload.id); if (!window) throw new Error('Unknown window');
      if (window.nativeSpeech && payload.channel === 'native-speech:action') {
        const action = payload.args?.[0];
        if (typeof action === 'string') window.nativeSpeech.action(action);
        return;
      }
      if (window.nativeSpeech && payload.channel === 'native-speech:hover') { window.nativeSpeech.action('hover', payload.args?.[0]); return; }
      const event = { sender: window.webContents, senderFrame: window.webContents.mainFrame, reply: (channel: string, ...args: unknown[]) => window.webContents.send(channel, ...args) };
      if (payload.kind === 'send') { ipcMain.emit(payload.channel, event, ...(payload.args || [])); return; }
      const handler = handlers.get(payload.channel); if (!handler) throw new Error(`No IPC handler: ${payload.channel}`);
      const result = await handler(event, ...(payload.args || []));
      window.webContents.previews.grant(result);
      return result;
    }
    if (method === 'window.event') {
      const window = windows.get(payload.id); if (!window) return;
      const { event } = payload;
      if (event === 'close') { window.close(); return; }
      if (payload.bounds && (payload.boundsSeq ?? 0) >= window.boundsSeq) {
        window.bounds = { ...window.bounds, ...payload.bounds };
      }
      if (event === 'focus') focusedWindow = window;
      if (focusedWindow === window && ['blur', 'hide', 'minimize', 'closed'].includes(event)) {
        focusedWindow = undefined;
      }
      if (event === 'closed') { window.destroyed = true; window.visible = false; window.nativeFrames?.dispose(); window.nativeSpeech?.dispose(); windows.delete(window.id); window.webContents.emit('destroyed'); }
      // The toolbar stays on screen during its fade after the requested hide.
      if (event === 'show' && !window.nativeToolbar) window.visible = true;
      if (event === 'hide' && !window.nativeToolbar) window.visible = false;
      if (event === 'minimize') window.minimized = true;
      if (event === 'restore') window.minimized = false;
      if (['show', 'hide', 'minimize', 'restore'].includes(event)) window.nativeSpeech?.setVisible(window.visible && !window.minimized);
      const target = /^(did-|media-)/.test(event) ? window.webContents : window;
      target.emit(event, ...(payload.args || [])); return;
    }
    if (method === 'display.update') {
      if (payload.cursor) cursor = payload.cursor;
      if (typeof payload.idle === 'number') idleTime = payload.idle;
      if (payload.displays?.length) {
        displays = payload.displays;
        primaryDisplayId = payload.primaryDisplayId;
        screen.emit('display-metrics-changed');
      }
      return;
    }
    if (method === 'power.event') { if (typeof payload.idle === 'number') idleTime = payload.idle; if (payload.event) powerMonitor.emit(payload.event); return; }
    if (method === 'shortcut.event' || method === 'shortcut.rejected' || method === 'shortcut.registered') {
      const entry = shortcuts.get(payload.accelerator);
      if (!entry || (payload.registration !== undefined && payload.registration !== entry.registration)) return;
      if (method === 'shortcut.event') entry.callback();
      else if (method === 'shortcut.registered') app.emit('desket:shortcut-registered', payload.accelerator);
      else {
        shortcuts.delete(payload.accelerator);
        app.emit('desket:shortcut-rejected', payload.accelerator);
      }
      return;
    }
    if (method === 'tray.event') {
      const tray = trays.get(payload.id);
      if (payload.event === 'select') tray?.select(payload.action);
      else if (payload.event === 'activate') tray?.emit('double-click');
      return;
    }
    if (method === 'app.activate') {
      if (payload.packagePath && packageOpens.size < 64) packageOpens.add(payload.packagePath);
      app.emit('second-instance');
      return;
    }
    if (method === 'app.shutdown') { app.quit(); return; }
    if (method === 'app.window-all-closed') { app.emit('window-all-closed'); return; }
    if (method === 'editor.upload') {
      const contents = windows.get(payload.id)?.webContents;
      if (!contents?.url.endsWith('/platform.html#character-editor')) throw Error('Invalid editor window');
      return contents.storeUpload(payload.file);
    }
    if (method === 'protocol.request') {
      if (!isProtocolRequest(payload)) throw new Error('rpc-invalid-protocol-request');
      const url = new URL(payload.url);
      const scheme = url.protocol.slice(0, -1);
      if (scheme === 'desket' && url.hostname === 'app' && url.pathname.startsWith('/_media/')) {
        const contents = payload.id && windows.get(payload.id)?.webContents;
        if (contents && (!payload.method || payload.method === 'GET') && !url.search && !url.hash) {
          const preview = contents.previews.read(url.pathname);
          if (preview) return preview;
        }
        return { status: 404, headers: {}, body: '' };
      }
      const handlers = payload.id ? windows.get(payload.id)?.webContents.session.handlers : protocols;
      const handler = handlers?.get(scheme);
      if (!handler) return { status: 404, headers: {}, body: '' };
      const response = await handler(new Request(payload.url, { method: payload.method || 'GET', headers: payload.headers }));
      const descriptor = media.descriptor(response);
      if (descriptor) return { status: response.status, headers: Object.fromEntries(response.headers), ...descriptor };
      return { status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()).toString('base64') };
    }
    throw new Error(`Unknown host message: ${method}`);
  }
  const webContents = { fromId: (id: number) => windows.get(id)?.webContents };
  return { app, BrowserWindow, webContents, ipcMain, Tray, Menu, screen, nativeImage, safeStorage, dialog, protocol, session, globalShortcut, powerMonitor, clipboard, shell, dispatch, media };
}

export type DesktopApp = ReturnType<typeof createDesktopHost>['app'];
