import { contextBridge, ipcRenderer, webUtils } from 'desket-host';
import type { IpcRendererEvent } from 'desket-host';
import { exposeLanguage } from './language-preload';
import { exposeWindowAppearance } from './appearance-preload';
import { observeRendererErrors } from './renderer-diagnostics';
import { PLATFORM_CHANNELS, type PlatformCommandInput } from '../shared/contracts/platform-command';
import type { TypographyPreference } from '../renderer/shared/typography';

exposeLanguage(true);
exposeWindowAppearance();
observeRendererErrors('platform:renderer-error');

type Command = (command: string, input?: PlatformCommandInput) => Promise<unknown>;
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
  command: command(PLATFORM_CHANNELS.library),
  droppedPath: (file: File) => webUtils.getPathForFile(file),
  settings: command(PLATFORM_CHANNELS.settings),
  packages: command(PLATFORM_CHANNELS.packages),
  archive: command(PLATFORM_CHANNELS.archive),
  graph: command(PLATFORM_CHANNELS.graph),
  chat: command(PLATFORM_CHANNELS.chat),
  diagnostics: command(PLATFORM_CHANNELS.diagnostics),
  startup: (stage: 'paint' | 'data-ready' | 'interactive' | 'page-ready', durationMs: number, page?: string) =>
    ipcRenderer.send('platform:startup', stage, durationMs, page, Date.now()),
  ...(process.argv.includes('--desket-devtools')
    ? { devMemory: (detail = false) => ipcRenderer.invoke('platform:dev-memory', detail) }
    : {}),
  setAppearance: (
    appearance: 'light' | 'dark',
    palette: Record<string, string>,
    preference?: 'system' | 'light' | 'dark',
    accentPair?: { light: string; dark: string },
    typography?: TypographyPreference,
  ) => ipcRenderer.invoke('platform:appearance', appearance, palette, preference, accentPair, typography),
  listSystemFonts: (): Promise<{ fonts: string[]; error?: string }> => ipcRenderer.invoke('platform:system-fonts'),
  onAppUpdate: (callback: Listener) => subscribe('platform:app-update', callback),
  onChatChange: (callback: Listener) => subscribe('platform:chat-changed', callback),
  onNavigate: (callback: (target: unknown) => void) => {
    const handler = (_event: IpcRendererEvent, target: unknown) => callback(target);
    ipcRenderer.on('platform:navigate', handler);
    return () => ipcRenderer.removeListener('platform:navigate', handler);
  },
  onChange: (callback: Listener) => subscribe('platform:changed', callback),
});
