function registerChatCommands({
  handle,
  sendChat,
  sceneCatalog,
  characterPack,
  dataDir,
  listen,
  replyInteraction,
  broadcast,
  resetChatContext,
  confirmDialog,
  nativeUi,
  modelLogs,
  ensureSessionStore,
  S,
  stateFile,
  scrubBackups,
  live,
}) {
  handle('chat:send', (event, text) => {
    if (event.sender !== live.sceneWindow?.webContents) return sendChat(text);
    const backdrop = live.sceneRestore?.backdrop || sceneCatalog().forLocation(live.sceneContext?.scene);
    const key = backdrop?.id || 'location:' + live.sceneContext?.scene;
    const actor = characterPack.manifest.characterId;
    const { sceneLayout, availableSceneMarks, sceneryLayerIds } = require('./scene-positions.cjs');
    const marks = availableSceneMarks(sceneLayout(dataDir, key, [actor, ...sceneryLayerIds]), actor);
    return sendChat(text, { scene: { ...live.sceneContext, backdrop, key, marks }, sceneWindow: live.sceneWindow });
  });
  listen('chat:cancel', () => {
    if (replyInteraction.exclusive()) return;
    live.chatController?.abort();
    replyInteraction.clear();
    live.sceneSession?.invalidate();
    live.desktopSession?.invalidate();
    broadcast();
  });
  handle('chat:clear', () => {
    live.chatEpoch++;
    live.chatController?.abort();
    replyInteraction.clear();
    live.sceneSession?.invalidate();
    live.desktopSession?.invalidate();
    resetChatContext();
    live.chatClearRevision++;
    broadcast();
    return { ok: true };
  });
  handle('chat:delete-history', async (e) => {
    if (e.sender !== live.panel?.webContents) return { error: '仅可在对话记录面板清理聊天。' };
    if (live.clearingChat) return { error: '正在清理，请稍候。' };
    const approved = await confirmDialog(live.panel, {
      type: 'warning',
      title: nativeUi(($) => $['native-clear-chat-history']),
      message: nativeUi(($) => $['native-clear-chat-confirm']),
      detail: nativeUi(($) => $['native-clear-chat-detail']),
      buttons: [nativeUi(($) => $['native-cancel']), nativeUi(($) => $['native-clear-chat-history'])],
    });
    if (!approved) return { cancelled: true };
    if (live.clearingChat) return { error: '正在清理，请稍候。' };
    live.clearingChat = true;
    const qqPaused = live.companion.qq?.paused;
    if (live.companion.qq) live.companion.qq.paused = true;
    live.chatEpoch++;
    live.chatController?.abort();
    live.sceneSession?.invalidate();
    live.desktopSession?.invalidate();
    live.companion.cancel('proactive');
    replyInteraction.clear();
    try {
      live.companion.clearPendingChat();
      modelLogs.clear();
      if (modelLogs.error) throw Error(modelLogs.error);
      ensureSessionStore().clearAllMessages();
      live.state.history = [];
      live.chatSession = [];
      live.chatPending = null;
      live.chatRevision++;
      live.chatClearRevision++;
      if (live.lastSpeech?.source === 'chat') {
        live.pet?.webContents.send('speech:page', { ...live.lastSpeech, phase: 'complete', page: 0, offset: 0 });
        live.lastSpeech = null;
        live.speechWanted = false;
        live.speechHovered = false;
      }
      S.save(stateFile, { ...live.state, history: undefined });
      live.saveError = '';
      broadcast();
      const result = await live.journal.clearKind('chat');
      await scrubBackups(stateFile, live.companion.store.file);
      if (live.panel && !live.panel.isDestroyed())
        live.panel.webContents.send('journal:update', { revision: live.journal.revision, reset: true });
      return { ok: true, ...result };
    } catch (error) {
      return { error: '清理未全部完成，请检查文件权限和磁盘空间后重试。' + String(error.message).slice(0, 180) };
    } finally {
      live.clearingChat = false;
      if (live.companion.qq) {
        live.companion.qq.paused = qqPaused;
        live.companion.qq.wake();
      }
      broadcast();
    }
  });
}
module.exports = { registerChatCommands };
