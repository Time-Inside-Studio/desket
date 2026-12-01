package desktop

const preloadShim = `(function(){
 const listeners = new Map();
 const windows = __WINDOWS__;
 const convertURL = value => windows && typeof value === 'string'
  ? value.replace(/^(desket-asset|petstory):\/\/([a-z0-9.-]+)(?=\/|$)/i, (_, scheme, host) => 'http://' + host + '.' + scheme + '.localhost')
  : value;
 const originalURL = value => windows && typeof value === 'string'
  ? value.replace(/^http:\/\/([a-z0-9.-]+)\.(desket-asset|petstory)\.localhost(?=\/|$)/i, (_, host, scheme) => scheme + '://' + host)
  : value;
 function convert(value, mapURL) {
  if (Array.isArray(value)) return value.map(item => convert(item, mapURL));
  if (typeof value === 'object' && value !== null) {
   return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, convert(item, mapURL)]));
  }
  return mapURL(value);
 }
 const ipcRenderer = {
  invoke(channel, ...args) { return window.mygo.call("DesketBridge.Invoke", "invoke", channel, convert(args, originalURL)).then(value => convert(value, convertURL)); },
  send(channel, ...args) { window.mygo.call("DesketBridge.Invoke", "send", channel, convert(args, originalURL)).catch(console.error); },
  on(channel, listener) { let set = listeners.get(channel); if (!set) listeners.set(channel, set = new Set()); set.add(listener); return this; },
  removeListener(channel, listener) { listeners.get(channel)?.delete(listener); return this; },
  once(channel, listener) { const wrapped = (...args) => { this.removeListener(channel, wrapped); listener(...args); }; return this.on(channel, wrapped); }
 };
 window.mygo.on("desket:ipc", message => { for (const listener of listeners.get(message.channel) || []) listener({}, ...convert(message.args, convertURL)); });
 const electron = {ipcRenderer, contextBridge: {exposeInMainWorld(name, value) {
  if (name === 'platform') {
   value.onNativeFileDrop = listener => {
    let active = true;
    const off = window.mygo.on('mygo:file-drop', event => {
     if (active) listener(event);
    });
    return () => {
     active = false;
     if (typeof off === 'function') off();
    };
   };
  }
  if (windows && name === 'desket' && value.characterAsset) {
   const characterAsset = value.characterAsset;
   value.characterAsset = file => convertURL(characterAsset(originalURL(file)));
  }
  window[name] = value;
 }}, webUtils: {getPathForFile(file) { return file.path || ""; }}};
 window.__desketRequire = name => { if (name === "electron") return electron; throw new Error("Unsupported preload module: " + name); };
})();`
