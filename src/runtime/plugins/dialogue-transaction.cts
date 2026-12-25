const { admitDialogue, runDialogue, dialogueConfig, backgroundContext } = require('../dialogue-engine.cjs');
const { effective } = require('../role-context.cjs');
const { createAppearanceTurn } = require('../core-appearance-turn.cjs');

const { ConversationIndex, contextLimits } = require('../dialogue-context.cjs');
const archives = new WeakMap();
function archiveFor(role, session) {
  if (!role.sessionStore?.historyForContext || session.storyKey || session.memoryPolicy === 'isolated') return;
  let index = archives.get(role);
  if (!index) { index = new ConversationIndex(); archives.set(role, index); }
  index.update(session.id, role.sessionStore.historyForContext(session.id, contextLimits.archive));
  return index.snapshot();
}

function aiConfig(role, text = '', extra = {}) {
  const payload = { personal: role.worldbook.snapshot(), collection: role.collectionWorldbook || null };
  return dialogueConfig({
    ai: role.state.ai, character: role.state.character, profile: role.characterProfile,
    connection: role.managedConfig?.connections.chat, session: role.sessionStore?.active?.(),
    scene: effective(role.state, role.activeAppearance(), role.platform.now()).scene,
    memories: role.companion?.prepareMemories ? [] : role.companion?.memories(text, role.sessionStore?.active?.()) || [],
    books: role.platformPlugins ? role.platformPlugins.context('core.worldbook', payload) : payload,
  }, extra);
}

function appearancePorts(role, session) {
  if (!session) return null;
  return createAppearanceTurn(session, {
    active: () => session === role.activeAppearance(),
    edits: () => role.appearanceSnapshot().appearanceEdits,
    currentPose: () => role.currentPose(),
    settings: role.state.settings,
    pendingId: () => role.chatPending.id,
    identity() {
      const series = role.seriesIdentity;
      return series ? { characterName: role.characterPack.manifest.name, otherNames: series.relations.map(relation => relation.name) } : {};
    },
    preflight: (events, signal) => role.appearanceTask(session.surface === 'scene' ? role.sceneWindow : role.pet, 'preload', { events }, signal),
    deliverable: delivery => role.resolveDelivery(delivery, role.sceneWindow) !== 'none',
  });
}

type ChatOptions = {
  textOnly?: boolean; channel?: string; id?: string; time?: number; externalShared?: boolean;
  sceneWindow?: unknown; scene?: { scene?: string; text?: string; key?: string; backdrop?: unknown; marks?: string[] };
  media?: unknown[]; semantic?: boolean; omitted?: number;
};

