import { expect, test } from 'bun:test';
import { createDesktopHost } from './desktop-host';
import { createKeyedStorage, createSafeStorage, macStorage } from './safe-storage';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const appPath = resolve(import.meta.dir, '../dist/mygo-test');

function fixture(respond?: (method: string, args: any) => Promise<unknown>) {
  const messages: { method: string; args: any }[] = [];
  const desktopHost = createDesktopHost({
    send(method, args) { messages.push({ method, args }); },
    async call(method, args) {
      messages.push({ method, args });
      return respond?.(method, args);
    },
  }, { dataDir: import.meta.dir, appPath });
  return { desktopHost, messages };
}

test('previews are scoped to recipients and editor uploads are single use', async () => {
  const { desktopHost } = fixture();
  const editor = new desktopHost.BrowserWindow();
  const other = new desktopHost.BrowserWindow();
  const file = resolve(import.meta.dir, '../assets/icon.png');
  const bytes = readFileSync(file);
  let valid = true;
  const preview = desktopHost.media.url(file, 'image/png', bytes, () => valid);
  expect(preview).toMatch(/^\/_media\/[a-f0-9-]+$/);
  await editor.loadFile(resolve(appPath, 'platform.html'), { hash: 'character-editor' });
  desktopHost.ipcMain.handle('preview', () => ({ preview }));
  await desktopHost.dispatch('renderer.invoke', { id: editor.id, channel: 'preview' });
  const read = (id: number) => desktopHost.dispatch('protocol.request', { id, url: 'desket://app' + preview });
  expect(await read(editor.id)).toMatchObject({ status: 200, size: bytes.length });
  expect(await read(other.id)).toMatchObject({ status: 404 });
  valid = false;
  expect(await read(editor.id)).toMatchObject({ status: 404 });
  await expect(desktopHost.dispatch('editor.upload', { id: other.id, file })).rejects.toThrow();
  const token = await desktopHost.dispatch('editor.upload', { id: editor.id, file });
  expect(editor.webContents.takeUpload(token)).toEqual(bytes);
  expect(editor.webContents.takeUpload(token)).toBeUndefined();
});

test('package activations queue unique paths before the management window is ready', async () => {
  const { desktopHost } = fixture();
  const packagePath = 'C:\\角色 包\\示例.PETPKG';
  await desktopHost.dispatch('app.activate', { packagePath });
  await desktopHost.dispatch('app.activate', { packagePath });
  await desktopHost.dispatch('app.activate', { packagePath: '' });
  expect([...desktopHost.app.packageOpens]).toEqual([packagePath]);
  await expect(desktopHost.dispatch('app.activate', { packagePath: 'bad.js' })).rejects.toThrow('rpc-invalid-host-event');
});

test('profile ownership is reported to the native host', () => {
  const { desktopHost, messages } = fixture();
  desktopHost.app.desketProfileReady();
  expect(messages).toEqual([{ method: 'app.profile-ready', args: {} }]);
});

test('management window sends display requests while the host is still loading the page', async () => {
  const page = Promise.withResolvers<void>();
  const { desktopHost, messages } = fixture(async (method, args) => {
    if (method === 'window.command' && args.method === 'loadURL') return page.promise;
  });
  const options = require('../src/desktop/platform-window.json');
  const window = new desktopHost.BrowserWindow(options);
  const loading = window.loadURL('file:///platform.html');
  window.show();
  window.focus();
  expect(messages.filter(({ method }) => method === 'window.command').map(({ args }) => args.method))
    .toEqual(['loadURL', 'show', 'focus']);
  page.resolve();
  await loading;
  expect(messages.filter(({ args }) => args.method === 'show')).toHaveLength(1);
});

test('a late native move cannot roll back a newer requested position', async () => {
  const { desktopHost, messages } = fixture();
  const window = new desktopHost.BrowserWindow();
  window.setPosition(20, 30);
  window.setPosition(40, 50);
  window.setPosition(40, 50);
  const commands = messages.filter(({ method }) => method === 'window.command');
  expect(commands.map(message => message.args.args[1])).toEqual([1, 2]);
  await desktopHost.dispatch('window.event', { id: window.id, event: 'move', boundsSeq: 1, bounds: { x: 20, y: 30 } });
  expect(window.getBounds()).toMatchObject({ x: 40, y: 50 });
  await desktopHost.dispatch('window.event', { id: window.id, event: 'resize', boundsSeq: 2, bounds: { width: 801 } });
  expect(window.getBounds()).toMatchObject({ x: 40, y: 50, width: 801 });
});

