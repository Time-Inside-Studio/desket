import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'desket-host';

type Appearance = 'light' | 'dark';
type AccentPair = { light: string; dark: string };

function isAccentPair(value: unknown): value is AccentPair {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as AccentPair).light === 'string' &&
    typeof (value as AccentPair).dark === 'string'
  );
}

export function exposeWindowAppearance() {
  contextBridge.exposeInMainWorld('windowAppearance', {
    panelAppearance: (): Promise<Appearance | null> => ipcRenderer.invoke('appearance:get'),
    onPanelAppearance(listener: (mode: Appearance) => void) {
      const receive = (_event: IpcRendererEvent, mode: unknown) => {
        if (mode === 'light' || mode === 'dark') listener(mode);
      };
      ipcRenderer.on('appearance:changed', receive);
      return () => ipcRenderer.removeListener('appearance:changed', receive);
    },
    panelAccent: (): Promise<AccentPair | null> => ipcRenderer.invoke('accent:get'),
    onPanelAccent(listener: (pair: AccentPair) => void) {
      const receive = (_event: IpcRendererEvent, pair: unknown) => {
        if (isAccentPair(pair)) listener(pair);
      };
      ipcRenderer.on('accent:changed', receive);
      return () => ipcRenderer.removeListener('accent:changed', receive);
    },
  });
}
