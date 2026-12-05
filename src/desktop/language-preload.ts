import { contextBridge, ipcRenderer } from 'desket-host';
import type { IpcRendererEvent } from 'desket-host';

export function exposeLanguage(allowChange = false) {
  contextBridge.exposeInMainWorld('interfaceLanguage', {
    get: () => ipcRenderer.invoke('language:get'),
    ...(allowChange ? { set: (language: string) => ipcRenderer.invoke('language:set', language) } : {}),
    onChange: (callback: (language: string) => void) => {
      const handler = (_event: IpcRendererEvent, language: string) => callback(language);
      ipcRenderer.on('language:changed', handler);
      return () => ipcRenderer.removeListener('language:changed', handler);
    },
  });
}