test('popup waits for its own selection while incoming renderer events continue', async () => {
  const picked = Promise.withResolvers<number>();
  const { desktopHost, messages } = fixture(async () => picked.promise);
  const window = new desktopHost.BrowserWindow();
  const events: string[] = [];
  const menu = desktopHost.Menu.buildFromTemplate([{ label: 'Outfits', submenu: [{ label: 'Original', click: () => events.push('select') }] }]);
  const pending = menu.popup({ window, callback: () => events.push('close') });
  await desktopHost.dispatch('window.event', { id: window.id, event: 'focus' });
  expect(window.isFocused()).toBe(true);
  expect(events).toEqual([]);
  picked.resolve(messages.at(-1)?.args.items[0].submenu[0].action);
  await pending;
  expect(events).toEqual(['select', 'close']);
});

test('tray actions stay stable for the same target and expire when the target changes', async () => {
  const { desktopHost, messages } = fixture();
  const tray = new desktopHost.Tray({});
  const calls: string[] = [];
  const set = (id: string, value: string) => {
    tray.setContextMenu(desktopHost.Menu.buildFromTemplate([{ id, label: value, click: () => calls.push(value) }]));
    return messages.filter(message => message.method === 'tray.setContextMenu').at(-1)?.args.items[0].action;
  };
  const first = set('role:a:hide', 'first');
  expect(set('role:a:hide', 'updated')).toBe(first);
  await desktopHost.dispatch('tray.event', { id: tray.id, event: 'select', action: first });
  const replacement = set('role:a:show', 'show');
  expect(replacement).not.toBe(first);
  await desktopHost.dispatch('tray.event', { id: tray.id, event: 'select', action: first });
  await desktopHost.dispatch('tray.event', { id: tray.id, event: 'select', action: replacement });
  expect(calls).toEqual(['updated', 'show']);
  tray.setContextMenu(desktopHost.Menu.buildFromTemplate([{ label: 'Controls', enabled: false, submenu: [{ id: 'role:a:show', label: 'show', click: () => calls.push('disabled') }] }]));
  await desktopHost.dispatch('tray.event', { id: tray.id, event: 'select', action: replacement });
  expect(calls).toEqual(['updated', 'show']);
});

test('native dialog requests keep the optional owner window', async () => {
  const { desktopHost, messages } = fixture();
  const owner = new desktopHost.BrowserWindow();
  const options = { title: 'Import' };
  await desktopHost.dialog.showOpenDialog(owner, options);
  expect(messages.at(-1)).toEqual({ method: 'dialog.showOpenDialog', args: { ownerId: owner.id, options } });
  await desktopHost.dialog.showMessageBox(options);
  expect(messages.at(-1)).toEqual({ method: 'dialog.showMessageBox', args: { ownerId: undefined, options } });
});

test('native pet only repeats its window input policy when settings change', () => {
  const { desktopHost, messages } = fixture();
  const pet = new desktopHost.BrowserWindow({ desketNativeFrames: { update() {} } });
  const update = (clickThrough: boolean) => pet.webContents.send('state:update', { settings: { clickThrough } });
  update(false);
  update(true);
  update(true);
  update(false);
  expect(messages.filter(({ args }) => args.channel === 'native-pet:input').map(({ args }) => args.args[0].ignore))
    .toEqual([false, true, false]);
});

test('native playback descriptions have an instance generation and ordered sequence', () => {
  const { desktopHost, messages } = fixture();
  const adapter = { update(_channel: string, value: unknown, send: (frame: unknown) => void) { send(value); } };
  const first = new desktopHost.BrowserWindow({ desketNativeFrames: adapter });
  const second = new desktopHost.BrowserWindow({ desketNativeFrames: adapter });
  first.webContents.send('pet:motion', { pose: 'standing' });
  first.webContents.send('pet:motion', { pose: 'sitting' });
  second.webContents.send('pet:motion', { pose: 'standing' });
  const packets = messages.filter(({ args }) => args.channel === 'native-pet:playback').map(({ args }) => args.args[0]);
  expect(packets.map(packet => packet.seq)).toEqual([1, 2, 1]);
  expect(packets.every(packet => packet.protocolVersion === 1 && packet.kind === 'describe')).toBe(true);
  expect(packets[0].generation).toBe(packets[1].generation);
  expect(packets[0].generation).not.toBe(packets[2].generation);
});

