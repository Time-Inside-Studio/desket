import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'desket-host';

type Appearance = 'light' | 'dark';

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
  });
}
