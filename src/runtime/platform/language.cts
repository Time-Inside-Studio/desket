// @ts-nocheck — Shared with the existing CommonJS runtime.
const path = require('node:path');
const crypto = require('node:crypto');
const {atomic, readSafe} = require('./settings-files.cjs');

const FILE = 'platform-settings.language.json';
const FORMAT = 'pet-platform-language';
const {DEFAULT_LANGUAGE: DEFAULT, APP_LANGUAGES: LANGUAGES, LANGUAGE_CHANNELS, isAppLanguage} = require('./language-contract.cjs');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');

function createLanguageStore(root) {
  const file = path.join(path.resolve(root), FILE);
  function read() {
    const bytes = readSafe(root, file);
    if (bytes === null) return {language: DEFAULT, revision: hash('')};
    let value;
    try { value = JSON.parse(bytes); } catch { throw Error('界面语言设置无法读取，原文件已保留'); }
    if (!value || value.format !== FORMAT || value.version !== 1 || !isAppLanguage(value.language))
      throw Error('界面语言设置无效，原文件已保留');
    return {language: value.language, revision: hash(bytes)};
  }
  return {
    get: () => read().language,
    set(language) {
      if (!isAppLanguage(language)) throw Error('界面语言无效');
      const current = read();
      if (current.language !== language) atomic(root, file, {format: FORMAT, version: 1, language}, current.revision);
      return language;
    },
  };
}

function registerLanguage({ipcMain, BrowserWindow, store, trusted, onChange}) {
  ipcMain.handle(LANGUAGE_CHANNELS.get, event => {
    if (!BrowserWindow.fromWebContents(event.sender) || event.senderFrame !== event.sender.mainFrame) return DEFAULT;
    try { const language = store.get(); return isAppLanguage(language) ? language : DEFAULT; } catch { return DEFAULT; }
  });
  ipcMain.handle(LANGUAGE_CHANNELS.set, (event, language) => {
    if (!trusted(event)) return {error: '请从平台管理窗口操作。'};
    try {
      const saved = store.set(language);
      for (const win of BrowserWindow.getAllWindows()) {
        try { if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(LANGUAGE_CHANNELS.changed, saved); } catch { /* A closing window will read the saved value on its next open. */ }
      }
      try { onChange?.(saved); } catch { /* The saved preference and window broadcasts remain valid. */ }
      return {language: saved};
    } catch (error) { return {error: error.message}; }
  });
}

function nativeText(language, selector, values) { return require('./native-dialog-i18n.cjs').text(language, selector, values); }
module.exports = {FILE, FORMAT, DEFAULT, LANGUAGES, createLanguageStore, registerLanguage, nativeText};
