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
  const clearChatDelivery = () => { live.chatPlayback?.unsent?.clear(); live.chatPlayback?.submission?.controller.abort(); live.chatPlayback?.controller?.abort(); };
  handle('chat:send', (event, text) => {
    if (event.sender !== live.sceneWindow?.webContents) return sendChat(text);
    const catalog = sceneCatalog();
    const backdrop = live.sceneRestore?.backdrop || catalog.forLocation(live.sceneContext?.scene);
    const key = backdrop?.id || 'location:' + live.sceneContext?.scene;
    const actor = characterPack.manifest.characterId;
    const { sceneLayout, availableSceneMarks, sceneryLayerIds } = require('./scene-positions.cjs');
    const layout = sceneLayout(dataDir, key, [actor, ...sceneryLayerIds]);
    const layer = layout.layers[actor];
    const marks = availableSceneMarks(layout, actor);
    const fixed = layer?.locked || layer?.hidden || layout.locks.position || layout.locks.scale || layer?.locks.position || layer?.locks.scale;
    const actions = fixed ? [] : backdrop?.context?.actions ?? require('./dialogue-plan.cjs').sceneActions;
    const exits = catalog.exits(backdrop);
    const choices = exits.map(exit => exit.sceneId);
    const saved = live.sceneRestore?.position;
    const current = saved?.sceneKey === key ? saved : layer?.transform ?? { position: [0, 0], scale: 1 };
    const scene = {
      ...live.sceneContext, ...current, key, marks, choices, actions,
      backdrop: { name: backdrop?.name ?? live.sceneContext?.scene, opening: backdrop?.opening ?? '',
        context: { ...backdrop?.context, actions, exits } },
    };
    return sendChat(text, { scene, sceneWindow: live.sceneWindow });
  });
  listen('chat:cancel', () => {
    if (replyInteraction.exclusive()) return;
    clearChatDelivery();
    live.chatController?.abort();
    replyInteraction.clear();
    live.sceneSession?.invalidate();
    live.desktopSession?.invalidate();
    broadcast();
  });
  handle('chat:clear', () => {
    clearChatDelivery();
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
    clearChatDelivery();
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
