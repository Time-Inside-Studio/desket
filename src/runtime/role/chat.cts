const path = require('node:path');
function createChat({
  dialog,
  clipboard,
  userData,
  manifest,
  backupSettings,
  settingsVersion,
  currentStory,
  lifecycle,
  chatAssist,
  sendChat,
  roleDialogue,
  notify,
  nativeUi,
  broadcast,
  revealPanel,
  roleWindowVisibility,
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
    return lifecycle.platform.openSessions();
  }
  function ensureChatSession() {
    if (live.chatSession === null) {
      const store = ensureSessionStore();
      live.chatSession = store.readMessages();
    }
    return live.chatSession;
  }
  function recordChatRow(row, sessionId) {
    const store = ensureSessionStore();
    const targetId = sessionId || store.active().id;
    const visible = targetId === store.active().id ? ensureChatSession() : null;
    try {
      store.append(targetId, [row]);
    } catch {
      notify('聊天记录写入失败，请检查磁盘空间和资料目录权限。');
      return;
    }
    visible?.push(row);
    if (targetId === store.active().id) live.state.history = store.historyForContext();
    live.chatRevision++;
    broadcast();
  }
  function resetChatContext() {
    ensureSessionStore().resetContext();
    live.state.history = [];
  }
  function registerSessions(handle, windowSender) {
    const files = require('./platform/chat-files.cjs').createChatFiles({
      dialog, clipboard, userData, manifest, store: ensureSessionStore, text: nativeUi,
      revision: () => live.chatRevision,
      backup: require('./platform/role-backup.cjs').createRoleBackup(backupSettings,manifest,settingsVersion,ensureSessionStore),
      restored: () => {
        live.chatPlayback?.unsent?.clear();
        live.chatSession = ensureSessionStore().readMessages();
        live.state.history = ensureSessionStore().historyForContext();
        live.chatRevision++;
        live.chatClearRevision++;
        broadcast();
      },
      changed: () => { live.chatRevision++; broadcast(); },
    });
    handle('session:files', (event, input) => {
      if (!windowSender() || event.sender !== windowSender()) throw Error('无效窗口');
      const owner = event.sender === sender ? event.parent : live.longChat;
      const valid = () => !live.quitting && !live.clearingChat && event.sender === windowSender() &&
        owner && !owner.isDestroyed() && (!event.current || event.current());
      return files(owner, input, valid);
    });
    require('./platform/chat-commands.cjs').registerChatCommands({
      currentStory,
      handle,
      store: ensureSessionStore,
      readRows: ensureChatSession,
      revision: () => live.chatRevision,
      windowSender,
      cancelPending: () => {
        live.chatPlayback?.unsent?.clear();
        live.chatPlayback?.submission?.controller.abort();
        live.chatPlayback?.controller?.abort();
        live.chatEpoch++;
        live.chatController?.abort();
      },
      clearSessionMemories(id, removeSaved) {
        const messages = ensureSessionStore().readMessages(id, { limit: 0 });
        live.companion.clearSessionMemories(id, messages.map(row => row.id), removeSaved);
      },
      setRows: (rows) => {
        live.chatSession = rows;
      },
      setHistory: (history) => {
        live.state.history = history;
      },
      advanceRevision: () => ++live.chatRevision,
      broadcast,
      onContextChanged: id => live.companion?.proactiveService()?.discardReply(live.companion, id),
      onSessionUsed(id) {
        live.companion?.noteSessionUsed(id);
        live.companion?.proactiveService()?.markVisible(live.companion, id);
      },
      activeSession: () => live.companion?.activeSessionId() || null,
      activeSessionMode: () => live.companion?.store.data.proactive?.activeSession?.mode || 'last-used',
      setActiveSession: (id, mode) => live.companion?.setActiveSession(id, mode),
      botSession: () => live.companion?.store?.data.qq?.enabled ? live.companion.botSession() : undefined,
      setBotSession: (id, mode) => live.companion.setBotSession(id, mode),
    });
  }

  const sessionHandlers = new Map();
  const sender = {};
  registerSessions((name, handler) => sessionHandlers.set(name, handler), () => sender);
  function chatState() {
    const { model, baseUrl } = live.state.ai;
    const { memoryEnabled, memoryOwner, memoryNotice, memoryOnline } = live.companion.summary();
    return {
      ai: { model, baseUrl }, companion: { memoryEnabled, memoryOwner, memoryNotice, memoryOnline }, dialogueEnabled: roleDialogue.enabled,
      busy: !!live.chatController || !!live.chatPlayback?.submission, chatPending: live.chatPending, chatRevision: live.chatRevision,
      chatClearRevision: live.chatClearRevision,
      showChatDebugInfo: live.showChatDebugInfo,
    };
  }
  const inbox = {
    clearSessionMemories: (id, ids, removeSaved) => live.companion?.clearSessionMemories(id, ids, removeSaved),
    sessionId: () => !live.quitting && ensureSessionStore().active().id,
    subscribe(listener) {
      live.chatListener = () => listener(chatState());
      return () => { live.chatListener = null; };
    },
    async command(name, input, parent, current) {
      if (live.quitting || live.clearingChat) throw Error('角色正在停止或清理记录');
      const session = sessionHandlers.get(name);
      if (session) return session({ sender, parent, current }, input);
      switch (name) {
        case 'state:get': return chatState();
        case 'chat:send': return sendChat(input, { textOnly: true });
        case 'chat:cancel':
          live.chatPlayback?.unsent?.clear();
          live.chatPlayback?.submission?.controller.abort();
          live.chatPlayback?.controller?.abort();
          if (live.activeChatChannel === 'desktop') live.chatController?.abort();
          return;
        case 'chat-assist': return chatAssist.run(input);
        case 'view':
        case 'memory:settings':
        case 'memory:undo': return live.companion.command(name, input);
        case 'memory:remember':
          if (!ensureChatSession().some(row => !row.storyKey && row.role === 'user' && row.id === input?.sourceId && row.text === input?.text))
            throw Error('仅可记住所选用户消息。');
          return live.companion.command(name, input);
        default: throw Error('聊天操作不可用');
      }
    },
  };

  const chatRelease = require('./platform/window-release.cjs').createWindowRelease();
  let loadingChat, wantedChat;
  function showChat(w) {
    const wanted = () => !live.quitting && live.longChat === w && wantedChat === w;
    if (wanted() && !w.isDestroyed()) revealPanel(w, wanted);
  }
  function openLongChat() {
    if (live.quitting) return;
    chatRelease.cancel();
    ensureChatSession();
    if (live.longChat && !live.longChat.isDestroyed()) {
      wantedChat = live.longChat;
      if (loadingChat !== wantedChat) showChat(wantedChat);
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
    loadingChat = wantedChat = w;
    secureWindow(w);
    applyWindowAppearance(w, appearance);
    w.on('close', (e) => {
      if (!live.quitting) {
        e.preventDefault();
        if (wantedChat === w) wantedChat = null;
        roleWindowVisibility.forget(w);
        void chatRelease.hide(w);
      }
    });
    w.on('closed', () => {
      if (loadingChat === w) loadingChat = null;
      if (wantedChat === w) wantedChat = null;
      if (live.longChat === w) live.longChat = null;
    });
    w.loadFile(rendererPage('long-chat.html')).then(
      () => {
        if (loadingChat !== w) return;
        loadingChat = null;
        showChat(w);
      },
      () => {
        if (loadingChat !== w || live.quitting || w.isDestroyed()) return;
        const report = wantedChat === w && !roleWindowVisibility.active();
        loadingChat = wantedChat = null;
        live.longChat = null;
        w.destroy();
        if (report) notify(nativeUi(($) => $['native-chat-open-failed']));
      },
    );
  }

  return { ensureChatSession, ensureSessionStore, recordChatRow, resetChatContext, openLongChat, registerSessions, inbox };
}
module.exports = { createChat };
