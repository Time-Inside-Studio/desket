import { contextBridge, ipcRenderer } from 'desket-host';
import { exposeLanguage } from '../desktop/language-preload';
import { exposeWindowAppearance } from '../desktop/appearance-preload';

exposeLanguage();
exposeWindowAppearance();

contextBridge.exposeInMainWorld('fileSearch', {
  options: () => ipcRenderer.invoke('file-search:options'),
  pick: (kind: string) => ipcRenderer.invoke('file-search:pick', kind),
  search: (request: unknown) => ipcRenderer.invoke('file-search:search', request),
  reveal: (id: string) => ipcRenderer.invoke('file-search:reveal', id),
});