test('playback resynchronization is delivered to the matching native instance', async () => {
  const { desktopHost } = fixture();
  let first = 0;
  let second = 0;
  const a = new desktopHost.BrowserWindow({ desketNativeFrames: { update() {}, resync() { first++; } } });
  const b = new desktopHost.BrowserWindow({ desketNativeFrames: { update() {}, resync() { second++; } } });
  await desktopHost.dispatch('pet.playback-resync', { id: b.id });
  expect([first, second]).toEqual([0, 1]);
  await desktopHost.dispatch('pet.playback-resync', { id: a.id });
  expect([first, second]).toEqual([1, 1]);
});

test('native toolbar forwards artwork and waits for Go window creation', async () => {
  const creation = Promise.withResolvers<void>();
  const { desktopHost, messages } = fixture(async method => {
    if (method === 'window.create') return creation.promise;
  });
  const artwork = { collectionBadge: 'YQ==', roleBadge: 'fixture.png',
    collectionActions: { feed: 'Yg==' }, roleActions: { wake: 'wake.png' } };
  const toolbar = new desktopHost.BrowserWindow({
    desketNativeToolbar: true, desketToolbarArtwork: artwork, show: false,
  });
  const pending = toolbar.readyNativeSurface();
  expect(toolbar.nativeToolbar).toBe(true);
  expect(messages).toHaveLength(1);
  expect(messages[0]?.args.options.desketToolbarArtwork).toEqual(artwork);
  creation.resolve();
  await pending;
  expect(messages.at(-1)?.args.method).toBe('ready-native');
});

test('floating conversation geometry crosses the host boundary as integer pixels', async () => {
  const { floatingLayout } = require('../dist/mygo-test/dist/runtime/ui-layout.cjs');
  const layout = floatingLayout({ x: 0, y: 0, width: 401, height: 599 }, null,
    { x: 0, y: 0, width: 1440, height: 900 }, {
      body: { x: 67.25, y: 64.5, width: 266.75, height: 455.25 }, toolbarVisible: false,
      composerVisible: true, speechVisible: true, composerHeight: 196, speechHeight: 180,
    });
  expect(Number.isInteger(layout.composer.y)).toBe(false);
  const { desktopHost, messages } = fixture(async (method, args) => {
    if (method === 'window.create') {
      for (const key of ['x', 'y', 'width', 'height']) {
        if (!Number.isInteger(args.options[key])) throw Error(`json: cannot unmarshal fractional number into Go options.${key} of type int`);
      }
    }
  });
  for (const [surface, bounds] of [['composer', layout.composer], ['speech', layout.speech]] as const) {
    const window = new desktopHost.BrowserWindow({ ...bounds, desketNativeConversation: surface, show: false, useContentSize: true });
    try {
      await window.readyNativeSurface();
      const rounded = Object.fromEntries(Object.entries(bounds).map(([key, value]) => [key, Math.round(value as number)]));
      expect(window.getBounds()).toEqual(rounded);
      expect(messages.find(message => message.method === 'window.create' && message.args.id === window.id)?.args.options).toMatchObject(rounded);
      window.setBounds({ x: -320.6, y: 529.75, width: 339.6, height: 195.5 });
      expect(messages.at(-1)?.args.args[0]).toEqual({ x: -321, y: 530, width: 340, height: 196 });
      const count = messages.length;
      window.setBounds({ x: -320.8, y: 530.2, width: 340.1, height: 196.1 });
      expect(messages).toHaveLength(count);
      window.setPosition(-319.2, -40.6);
      expect(window.getBounds()).toEqual({ x: -319, y: -41, width: 340, height: 196 });
      expect(messages.at(-1)?.args.method).toBe('setContentBounds');
      window.setSize(350.7, 210.2);
      expect(window.getBounds()).toEqual({ x: -319, y: -41, width: 351, height: 210 });
    } finally { window.destroy(); }
  }
});

