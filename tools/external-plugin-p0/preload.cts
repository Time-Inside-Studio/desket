// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {contextBridge,ipcRenderer}=require('electron');
// Only one string-in/string-out operation. No raw IPC, event or Node objects.
contextBridge.exposeInMainWorld('pluginProbeSDK',Object.freeze({request:wire=>ipcRenderer.invoke('external-plugin-p0:request',wire)}));
