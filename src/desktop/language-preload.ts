import { contextBridge, ipcRenderer } from 'desket-host';
import type { IpcRendererEvent } from 'desket-host';
import { DEFAULT_LANGUAGE, LANGUAGE_CHANNELS, isAppLanguage, type AppLanguage } from '../shared/contracts/language';

export function exposeLanguage(allowChange = false) {
  contextBridge.exposeInMainWorld('interfaceLanguage', {
    get: async () => {
      const language: unknown = await ipcRenderer.invoke(LANGUAGE_CHANNELS.get);
      return isAppLanguage(language) ? language : DEFAULT_LANGUAGE;
    },
    ...(allowChange
      ? {
          set: (language: AppLanguage) =>
            isAppLanguage(language)
              ? ipcRenderer.invoke(LANGUAGE_CHANNELS.set, language)
              : Promise.resolve({ error: '界面语言无效' }),
        }
      : {}),
    onChange: (callback: (language: AppLanguage) => void) => {
      const handler = (_event: IpcRendererEvent, language: unknown) => {
        if (isAppLanguage(language)) callback(language);
      };
      ipcRenderer.on(LANGUAGE_CHANNELS.changed, handler);
      return () => ipcRenderer.removeListener(LANGUAGE_CHANNELS.changed, handler);
    },
  });
}