test('native conversation waits for creation and routes commands through its owning role', async () => {
  const creation = Promise.withResolvers<void>();
  const { desktopHost, messages } = fixture(async method => { if (method === 'window.create') return creation.promise; });
  const window = new desktopHost.BrowserWindow({ desketNativeConversation: 'composer', show: false });
  const ready = window.readyNativeSurface();
  expect(messages).toHaveLength(1);
  expect(messages[0].args.options.desketNativeConversation).toBe('composer');
  creation.resolve(); await ready;
  expect(messages.at(-1)?.args.method).toBe('ready-native');
  const { createIpc } = require('../dist/mygo-test/dist/runtime/role-ipc.cjs');
  const ipc = createIpc({ pathToFileURL: (value: string) => ({ href: value }), rendererPage: (value: string) => value,
    live: { mini: window }, ipcMain: desktopHost.ipcMain });
  ipc.handle('chat:send', (_event: unknown, value: unknown) => ({ accepted: value }));
  const payload = { dialogue: 'hello', action: '' };
  expect(await desktopHost.dispatch('renderer.invoke', { id: window.id, channel: 'chat:send', args: [payload] })).toEqual({ accepted: payload });
  const other = new desktopHost.BrowserWindow({ desketNativeConversation: 'composer', show: false });
  await expect(desktopHost.dispatch('renderer.invoke', { id: other.id, channel: 'chat:send', args: [payload] })).rejects.toThrow('无效窗口');
  window.webContents.send('composer:focus');
  expect(messages.at(-1)?.args.channel).toBe('composer:focus');
  expect(messages.some(message => message.args.method === 'loadURL')).toBe(false);
  window.destroy(); other.destroy();
});

test('native wardrobe binds its owner and forwards only native state', async () => {
  const { desktopHost, messages } = fixture();
  const window = new desktopHost.BrowserWindow({ desketNativeWardrobe: true, desketWardrobeOwner: 12, desketInstanceId: 'role-a', show: false });
  await window.readyNativeSurface();
  window.webContents.send('wardrobe:update', { session: 'session-a', cards: [] });
  window.webContents.send('unrelated', { secret: true });
  expect(messages.find(message => message.method === 'window.create')?.args.options.desketWardrobeOwner).toBe(12);
  expect(messages.filter(message => message.method === 'window.send').map(message => message.args.channel)).toEqual(['wardrobe:update']);
});

test('local pet drags report final bounds to the runtime along with release', async () => {
  const { desktopHost } = fixture();
  const pet = new desktopHost.BrowserWindow({
    desketNativeFrames: { pointer(phase: string) {
      expect(phase).toBe('release');
      expect(pet.getBounds()).toEqual({ x: 80, y: 90, width: 300, height: 400 });
    } },
  });
  await desktopHost.dispatch('pet.pointer', {
    id: pet.id, phase: 'release',
    pointer: { Bounds: { X: 80, Y: 90, Width: 300, Height: 400 }, ScreenX: 100, ScreenY: 150 },
  });
});

test('role IPC receives the stable main frame and original renderer URL', async () => {
  const { desktopHost } = fixture();
  const window = new desktopHost.BrowserWindow();
  const frame = window.webContents.mainFrame;
  const url = 'file:///desket/main/panel.html#chat';
  await window.loadURL(url);
  desktopHost.ipcMain.handle('role:get', event => {
    expect(event.sender).toBe(window.webContents);
    expect(event.senderFrame).toBe(frame);
    return event.senderFrame.url;
  });
  expect(await desktopHost.dispatch('renderer.invoke', { id: window.id, channel: 'role:get' })).toBe(url);
});

test('renderer and protocol requests validate envelopes before reaching handlers', async () => {
  const { desktopHost } = fixture();
  const window = new desktopHost.BrowserWindow();
  let calls = 0;
  desktopHost.ipcMain.handle('role:get', () => { calls++; return 'ok'; });
  for (const payload of [null, { id: 0, channel: 'role:get' }, { id: window.id, channel: 'role:get', kind: 'other' },
    { id: window.id, channel: 'role:get', args: {} }, { id: window.id, channel: 'role:get\0' }]) {
    await expect(desktopHost.dispatch('renderer.invoke', payload)).rejects.toThrow('rpc-invalid-renderer-request');
  }
  await expect(desktopHost.dispatch('renderer.invoke', { id: window.id + 1, channel: 'role:get' })).rejects.toThrow('Unknown window');
  expect(calls).toBe(0);
  expect(await desktopHost.dispatch('renderer.invoke', { id: window.id, channel: 'role:get', kind: 'invoke', args: [] })).toBe('ok');
  expect(calls).toBe(1);
  for (const payload of [null, { id: -1, url: 'desket-asset://character/a.png' }, { url: 'invalid url' },
    { url: 'desket-asset://character/a.png', headers: { range: 1 } }]) {
    await expect(desktopHost.dispatch('protocol.request', payload)).rejects.toThrow('rpc-invalid-protocol-request');
  }
});

