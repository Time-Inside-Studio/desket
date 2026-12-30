async function connectServices({
  Companion,
  inbox,
  platformSettings,
  characterPack,
  roleDialogue,
  platformPlugins,
  S,
  roleInteraction,
  replyInteraction,
  backgroundReply,
  deliverProactive,
  Mood,
  characterState,
  logger,
  touchSubstates,
  expressionNames,
  dataDir,
  globalDir,
  safeStorage,
  broadcast,
  publishPresentation,
  deliverReminder,
  packageService,
  profileBinding,
  hydrateManagedConfig,
  settingsVersion,
  roleCare,
  Daily,
  refreshHome,
  scheduleTouchLibrary,
  owned,
  applyManagedConfig,
  openPanel,
  sendBotMedia,
  appearanceTasks,
  lifecycle,
  BotRuntime,
  systemLog,
  selection,
  sendChat,
  roleRoutes,
  recordQQJournal,
  live,
}) {
  const botStatus = () => {
    const config = live.managedConfig?.connections.qq;
    const bot = live.companion?.qq;
    if (config?.connectionId && bot) return { connectionId: config.connectionId, state: bot.workingState(config.enabled) };
  };
  let lastBotState;
  live.companion = new Companion({
    memoryEngine: platformSettings?.memoryEngine(),
    memorySession: () => lifecycle.platform.openSessions().active(),
    memorySources: () => new Map(lifecycle.platform.openSessions().list().sessions.map(row => [row.id, row.title])),
    readMemorySources: (refs) => {
      const store = lifecycle.platform.openSessions();
      const grouped = new Map();
      for (const ref of refs) {
        const sid = ref.origin.sessionId;
        if (!grouped.has(sid)) grouped.set(sid, []);
        grouped.get(sid).push(ref.id);
      }
      const sessions = {};
      const rowsBySession = {};
      for (const [sid, ids] of grouped) {
        const row = store.sessionRow?.(sid);
        const info = store.sessionInfo(sid);
        sessions[sid] = info && row ? { ...info, contextAfter: row.context_after } : info;
        rowsBySession[sid] = store.readMessagesByIds(sid, ids);
      }
      return { sessions, rowsBySession };
    },
    roleId: characterPack.manifest.characterId,
    getDialogue: () => roleDialogue,
    getProactive: platformPlugins ? () => platformPlugins.get('character.proactive', 'proactive') : undefined,
    proactiveModelReady: () => roleDialogue.enabled && !!live.state.ai.baseUrl && !!live.state.ai.model,
    proactiveBlocked: (channel, replySession) =>
      channel === 'qq' && !live.companion?.qq?.adapter.capabilities.proactive
        ? '当前机器人仅处理消息回复'
        : live.quitting ||
            live.suspended ||
            live.state.settings.focusMode ||
            S.sleeping(live.state) ||
            roleInteraction.bathSession ||
            replyInteraction.exclusive()
          ? '角色正在休息或互动'
          : live.chatController || live.speechWanted || live.composerWanted
            ? '正在聊天或播放'
            : replySession && replySession === lifecycle.platform.openSessions().active().id &&
              (live.textOnly || live.sceneWindow?.isVisible() || live.longChat?.isVisible())
              ? ''
            : channel === 'desktop' &&
                (!live.pet?.isVisible() ||
                  [live.panel, live.sceneWindow, live.mini, live.longChat].some(
                    (w) => w && !w.isDestroyed() && w.isVisible(),
                  ))
              ? '桌面窗口隐藏或正在操作界面'
              : '',
    proactiveGenerate: (signal, config, sessionId, prompt = require('./core-proactive-runtime.cjs').instruction) =>
      backgroundReply(
        prompt,
        signal,
        { proactive: true, sessionId, maxOutputTokens: config.maxOutputTokens },
      ),
    deliverProactive,
    getMemory: platformPlugins ? () => platformPlugins.get('character.memory', 'memory') : undefined,
    getReminders: platformPlugins ? () => platformPlugins.get('character.reminders', 'reminders') : undefined,
    mood: Mood,
    characterState,
    logger,
    substates: touchSubstates,
    expressionLabels: () => expressionNames().data,
    root: dataDir,
    secretRoot: globalDir,
    safe: safeStorage,
    reply: backgroundReply,
    onChange: () => {
      if (live.quitting) return;
      if (live.pet || live.chatListener) broadcast();
      const state = botStatus()?.state;
      if (state !== lastBotState) {
        lastBotState = state;
        platformSettings?.botChanged?.();
      }
    },
    onPresentation: publishPresentation,
    available: () =>
      !live.quitting &&
      !live.suspended &&
      !live.state.settings.focusMode &&
      !S.sleeping(live.state) &&
      !live.chatController,
    deliver: deliverReminder,
    database: packageService?.database,
    profile: profileBinding?.binding.profile,
  });

  if (platformSettings) {
    live.showChatDebugInfo = require('./platform/general-settings.cjs').read(platformSettings).showChatDebugInfo;
    live.companion.noteSessionUsed(lifecycle.platform.openSessions().active().id);
    hydrateManagedConfig(live.managedConfig);
    live.companion.secrets.get = (role) =>
      live.managedConfig.connections[['qq-events', 'qq-official-secret'].includes(role) ? 'qq' : role]?.[
        role === 'qq-events' ? 'eventSecret' : 'key'
      ] || '';
    const registration = {
      inbox,
      textOnly: live.textOnly,
      characterId: characterPack.manifest.characterId,
      version: settingsVersion,
      chatJournal: live.journal,
      pocketState: () => live.state,
      careRules: S,
      refreshCare: broadcast,
      pocketStore: () => live.companion.store,
      botStatus,
      botEnabled: () => !!live.companion.store.data.qq.enabled,
      cancelMemory: () => live.companion.cancel('memory', 'mutation'),
      refreshMemories: () => {
        live.companion.lastMemoryId = undefined;
        live.companion.memoryEngine?.sync(live.companion.roleId, live.companion.store);
        broadcast();
      },
      handlesCare: () => !live.textOnly && !!(live.companion.proactiveService() && live.companion.store.data.proactiveConfig.messagingEnabled &&
        live.companion.store.data.proactiveConfig.careEnabled &&
        live.companion.proactiveModelReady() && !live.quitting && !live.suspended),
      checkChatWrite() {
        if (live.quitting || live.chatController || live.clearingChat) throw Error('电脑正在处理对话，请稍后同步');
      },
      refreshChat(id, appended) {
        const store = lifecycle.platform.openSessions();
        if (id === store.active().id) {
          live.chatPlayback?.controller?.abort();
          live.chatSession = store.readMessages();
          live.state.history = store.historyForContext();
        }
        if (id === live.companion.activeSessionId()) {
          live.companion.proactiveService()?.noteSyncedUser(live.companion, appended);
        }
        live.chatRevision++;
        broadcast();
      },
      care: () => roleCare.status(live.state, Daily.cooldowns),
      pluginsChanged: (id) => {
        roleCare.refresh();
        if (id === 'business.care') roleDialogue.invalidate();
        roleDialogue.refresh();
        refreshHome();
        if (!live.textOnly && id === 'business.care') scheduleTouchLibrary();
        broadcast();
      },
      config: () => live.lastAppliedConfig,
      run: (fn) => owned.run(fn),
      apply: applyManagedConfig,
      open: openPanel,
      validate: () => {
        if (replyInteraction.exclusive()) throw Error('当前互动或剧情进行中，请结束后再保存运行设置');
      },
      proactive: (input) =>
        live.companion.command('proactive:preview', {
          ...input,
          proactiveOwner: live.companion.summary().proactiveOwner,
        }),
      qq: async (command, input) => {
        if (command === 'bot:media') return sendBotMedia();
        const result = await live.companion.qq.command(command, input);
        if (command === 'qq:bind') {
          platformSettings.runtimeQQ(characterPack.manifest.characterId, settingsVersion, live.companion.store.data.qq);
          live.managedConfig = platformSettings.resolve(characterPack.manifest.characterId, settingsVersion);
          if (live.lastAppliedConfig) {
            live.lastAppliedConfig.connections.qq = live.managedConfig.connections.qq;
            live.lastAppliedConfig.qq = live.managedConfig.qq;
          }
          platformSettings.botChanged?.();
        }
        return result;
      },
    };
    const sharedChat = {
      read: () => ({
        busy: !!(
          live.chatController ||
          live.composerWanted ||
          roleInteraction.bathSession ||
          replyInteraction.exclusive() ||
          appearanceTasks.size
        ),
        snapshot: { settings: { spoilers: !!live.state.settings.spoilers }, story: structuredClone(live.state.story) },
      }),
      memory: (fn) =>
        owned.run(() => {
          if (live.quitting) throw Error('角色正在停止');
          return live.companion.change(fn);
        }),
      memoryView: () => live.companion.store.data,
      windows: () => ({ pet: live.pet, speechWindow: live.speechWindow }),
      presentation: (update) => publishPresentation(update),
    };
    const instanceId = lifecycle.context.instance.instanceId;
    const unregister = platformSettings.registerLive(instanceId, {
      ...registration,
      sharedChat,
      instanceId,
      invalidate: () => roleDialogue.invalidate(),
      setChatDebugInfo(enabled: boolean) {
        if (live.showChatDebugInfo === enabled) return;
        live.showChatDebugInfo = enabled;
        if (live.longChat || live.chatListener) broadcast();
      },
    });
    owned?.own(unregister);
  }
  live.companion.qq = new BotRuntime(live.companion, {
    diagnostics: systemLog,
    diagnosticScope: {
      instanceId: lifecycle?.context.instance.instanceId,
      profileId: lifecycle?.context.profile.profileId,
      characterId: selection?.characterId,
      packageVersion: selection?.version,
    },
    chat: sendChat,
    claimConnection: (q) => {
      if (q.adapter === 'qq-official') platformSettings?.releaseScanGateway?.(q.appId);
      return roleRoutes?.connection(
        q.adapter === 'qq-official' ? 'qq-official:' + q.appId : 'qq:' + q.baseUrl + '|' + q.self + '|' + q.eventPort,
      ) || (() => {});
    },
    canSend: () => !live.quitting && !live.suspended && !live.state.settings.focusMode && (live.textOnly || !S.sleeping(live.state)),
    available: () =>
      !live.quitting &&
      !live.suspended &&
      !live.state.settings.focusMode &&
      (live.textOnly || !S.sleeping(live.state)) &&
      !live.chatController,
    onStop: () => {
      if (live.activeChatChannel === 'qq') live.chatController?.abort();
    },
    onJournal: recordQQJournal,
    canGenerate: () => !!live.state.ai.baseUrl && !!live.state.ai.model,
    generate: (signal) =>
      backgroundReply(
        '这是一次获准的 QQ 主动关心候选。参考最近六轮，若没有合适内容、刚关心过或不应打扰，只返回 [SKIP]。否则仅输出一句自然、不催促用户的当前角色对白。不要假装知道用户尚未表达的经历。',
        signal,
        { proactive: true },
      ),
  });
  await live.companion.qq.start();
}
module.exports = { connectServices };
