import { contextBridge, ipcRenderer } from 'electron';
import { exposeLanguage } from '../electron/language-preload';

exposeLanguage();

contextBridge.exposeInMainWorld('fileSearch', {
  options: () => ipcRenderer.invoke('file-search:options'),
  pick: (kind: string) => ipcRenderer.invoke('file-search:pick', kind),
  search: (request: unknown) => ipcRenderer.invoke('file-search:search', request),
  reveal: (id: string) => ipcRenderer.invoke('file-search:reveal', id),
});