test('native event payloads validate before changing window state', async () => {
  const { desktopHost } = fixture();
  const window = new desktopHost.BrowserWindow();
  await expect(desktopHost.dispatch('window.event', { id: window.id, event: '' })).rejects.toThrow('rpc-invalid-host-event');
  await expect(desktopHost.dispatch('window.event', { id: window.id, event: 'error' })).rejects.toThrow('rpc-invalid-host-event');
  await expect(desktopHost.dispatch('window.event', { id: window.id, event: 'move', boundsSeq: -1 })).rejects.toThrow('rpc-invalid-host-event');
  await expect(desktopHost.dispatch('window.event', { id: window.id, event: 'move', bounds: { width: -1 } })).rejects.toThrow('rpc-invalid-host-event');
  await expect(desktopHost.dispatch('display.update', { idle: -1 })).rejects.toThrow('rpc-invalid-host-event');
  await expect(desktopHost.dispatch('display.update', { displays: [{ id: 1, bounds: {} }] })).rejects.toThrow('rpc-invalid-host-event');
  await expect(desktopHost.dispatch('power.event', { event: 'error' })).rejects.toThrow('rpc-invalid-host-event');
  expect(window.getBounds().width).toBeGreaterThan(0);
  expect(desktopHost.screen.getAllDisplays()[0].bounds.width).toBeGreaterThan(0);
  await expect(desktopHost.dispatch('pet.pointer', { id: window.id, phase: 'press', pointer: { ScreenX: 1 } })).rejects.toThrow('rpc-invalid-host-event');
  await expect(desktopHost.dispatch('tray.event', { id: 1, event: 'unknown', action: 1 })).rejects.toThrow('rpc-invalid-host-event');
  await desktopHost.dispatch('display.update', { idle: 0 });
});

test('closing a native window observes runtime cancellation and removes its web contents once', async () => {
  const { desktopHost, messages } = fixture();
  const window = new desktopHost.BrowserWindow();
  window.once('close', event => event.preventDefault());
  let destroyed = 0;
  window.webContents.on('destroyed', () => destroyed++);
  const close = () => desktopHost.dispatch('window.event', { id: window.id, event: 'close' });
  await close();
  expect(window.isDestroyed()).toBe(false);
  await close();
  await desktopHost.dispatch('window.event', { id: window.id, event: 'closed' });
  expect(window.isDestroyed()).toBe(true);
  expect(desktopHost.webContents.fromId(window.id)).toBeUndefined();
  expect(destroyed).toBe(1);
  expect(messages.filter(item => item.args.method === 'destroy')).toHaveLength(1);
});

test('a minimized role chat restores in one native command without taking focus', async () => {
  const { desktopHost, messages } = fixture();
  const other = new desktopHost.BrowserWindow();
  const chat = new desktopHost.BrowserWindow({ show: true });
  await desktopHost.dispatch('window.event', { id: chat.id, event: 'minimize' });
  await desktopHost.dispatch('window.event', { id: other.id, event: 'focus' });
  const { createRoleWindowVisibility } = require(join(appPath, 'dist/runtime/role-window-visibility.cjs'));
  const batch = createRoleWindowVisibility();
  const commands = () => messages.filter(m => m.method === 'window.command').map(m => m.args.method);
  expect(batch.hide([chat])).toEqual([]);
  expect(commands()).toEqual(['hide']);
  await desktopHost.dispatch('window.event', { id: chat.id, event: 'hide' });
  expect(batch.restore()).toEqual([]);
  expect(commands()).toEqual(['hide', 'showMinimizedInactive']);
  await desktopHost.dispatch('window.event', { id: chat.id, event: 'show' });
  expect(chat.isVisible()).toBe(true);
  expect(chat.isMinimized()).toBe(true);
  expect(other.isFocused()).toBe(true);
});

