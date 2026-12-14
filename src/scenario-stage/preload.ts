import { contextBridge, ipcRenderer } from 'desket-host';
import type { IpcRendererEvent } from 'desket-host';
import { exposeLanguage } from '../desktop/language-preload';

exposeLanguage();

contextBridge.exposeInMainWorld('scene', {
  command: (name: string, input: unknown = {}) => ipcRenderer.invoke('stage-chat:command', name, input),
  onState: (listener: (state: unknown) => void) =>
    ipcRenderer.on('stage-chat:state', (_event: IpcRendererEvent, state: unknown) => listener(state)),
});
