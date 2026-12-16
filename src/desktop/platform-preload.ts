import { contextBridge, ipcRenderer, webUtils } from 'desket-host';
import type { IpcRendererEvent } from 'desket-host';
import { exposeLanguage } from './language-preload';
import { observeRendererErrors } from './renderer-diagnostics';

exposeLanguage(true);
observeRendererErrors('platform:renderer-error');

type Command = (command: string, input?: unknown) => Promise<unknown>;
type Listener = () => void;

const command =
  (channel: string): Command =>
  (name, input) =>
    input === undefined ? ipcRenderer.invoke(channel, name) : ipcRenderer.invoke(channel, name, input);

function subscribe(channel: string, callback: Listener): Listener {
  const handler = () => callback();
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('platform', {
  command: command('platform:library'),
  droppedPath: (file: File) => webUtils.getPathForFile(file),
  settings: command('platform:settings'),
  packages: command('platform:packages'),
  archive: command('platform:archive'),
  graph: command('platform:graph'),
  chat: command('platform:chat'),
  diagnostics: command('platform:diagnostics'),
  startup: (stage: 'paint' | 'data-ready' | 'interactive' | 'page-ready', durationMs: number, page?: string) =>
    ipcRenderer.send('platform:startup', stage, durationMs, page, Date.now()),
  ...(process.argv.includes('--desket-devtools')
    ? { devMemory: (detail = false) => ipcRenderer.invoke('platform:dev-memory', detail) }
    : {}),
  setAppearance: (appearance: 'light' | 'dark', palette: Record<string, string>, preference?: 'system' | 'light' | 'dark') =>
    ipcRenderer.invoke('platform:appearance', appearance, palette, preference),
  onChatChange: (callback: Listener) => subscribe('platform:chat-changed', callback),
  onNavigate: (callback: (target: unknown) => void) => {
    const handler = (_event: IpcRendererEvent, target: unknown) => callback(target);
    ipcRenderer.on('platform:navigate', handler);
    return () => ipcRenderer.removeListener('platform:navigate', handler);
  },
  onChange: (callback: Listener) => subscribe('platform:changed', callback),
});
