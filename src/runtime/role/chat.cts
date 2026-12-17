const path = require('node:path');
function createChat({
  packageService,
  profileBinding,
  characterPack,
  notify,
  broadcast,
  revealPanel,
  BrowserWindow,
  roleTitle,
  ROOT,
  prefs,
  secureWindow,
  applyWindowAppearance,
  rendererPage,
  platformHost,
  live,
}) {
  function ensureSessionStore() {
    if (!live.sessionStore) {
      const { SessionStore } = require('./session-store.cjs');
      live.sessionStore = new SessionStore(packageService.database, {
        ...profileBinding.binding.profile,
        name: characterPack.manifest.name,
      });
    }
    return live.sessionStore;
  }
  function ensureChatSession() {
    if (live.chatSession === null) {
      const store = ensureSessionStore();
      live.chatSession = store.readMessages();
    }
    return live.chatSession;
  }
  function recordChatRow(row) {
    const store = ensureSessionStore();
    const visible = ensureChatSession();
    try {
      store.append(store.active().id, [row]);
    } catch {
      notify('聊天记录写入失败，请检查磁盘空间和资料目录权限。');
      return;
    }
    visible.push(row);
    live.state.history = store.historyForContext();
    live.chatRevision++;
    broadcast();
  }
  function resetChatContext() {
    ensureSessionStore().resetContext();
    live.state.history = [];
  }
  function openLongChat() {
    ensureChatSession();
    if (live.longChat && !live.longChat.isDestroyed()) {
      revealPanel(live.longChat);
      return;
    }
    const appearance = platformHost?.appearance?.() || 'light',
      dark = appearance === 'dark';
    const colors = { color: dark ? '#18181c' : '#f4f4f6', symbolColor: dark ? '#f0f0f4' : '#1c1c21' };
    const w = new BrowserWindow({
      title: roleTitle(($) => $['native-window-character-chat']),
      width: 780,
      height: 720,
      minWidth: 620,
      minHeight: 490,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: colors.color,
      titleBarStyle: 'hidden',
      titleBarOverlay: { ...colors, height: 46 },
      icon: path.join(ROOT, 'assets/icon.png'),
      webPreferences: prefs(),
    });
    live.longChat = w;
    secureWindow(w);
    applyWindowAppearance(w, appearance);
    w.on('close', (e) => {
      if (!live.quitting) {
        e.preventDefault();
        w.hide();
      }
    });
    w.on('closed', () => (live.longChat = null));
    w.loadFile(rendererPage('long-chat.html')).then(() => revealPanel(w));
  }

  return { ensureChatSession, ensureSessionStore, recordChatRow, resetChatContext, openLongChat };
}
module.exports = { createChat };
