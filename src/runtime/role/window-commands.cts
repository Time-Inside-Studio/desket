function registerWindowCommands({
  handle,
  openScene,
  touchPart,
  listen,
  openMini,
  closeMini,
  live,
  openLongChat,
  ensureSessionStore,
  ensureChatSession,
  broadcast,
  refreshHome,
  roleInteraction,
  advanceBath,
  hidePet,
  normalAppearance,
  replyInteraction,
}) {
  handle('pet:part', (_e, part) => openScene(part));
  handle('pet:touch', (_e, part) => touchPart(part));
  listen('mini:open', () => openMini());
  listen('mini:close', () => closeMini());
  listen('long-chat:open', (e) => {
    if (e.sender === live.mini?.webContents) {
      if (
        !live.composerWanted ||
        !live.mini.isVisible() ||
        live.quitting ||
        live.suspended ||
        live.state.settings.focusMode ||
        live.state.settings.clickThrough
      )
        return;
      closeMini();
    }
    openLongChat();
  });
  listen('long-chat:close', () => live.longChat?.hide());
  require('./platform/chat-commands.cjs').registerChatCommands({
    handle,
    store: ensureSessionStore,
    readRows: ensureChatSession,
    revision: () => live.chatRevision,
    windowSender: () => live.longChat?.webContents,
    cancelPending: () => {
      live.chatEpoch++;
      live.chatController?.abort();
    },
    setRows: (rows) => {
      live.chatSession = rows;
    },
    setHistory: (history) => {
      live.state.history = history;
    },
    advanceRevision: () => ++live.chatRevision,
    broadcast,
  });
  handle('home:refresh', () => {
    refreshHome();
    broadcast();
    return live.homeCard;
  });
  handle('bath:next', (e, id) => {
    if (e.sender !== roleInteraction.bathWindow?.webContents) throw new Error('无效窗口');
    return advanceBath(id);
  });
  listen('bath:close', (e) => {
    if (e.sender === roleInteraction.bathWindow?.webContents) roleInteraction.bathWindow.close();
  });
  listen('pet:hide', () => hidePet());
  handle('appearance:normal', () => normalAppearance());
  listen('scene:close', () => {
    if (live.sceneWindow && !live.sceneWindow.isDestroyed()) live.sceneWindow.close();
  });
  listen('reply:playback-end', (e, id) => {
    if (
      live.sceneWindow &&
      e.sender === live.sceneWindow.webContents &&
      typeof id === 'string' &&
      replyInteraction.finish(live.sceneWindow, id)
    )
      broadcast();
  });
}
module.exports = { registerWindowCommands };
