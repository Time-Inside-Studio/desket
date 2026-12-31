const editorPath: typeof import('node:path') = require('node:path');

type Appearance = 'light' | 'dark';
type EditorWindow = {
  webContents: {
    mainFrame: unknown;
    setWindowOpenHandler(handler: () => { action: string }): void;
    on(name: string, handler: (event: { preventDefault(): void }) => void): void;
    executeJavaScript(script: string): Promise<unknown>;
  };
  isDestroyed(): boolean;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  hide(): void;
  focus(): void;
  destroy(): void;
  setBackgroundColor(color: string): void;
  setWindowButtonsTheme?(appearance: Appearance): void;
  loadFile(file: string, options: { hash: string }): Promise<void>;
  on(name: string, handler: (event: { preventDefault(): void }) => void): void;
  once(name: string, handler: () => void): void;
};
type EditorOptions = {
  BrowserWindow: new(options: Record<string, unknown>) => EditorWindow;
  root: string;
  defaultTitle: string;
  rendererPage(name: string): string;
  appearance(): Appearance;
  caption(appearance: Appearance): Record<string, unknown>;
  colors: Record<Appearance, { color: string }>;
  isQuitting(): boolean;
  isWindows: boolean;
  native(selector: (catalog: Record<string, string>) => string): string;
  dialog: { showMessageBox(window: EditorWindow | undefined, options: Record<string, unknown>): Promise<{ response: number }> };
};

function createEditorWindow(options: EditorOptions) {
  const release: import('./window-release.cjs').WindowRelease = require('./window-release.cjs').createWindowRelease();
  let editor: EditorWindow | undefined;
  let loading: Promise<void> | undefined;

  function fromEditor(event: { sender: unknown; senderFrame: unknown }) {
    return !!editor && !editor.isDestroyed() && event.sender === editor.webContents && event.senderFrame === editor.webContents.mainFrame;
  }

  async function show(title?: unknown) {
    release.cancel();
    if (!editor || editor.isDestroyed()) {
      const appearance = options.appearance();
      const created = new options.BrowserWindow({
        title: typeof title === 'string' ? title.slice(0, 80) : options.defaultTitle,
        width: 1200, height: 850, minWidth: 820, minHeight: 600, show: false, autoHideMenuBar: true,
        backgroundColor: options.colors[appearance].color, ...options.caption(appearance),
        webPreferences: { preload: editorPath.join(options.root, 'dist/host/platform-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      editor = created;
      if (options.isWindows) created.setWindowButtonsTheme?.(appearance);
      created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      created.webContents.on('will-navigate', event => event.preventDefault());
      created.on('close', event => {
        if (options.isQuitting()) return;
        event.preventDefault();
        void release.hide(created);
      });
      created.once('closed', () => { if (editor === created) editor = undefined; });
      loading = created.loadFile(options.rendererPage('platform.html'), { hash: 'character-editor' }).catch(error => {
        created.destroy();
        throw error;
      });
    }
    await loading;
    if (!editor || editor.isDestroyed()) throw Error('Character editor window closed while loading');
    if (editor.isMinimized()) editor.restore();
    editor.show();
    editor.focus();
    return { ok: true };
  }

  async function confirm(message: unknown) {
    if (typeof message !== 'string' || !message || message.length > 1000) return { approved: false };
    const result = await options.dialog.showMessageBox(editor, { type: 'question', message,
      buttons: [options.native($ => $['native-unsaved-settings-discard']), options.native($ => $['native-confirm-cancel'])], defaultId: 1, cancelId: 1 });
    return { approved: result.response === 0 };
  }

  async function prepareQuit() {
    if (!editor || editor.isDestroyed()) return true;
    const message = await editor.webContents.executeJavaScript('document.querySelector("[data-editor-unsaved]")?.dataset.editorUnsaved || ""');
    if (!message) return true;
    await show();
    return (await confirm(message)).approved;
  }

  function setAppearance(appearance: Appearance) {
    if (!editor || editor.isDestroyed()) return;
    editor.setBackgroundColor(options.colors[appearance].color);
    if (options.isWindows) editor.setWindowButtonsTheme?.(appearance);
  }

  return { get: () => editor, fromEditor, show, confirm, prepareQuit, setAppearance };
}

module.exports = { createEditorWindow };