async function sendChat(role, value, options: ChatOptions = {}, ownedSignal) {
  const external = options.channel === 'qq', channel = external ? 'qq' : 'desktop';
  const exclusive = role.replyInteraction.exclusive();
  if (!exclusive && !role.clearingChat) role.lastInteraction = role.platform.now();
  const admitted = admitDialogue(value, { exclusive, name: role.characterPack.manifest.name, clearing: role.clearingChat,
    busy: !!role.chatController, external });
  if (admitted.error) return admitted;
  const active = external || options.sceneWindow ? null : role.sessionStore?.active();
  if (active) {
    try { role.checkPocketTurn?.(active.id); } catch (error) { return { error: error.message }; }
  }
  let story;
  if (active?.storyKey) {
    try {
      const timeline = role.currentStory();
      const choice = timeline?.choices.find(item => item.key === active.storyKey);
      if (!choice) throw Error('story-unavailable');
      story = {
        position: { storyKey: choice.key, storyLabel: choice.label },
        context: timeline.resolve(choice.id, admitted.input.text).context,
        history: role.sessionStore.historyForContext(active.id, 12, choice.key),
      };
    } catch {
      return { error: '当前剧情节点不可用，请重新选择原作时间线或日常陪伴。' };
    }
  }
  try { role.companion.noteUser(); } catch {}
  const session = external || options.textOnly ? null : options.sceneWindow && options.sceneWindow === role.sceneWindow
    ? role.sceneSession : !role.sceneWindow ? role.ensureDesktopAppearance() : null;
  const appearance = appearancePorts(role, session);
  const delivery = role.chatDelivery(channel, options.sceneWindow || null);
  if (!options.textOnly && role.S.sleeping(role.state)) role.doAction('sitChat');
  if (!external) role.replyInteraction.clear();
  role.ensureChatSession();
  const controller = new AbortController(), epoch = role.chatEpoch;
  role.chatController = controller;
  role.activeChatChannel = channel;
  const signal = ownedSignal ? AbortSignal.any([ownedSignal, controller.signal]) : controller.signal;
  const appendVisible = (user, assistant) => { role.chatSession.push(user, assistant); role.chatRevision++; };
  const input = admitted.input.structured ? { dialogue: admitted.input.dialogue, action: admitted.input.action } : null;
  const connection = role.managedConfig?.connections.chat;
  const routing = !external && connection?.frontendRouting ? { frontendRouting: connection.frontendRouting } : {};
  const requestKey = role.key;
  const store = role.companion.store;
  const initialRevision = role.chatRevision;
  const initialService = role.state.ai?.baseUrl;
  const initialModel = role.state.ai?.model;
  let memoryRevision;
  function current() {
    if (signal.aborted || role.chatEpoch !== epoch || (memoryRevision !== undefined && store?.revision !== memoryRevision)) return false;
    if (!active) return true;
    if (initialRevision !== role.chatRevision || initialService !== role.state.ai?.baseUrl || initialModel !== role.state.ai?.model) return false;
    const source = role.sessionStore.active();
    return source.id === active.id && source.storyKey === active.storyKey && source.memoryPolicy === active.memoryPolicy &&
      source.timelineOrder === active.timelineOrder && source.timelineId === active.timelineId;
  }
  let finishTurn, committed;
  try {
    if (active) {
      try { finishTurn = await role.reservePocketTurn?.(active.id); }
      catch (error) { return { error: error.message }; }
    }
    return await runDialogue(admitted.input, {
      story: story?.position,
      channel, id: options.id, time: options.time, externalShared: external && options.externalShared === true,
      hasMedia: !!options.media?.length, scene: options.scene, canonVersion: role.Canon.VERSION,
    }, {
      now: role.platform.now, newId: role.platform.newId, signal, current: () => epoch === role.chatEpoch,
      sessions: () => role.sessionStore, history: () => story?.history ?? role.state.history,
      pending(value) { role.chatPending = value; if (value) role.broadcast(); },
      config: ({ text }) => story ? dialogueConfig({
        ai: role.state.ai, character: {}, profile: null, connection,
        scene: 'home', memories: [],
      }, { ...routing, storyContext: story.context, memoryPolicy: 'isolated', currentInput: input }) : aiConfig(role, text, {
        ...routing, allowSearch: !!active && !options.media?.length && !input,
        scene: session?.location || options.scene?.scene || role.sceneStats().sceneLocation, sceneDialogue: options.scene?.text,
        scenarioBackdrop: options.scene?.backdrop, sceneMarks: options.scene?.marks, ...(input ? { currentInput: input } : {}),
      }),
      localMemory: active && !external ? (user, source) => role.companion.localMemory?.(user, source,
        role.chatSession.findLast(row => row.role === 'user')?.id) : undefined,
      archive: source => active && !story ? archiveFor(role, source) : undefined,
      prepareMemories: role.companion.prepareMemories?.bind(role.companion),
      prepareMedia: external ? (text, config, signal) => role.QQMedia.prepareMessage({ text, media: options.media,
        semantic: options.semantic, omitted: options.omitted }, config, { signal, normalize: require('../qq-image.cjs').normalize }) : undefined,
      validateModel: config => role.AI.endpoint(config.baseUrl),
      generate({ config, history, prepared, signal, onStage, onDelta, onAttempt, onResult }) {
        const stats = { ...effective(role.state, session || role.activeAppearance(), role.platform.now()).stats, careEnabled: role.careEnabled };
        const text = prepared.text.trim();
        return role.companion.generateTurn({ config, history, text, stats, hasImages: !!prepared.images.length, signal, onStage,
          ...(input ? { currentInput: input } : {}), ...appearance?.prepare(input, prepared.text) },
        ({ signal, turnPlan, appearancePlan, inlinePresentation, inlineAppearanceContext, onHead }) => role.AI.replyTurn({
          config: { ...config, appearancePlan, inlinePresentation: inlinePresentation === true, inlineAppearanceContext },
          current,
          searchMemory: active && role.companion.memories && store?.data?.useMemories !== false ? query => {
            if (store?.data?.useMemories === false) return [];
            memoryRevision = store?.revision;
            return role.companion.memories(query,active).map(item=>item.text);
          } : undefined,
          key: requestKey, history, text, images: prepared.images, attachmentNotice: prepared.notice, stats, signal,
          usageFeature: external ? 'qq' : options.sceneWindow ? 'scene' : 'chat',
          timeoutMs: config.timeoutMs, turnPlan, onHead, onDelta, onAttempt, onResult,
        }));
      },
      validatePresentation: (text, presentation) => role.Presentation.validate(text, presentation),
      localPresentation: (reply, text, history) => role.Mood.localPresentation(reply, { text, history, stats: { ...role.state, careEnabled: role.careEnabled } }),
      publish(user, assistant, history, event) {
        committed = [user, assistant];
        if (history) role.state.history = history;
        if (active && history && !story) setImmediate(() => {
          if (signal.aborted || role.chatEpoch !== epoch || role.chatController) return;
          try {
            const source = role.sessionStore?.active();
            if (source?.id === active.id) archiveFor(role,source);
          } catch { archives.delete(role); } // A closed store has no live index.
        });
        appendVisible(user, assistant);
        appearance?.publish(assistant, event.appearance, delivery);
        role.writeJournal({ ...user, kind: 'chat', context: role.journalContext({ channel }) });
        if (options.textOnly) {
          role.writeJournal({ ...assistant, kind: 'chat', context: role.journalContext({ channel, source: 'chat' }) });
          return;
        }
        role.speak({ ...assistant, ...(event.sceneMark ? { sceneMark: event.sceneMark } : {}), moodDiagnostic: event.diagnostic,
          animation: 'talk', source: 'chat', channel, canon: event.canon, sourceIds: event.canon?.sourceIds || [] }, delivery);
      },
      remember(user, assistant, plan, extract, source) {
        role.companion.commitMood(plan);
        const origin = require('../core-memory-runtime.cjs').origin(source);
        role.companion.afterChat({ ...user, origin }, assistant, user.text, extract, false);
      },
      memoryFailed: () => role.notify('对话已完成，但记忆保存失败；请检查磁盘空间。'),
      interrupted: appendVisible, discard: () => session?.pending.clear(),
      fallback: canon => !options.textOnly && role.speak({ text: role.Canon.fallbackText, kind: 'adaptation', source: 'local-fallback', channel, canon }, delivery),
    });
  } finally {
    if (finishTurn) await finishTurn(committed);
    role.chatController = null;
    role.activeChatChannel = null;
    role.chatPending = null;
    role.broadcast();
    if (!role.smoke) role.companion.qq?.wake();
  }
}

