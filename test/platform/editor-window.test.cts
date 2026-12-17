const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createEditorWindow } = require('../../dist/runtime/platform/editor-window.cjs');

test('editor window coalesces loading, protects its sender and restores its draft on quit', async () => {
  const windows = [], dialogs = [];
  let resolveLoad, quitting = false;
  const page = new Promise(resolve => { resolveLoad = resolve; });
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.visible = false; windows.push(this);
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {}, setWindowOpenHandler() {}, executeJavaScript: async () => 'Unsaved draft',
      });
    }
    loadFile() { return page; }
    isDestroyed() { return false; }
    isMinimized() { return false; }
    show() { this.visible = true; }
    hide() { this.visible = false; }
    focus() {}
    setBackgroundColor(color) { this.background = color; }
    setWindowButtonsTheme(appearance) { this.appearance = appearance; }
  }
  const editor = createEditorWindow({
    BrowserWindow: Window, root: 'isolated-root', defaultTitle: 'Editor', rendererPage: () => 'platform.html',
    appearance: () => 'light', caption: () => ({}), colors: { light: { color: '#fff' }, dark: { color: '#000' } },
    isQuitting: () => quitting, isWindows: true, native: selector => selector({
      'native-unsaved-settings-discard': 'Discard', 'native-confirm-cancel': 'Cancel',
    }),
    dialog: { showMessageBox: async (owner, options) => { dialogs.push({ owner, options }); return { response: 1 }; } },
  });
  const first = editor.show(), second = editor.show();
  assert.equal(windows.length, 1);
  resolveLoad();
  assert.deepEqual(await first, { ok: true });
  assert.deepEqual(await second, { ok: true });
  const window = windows[0], event = { sender: window.webContents, senderFrame: window.webContents.mainFrame };
  assert.equal(editor.fromEditor(event), true);
  assert.equal(editor.fromEditor({ ...event, senderFrame: {} }), false);
  editor.setAppearance('dark');
  assert.equal(window.background, '#000');
  assert.equal(window.appearance, 'dark');
  let prevented = false;
  window.emit('close', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(window.visible, false);
  assert.equal(await editor.prepareQuit(), false);
  assert.equal(window.visible, true);
  assert.equal(dialogs[0].options.message, 'Unsaved draft');
  quitting = true; prevented = false;
  window.emit('close', { preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
});

test('editor loading fails safely if the window closes before the page is ready', async () => {
  let resolveLoad;
  const windows = [];
  const page = new Promise(resolve => { resolveLoad = resolve; });
  class Window extends EventEmitter {
    constructor() {
      super(); windows.push(this);
      this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {} });
    }
    loadFile() { return page; }
    isDestroyed() { return false; }
  }
  const editor = createEditorWindow({
    BrowserWindow: Window, root: 'isolated-root', defaultTitle: 'Editor', rendererPage: () => 'platform.html',
    appearance: () => 'light', caption: () => ({}), colors: { light: { color: '#fff' } },
    isQuitting: () => false, isWindows: false, native: () => '', dialog: {},
  });
  const opening = editor.show();
  windows[0].emit('closed');
  resolveLoad();
  await assert.rejects(opening, /window closed while loading/);
});
