const path = require('node:path');
function createPanels({
  roleInteraction,
  runtimeServices,
  roleWindowVisibility,
  windows,
  owned,
  app,
  platformHost,
  refreshHome,
  chatSessionId,
  broadcast,
  BrowserWindow,
  roleTitle,
  ROOT,
  prefs,
  secureWindow,
  rendererPage,
  dialog,
  nativeUi,
  live,
}) {
  function advanceBath(...args) {
    return roleInteraction.advanceBath(...args);
  }
  function revealPanel(window, wanted = () => true) {
    if (live.quitting || window.isDestroyed()) return;
    if (runtimeServices.windowsHidden()) {
      roleWindowVisibility.hide(windows());
      roleWindowVisibility.deferShow(window);
      return;
    }
    if (window === live.sceneWindow && live.sceneRestore) live.sceneRestore.wanted = true;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    // Windows can honor a launcher's SW_HIDE on the first ShowWindow call.
    setImmediate(() => {
      if (
        !live.quitting &&
        !runtimeServices.windowsHidden() &&
        !window.isDestroyed() &&
        wanted() &&
        !window.isMinimized() &&
        !window.isVisible() &&
        (window !== live.sceneWindow || live.sceneRestore?.wanted)
      ) {
        window.show();
        window.focus();
      }
    });
  }
  function applyWindowAppearance(window, appearance) {
    if (!window || window.isDestroyed()) return;
    const dark = appearance === 'dark';
    const colors = { color: dark ? '#18181c' : '#f4f4f6', symbolColor: dark ? '#f0f0f4' : '#18181b' };
    window.setBackgroundColor(colors.color);
    if (process.platform === 'win32') {
      if (window.setWindowButtonsTheme) window.setWindowButtonsTheme(appearance);
      else window.setTitleBarOverlay({ ...colors, height: 46 });
    }
    window.webContents.send('panel:appearance', appearance);
  }
  function applyPanelAppearance(appearance) {
    applyWindowAppearance(live.panel, appearance);
    applyWindowAppearance(live.longChat, appearance);
    applyWindowAppearance(live.sceneWindow, appearance);
    if (live.mini && !live.mini.isDestroyed()) live.mini.webContents.send('panel:appearance', appearance);
    for (const window of [live.speechWindow]) {
      if (window && !window.isDestroyed()) window.webContents.send('panel:appearance', appearance);
    }
  }
  owned?.listen(app, 'desket:appearance-changed', applyPanelAppearance);

  function openPanel(tab = 'companion') {
    if (live.quitting) return;
    if (tab === 'chat-setup') {
      const longChat = live.longChat;
      if (longChat && !longChat.isDestroyed() && longChat.isVisible()) {
        platformHost.openChatSettings(longChat, () => live.longChat === longChat && chatSessionId());
        return;
      }
      const mini = live.mini;
      if (mini && !mini.isDestroyed() && mini.isVisible()) {
        platformHost.openChatSettings(mini, () => (live.mini === mini && live.composerWanted ? 'quick-chat' : null));
        return;
      }
      platformHost.navigate({ page: 'settings', section: 'chat-setup' });
      return;
    }
    if (tab === 'settings') {
      platformHost.navigate({ page: 'settings' });
      return;
    }
    if (!['companion', 'interaction', 'library', 'chat', 'settings', 'archive', 'logs', 'memory'].includes(tab))
      tab = 'companion';
    if (tab === 'companion') {
      refreshHome();
      broadcast();
    }
    if (live.panel && !live.panel.isDestroyed()) {
      revealPanel(live.panel);
      live.panel.webContents.send('panel:tab', tab);
      return;
    }
    live.panel = new BrowserWindow({
      title: roleTitle(($) => $['native-window-character-journal']),
      width: 980,
      height: 780,
      minWidth: 760,
      minHeight: 610,
      show: false,
      backgroundColor: '#f4f4f6',
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#f4f4f6', symbolColor: '#1c1c21', height: 46 },
      autoHideMenuBar: true,
      icon: path.join(ROOT, 'assets/icon.png'),
      webPreferences: prefs(),
    });
    secureWindow(live.panel);
    const window = live.panel;
    applyPanelAppearance(platformHost?.appearance?.() || 'light');
    window
      .loadFile(rendererPage('panel.html'), { hash: tab })
      .then(() => revealPanel(window))
      .catch((e) =>
        dialog.showErrorBox(
          nativeUi(($) => $['native-could-not-open-companion-journal']),
          e.message,
        ),
      );
    live.panel.on('closed', () => {
      live.panel = null;
      broadcast();
    });
  }

  return { revealPanel, openPanel, advanceBath, applyWindowAppearance };
}
module.exports = { createPanels };