test('window focus follows native events and clears when the window leaves the screen', async () => {
  const { desktopHost } = fixture();
  const a = new desktopHost.BrowserWindow({ show: false });
  const b = new desktopHost.BrowserWindow();
  const event = (window: typeof a, name: string) => desktopHost.dispatch('window.event', { id: window.id, event: name });

  a.showInactive();
  expect(a.isFocused()).toBe(false);
  await event(a, 'focus');
  expect(a.isFocused()).toBe(true);
  await event(b, 'focus');
  await event(a, 'blur');
  expect(a.isFocused()).toBe(false);
  expect(b.isFocused()).toBe(true);
  await event(b, 'minimize');
  await event(b, 'restore');
  expect(b.isFocused()).toBe(false);
  await event(b, 'focus');
  b.hide();
  b.showInactive();
  expect(b.isFocused()).toBe(false);
  await event(b, 'focus');
  b.destroy();
  expect(b.isFocused()).toBe(false);
});

test('toolbar stays expanded after refocus and collapses after sustained blur', async () => {
  const { Runtime } = require(join(appPath, 'dist/runtime/toolbar-layout.cjs'));
  const { desktopHost } = fixture();
  const window = new desktopHost.BrowserWindow();
  const toolbar = new Runtime({ screen: desktopHost.screen, refresh() {} });
  const event = (name: string) => desktopHost.dispatch('window.event', { id: window.id, event: name });
  toolbar.attach(window);
  try {
    toolbar.command('toggle');
    await event('focus');
    await event('blur');
    await event('focus');
    await Bun.sleep(150);
    expect(toolbar.expanded).toBe(true);

    await event('blur');
    await Bun.sleep(150);
    expect(toolbar.expanded).toBe(false);
  } finally {
    window.destroy();
  }
});