async function backgroundReply(role, text, signal, { proactive = false, maxOutputTokens = undefined } = {}) {
  if (!role.roleDialogue.enabled) throw Error('角色对话插件已停用');
  if (role.clearingChat || role.chatController || !role.state.ai.baseUrl || !role.state.ai.model) throw Error('聊天正在进行、正在清理记录或尚未配置对话模型');
  const controller = new AbortController();
  if (!proactive) role.chatController = controller;
  role.broadcast();
  const run = proactive ? execute => execute() : execute => role.companion.job('dialogue', execute);
  try {
    return await run(async () => {
      const { query, history, extra } = backgroundContext(text, role.state.history, proactive, maxOutputTokens);
      const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      const config = aiConfig(role, query, extra);
      config.memories = await role.companion.prepareMemories(query, combined, role.sessionStore?.active?.());
      return role.AI.reply({ config, key: role.key, history, text, ...(maxOutputTokens === undefined ? {} : { maxTokens: maxOutputTokens }),
        usageFeature: proactive ? 'care' : 'background',
        stats: { ...effective(role.state, role.activeAppearance(), role.platform.now()).stats, careEnabled: role.careEnabled },
        timeoutMs: role.managedConfig?.connections.chat.timeoutMs, signal: combined });
    });
  } finally {
    if (role.chatController === controller) role.chatController = null;
    role.broadcast();
    if (!role.smoke) role.companion.qq?.wake();
  }
}

module.exports = { sendChat, aiConfig, backgroundReply };
