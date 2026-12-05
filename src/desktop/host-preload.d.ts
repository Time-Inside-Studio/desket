declare module 'desket-host' {
  export type IpcRendererEvent = object;

  export const ipcRenderer: {
    invoke(channel: string, ...args: unknown[]): Promise<any>;
    send(channel: string, ...args: unknown[]): void;
    on(channel: string, listener: (event: IpcRendererEvent, ...args: any[]) => void): void;
    removeListener(channel: string, listener: (event: IpcRendererEvent, ...args: any[]) => void): void;
  };

  export const contextBridge: { exposeInMainWorld(name: string, api: object): void };
  export const webUtils: { getPathForFile(file: File): string };
}