test('toolbar uses the native content bounds and keeps all actions inside a short work area', () => {
  const { Runtime } = require(join(appPath, 'dist/runtime/toolbar-layout.cjs'));
  const { desktopHost, messages } = fixture();
  const window = new desktopHost.BrowserWindow({ show: false, useContentSize: true });
  Object.assign(window, { __ready: true });
  const toolbar = new Runtime({ screen: desktopHost.screen, refresh() {} });
  toolbar.attach(window);
  try {
    toolbar.command('toggle');
    const bounds = toolbar.compute({ x: 40, y: 30, width: 90, height: 60 }, { x: 0, y: 0, width: 160, height: 128 }, []);
    window.setBounds(bounds);
    toolbar.publish();
    expect(messages.at(-3)?.args.method).toBe('setContentBounds');
    const region = messages.at(-2)?.args.args[0];
    expect(messages.at(-2)?.args.method).toBe('setInputRegion');
    expect(region).toHaveLength(5);
    for (const rect of region) {
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.height).toBeGreaterThan(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(bounds.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(bounds.height);
    }
    expect(messages.at(-1)?.args.args[0].buttons).toEqual(region.slice(1));
  } finally {
    window.destroy();
  }
});

test('toolbar predicts the mouse path across transparent gaps without capturing clicks', () => {
  const { Runtime } = require(join(appPath, 'dist/runtime/toolbar-layout.cjs'));
  const { desktopHost, messages } = fixture();
  const window = new desktopHost.BrowserWindow({ useContentSize: true });
  Object.assign(window, { __ready: true });
  const toolbar = new Runtime({ screen: desktopHost.screen, refresh() {} });
  toolbar.attach(window);
  try {
    toolbar.command('toggle');
    const body = { x: 410, y: 180, width: 190, height: 400 };
    window.setBounds(toolbar.compute(body, { x: 0, y: 0, width: 1800, height: 1000 }, []));
    toolbar.publish();
    const badge = toolbar.geometry.badge;
    const badgeCenter = { x: badge.x + badge.width / 2, y: badge.y + badge.height / 2 };
    const towardBadge = { x: body.x + body.width + 2, y: badgeCenter.y };
    const betweenBadgeAndButton = { x: badge.x + badge.width + 12, y: badgeCenter.y };
    toolbar.trackPointer({ x: body.x + body.width - 3, y: badgeCenter.y }, true);
    toolbar.tick(towardBadge);
    expect(toolbar.hovered).toBe(false);
    expect(toolbar.trackPointer(towardBadge, false)).toBe(true);
    toolbar.tick(badgeCenter);
    expect(toolbar.trackPointer(badgeCenter, false)).toBe(true);
    toolbar.tick(betweenBadgeAndButton);
    expect(toolbar.hovered).toBe(false);
    expect(toolbar.trackPointer(betweenBadgeAndButton, false)).toBe(true);
    expect(toolbar.trackPointer({ x: 1600, y: 800 }, false)).toBe(false);
    const nativeRegion = messages.find(message => message.args.method === 'setInputRegion');
    expect(nativeRegion?.args.args[0]).toHaveLength(5);
  } finally {
    window.destroy();
  }
});

test('the native memory sampler is restricted to unpackaged development mode', async () => {
  const calls: string[] = [];
  const host = { send() {}, async call(method: string) { calls.push(method); return {}; } };
  const config = { appPath: import.meta.dir, dataDir: import.meta.dir };
  expect(createDesktopHost(host, config).app.getDesketMemory).toBeUndefined();
  expect(createDesktopHost(host, { ...config, frontendDev: true, packaged: true }).app.getDesketMemory).toBeUndefined();
  const app = createDesktopHost(host, { ...config, frontendDev: true, inspectHeap: async () => ({ objects: 12 }) }).app;
  expect(await app.getDesketMemory?.(true)).toEqual({ desktop: {}, heap: { objects: 12 } });
  expect(calls).toEqual(['diagnostics.memory']);
});

test('role protocol handlers resolve assets from the calling window partition', async () => {
  const { desktopHost } = fixture();
  const first = desktopHost.session.fromPartition('role-first');
  const second = desktopHost.session.fromPartition('role-second');
  first.protocol.handle('desket-asset', () => new Response('first'));
  second.protocol.handle('desket-asset', request => new Response('second:' + request.headers.get('range')));
  const a = new desktopHost.BrowserWindow({ webPreferences: { session: first } });
  const b = new desktopHost.BrowserWindow({ webPreferences: { session: second } });
  const request = (id: number) => desktopHost.dispatch('protocol.request', {
    id, url: 'desket-asset://character/body.png', headers: { range: 'bytes=0-9' },
  });
  const read = (response: { body: string }) => Buffer.from(response.body, 'base64').toString();
  expect(read(await request(a.id))).toBe('first');
  expect(read(await request(b.id))).toBe('second:bytes=0-9');
  first.protocol.unhandle('desket-asset');
  expect((await request(a.id)).status).toBe(404);
  expect((await request(b.id)).status).toBe(200);
});

test('web contents audio state and idle state reach existing runtime callers', async () => {
  const { desktopHost, messages } = fixture();
  const window = new desktopHost.BrowserWindow();
  window.webContents.setAudioMuted(true);
  expect(desktopHost.webContents.fromId(window.id)?.isAudioMuted()).toBe(true);
  expect(messages.at(-1)?.args).toEqual({ id: window.id, method: 'setAudioMuted', args: [true] });
  let playing = false;
  window.webContents.on('media-started-playing', () => { playing = true; });
  await desktopHost.dispatch('window.event', { id: window.id, event: 'media-started-playing' });
  await desktopHost.dispatch('display.update', { idle: 42 });
  expect(playing).toBe(true);
  expect(desktopHost.powerMonitor.getSystemIdleTime()).toBe(42);
});

test('native shortcut replies and presses cannot affect a later registration of the same key', async () => {
  const { desktopHost, messages } = fixture();
  const accelerator = 'Control+Alt+H';
  const events: string[] = [];
  desktopHost.app.on('desket:shortcut-registered', () => events.push('ready'));
  desktopHost.app.on('desket:shortcut-rejected', () => events.push('failed'));
  const register = () => {
    desktopHost.globalShortcut.register(accelerator, () => events.push('pressed'));
    return messages.at(-1)?.args;
  };
  const stale = register();
  desktopHost.globalShortcut.unregister(accelerator);
  const current = register();
  for (const method of ['shortcut.registered', 'shortcut.rejected', 'shortcut.event']) {
    await desktopHost.dispatch(method, stale);
  }
  expect(events).toEqual([]);
  await desktopHost.dispatch('shortcut.registered', current);
  await desktopHost.dispatch('shortcut.event', current);
  expect(events).toEqual(['ready', 'pressed']);
});

test('global shortcuts clear rejected and released callbacks', async () => {
  const { desktopHost, messages } = fixture();
  let calls = 0;
  const key = 'Control+Alt+H';
  const callback = () => { calls++; };
  expect(desktopHost.globalShortcut.register(key, callback)).toBe(true);
  expect(desktopHost.globalShortcut.register(key, callback)).toBe(false);
  await desktopHost.dispatch('shortcut.event', { accelerator: key });
  await desktopHost.dispatch('shortcut.rejected', { accelerator: key });
  await desktopHost.dispatch('shortcut.event', { accelerator: key });
  expect(calls).toBe(1);
  expect(desktopHost.globalShortcut.register(key, callback)).toBe(true);
  desktopHost.globalShortcut.unregister(key);
  expect(messages.at(-1)?.method).toBe('shortcut.unregister');
});

test('screen matching uses window overlap and preserves the native primary display', async () => {
  const { desktopHost } = fixture();
  const left = { id: 3, bounds: { x: -1600, y: 0, width: 1600, height: 900 } };
  const primary = { id: 8, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  await desktopHost.dispatch('display.update', { displays: [left, primary], primaryDisplayId: primary.id });
  expect(desktopHost.screen.getPrimaryDisplay()).toEqual(primary);
  expect(desktopHost.screen.getDisplayMatching({ x: -150, y: 100, width: 200, height: 100 })).toEqual(left);
  expect(desktopHost.screen.getDisplayMatching({ x: 2300, y: 1200, width: 80, height: 80 })).toEqual(primary);
});

test.if(process.platform === 'win32')('Windows protection round-trips credentials and rejects corrupt data', () => {
  const storage = createSafeStorage(resolve(import.meta.dir, '..'));
  const sample = '测试凭据 🔒';
  expect(storage.isEncryptionAvailable()).toBe(true);
  const encrypted = storage.encryptString(sample);
  expect(encrypted.includes(Buffer.from(sample))).toBe(false);
  expect(storage.decryptString(encrypted)).toBe(sample);
  expect(() => storage.decryptString(Buffer.from('invalid blob'))).toThrow();
});

test('macOS debug and release use separate Keychain services', () => {
  const services: string[] = [];
  const security = {
    func: () => (_context: unknown, _length: number, service: string) => {
      services.push(service);
      return -25293; // Fail the lookup before any key is created.
    },
  };
  const koffi = { load: () => security };
  expect(() => macStorage(koffi).prepareEncryption()).toThrow(/-25293/);
  expect(() => macStorage(koffi, true).prepareEncryption()).toThrow(/-25293/);
  expect(services).toEqual(['Desket Go Safe Storage', 'Desket Debug Go Safe Storage']);
});

test('macOS reopens the same Keychain key after restart and retries denied reads without replacing it', () => {
  let key: Buffer | undefined;
  let denied = false, writes = 0, releases = 0;
  const security = {
    func(signature: string) {
      if (signature.includes('SecKeychainFindGenericPassword')) return (...args: any[]) => {
        if (denied) return -25293;
        if (!key) return -25300;
        // Like Koffi, only populate existing output slots.
        args[5].fill(key.length);
        args[6].fill(1n);
        return 0;
      };
      if (signature.includes('SecKeychainAddGenericPassword')) return (...args: any[]) => {
        writes++;
        key = Buffer.from(args[6]);
        return 0;
      };
      if (signature.includes('SecKeychainItemFreeContent')) return () => { releases++; };
      throw Error(signature);
    },
  };
  const open = () => macStorage({ load: () => security, decode: () => key });
  const first = open();
  const original = first.encryptString('existing credential');
  const restarted = open();
  denied = true;
  expect(() => restarted.prepareEncryption()).toThrow(/-25293/);
  denied = false;
  restarted.prepareEncryption();
  expect(restarted.decryptString(original)).toBe('existing credential');
  expect(first.decryptString(restarted.encryptString('new pairing'))).toBe('new pairing');
  expect(open().decryptString(original)).toBe('existing credential');
  expect(writes).toBe(1);
  expect(releases).toBe(2);
});

test('Keychain-backed credential format authenticates ciphertext and never creates keys during reads', () => {
  const requests: boolean[] = [];
  const store = createKeyedStorage(create => {
    requests.push(create);
    return Buffer.alloc(32, 17);
  });
  const encrypted = store.encryptString('测试凭据');
  expect(store.decryptString(encrypted)).toBe('测试凭据');
  expect(store.encryptString('测试凭据')).not.toEqual(encrypted);
  encrypted[encrypted.length - 1] ^= 1;
  expect(() => store.decryptString(encrypted)).toThrow();
  expect(() => store.decryptString(encrypted.subarray(0, 5))).toThrow();
  expect(requests).toEqual([true, false, true, false]);
});
