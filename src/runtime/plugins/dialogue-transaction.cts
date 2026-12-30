const { admitDialogue, runDialogue, dialogueConfig, backgroundContext } = require('../dialogue-engine.cjs');
const { effective } = require('../role-context.cjs');
const { createAppearanceTurn } = require('../core-appearance-turn.cjs');

const { ConversationIndex, contextLimits } = require('../dialogue-context.cjs');
const archives = new WeakMap();
function archiveFor(role, session, history) {
  if (!role.sessionStore?.historyForContext || session.storyKey || session.memoryPolicy === 'isolated') return;
  let index = archives.get(role);
  if (!index) { index = new ConversationIndex(); archives.set(role, index); }
  index.update(session.id, history);
  return index.snapshot();
}

async function dailyContext(role, session, signal, proactive = false, clockOnly = false) {
  const data = role.companion.store?.data;
  const settings = data?.proactiveConfig?.reality;
  if (!settings?.enabled || !session || session.storyKey || (proactive && (!settings.care || data.proactiveConfig.channel !== 'desktop'))) return;
  const snapshot = await role.reality.snapshot(settings, signal, clockOnly);
  return require('../reality-context.cjs').prepare(snapshot, role.platform.now(), role.companion.store.data.events);
}

function aiConfig(role, text = '', extra = {}, session = role.sessionStore?.active?.()) {
  const payload = { personal: role.worldbook.snapshot(), collection: role.collectionWorldbook || null };
  return dialogueConfig({
    ai: role.state.ai, character: role.state.character, profile: role.characterProfile,
    connection: role.managedConfig?.connections.chat, session,
    scene: effective(role.state, role.activeAppearance(), role.platform.now()).scene,
    memories: role.companion?.prepareMemories ? [] : role.companion?.memories(text, session) || [],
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

const { outgoingMessage, pendingMessage, imTiming, deliveryWait, replySpeed, collectDelay, replyDelay, UnsentReply } = require('../im-chat.cjs');
type ChatOptions = {
  im?: boolean; accepted?: any; draftScope?: string; speed?: string; captureSubmission?: any;
  textOnly?: boolean; channel?: string; id?: string; time?: number; externalShared?: boolean; sessionId?: string | null;
  sceneWindow?: { isDestroyed(): boolean }; scene?: { scene?: string; text?: string; key?: string; sceneKey?: string; mark?: string; position?: [number, number]; scale?: number; backdrop?: unknown; marks?: string[]; choices?: string[]; actions?: string[] };
  media?: unknown[]; semantic?: boolean; omitted?: number;
};

function captureEligibility(role, session, options, story) {
  if (!session || story || options.externalShared || options.channel === 'qq' || options.media?.length || session.memoryPolicy === 'isolated') return null;
  const memory = role.companion?.memoryService?.();
  const data = role.companion?.store?.data;
  if (!memory || !data || data.automaticMemory !== true) return null;
  const target = role.companion.memoryTarget?.();
  const memoryRules = require('../core-memory-runtime.cjs');
  if (!target || !memoryRules.onlineAllowed(data, target)) return null;
  return {
    owner: memory.owner,
    target,
    contextAllowed: memoryRules.contextAllowed(data, target),
    sessionId: session.id,
    timelineId: session.timelineId,
    timelineOrder: session.timelineOrder,
    startedAt: session.createdAt,
    sceneWindow: Boolean(options.sceneWindow),
    memoryCleared: role.companion.memoryCleared || 0,
  };
}

function chainMatchesMeta(chain, role, eligibility) {
  return chain.owner === eligibility.owner &&
    chain.target === eligibility.target &&
    chain.sessionId === eligibility.sessionId &&
    chain.timelineId === eligibility.timelineId &&
    chain.timelineOrder === eligibility.timelineOrder &&
    chain.startedAt === eligibility.startedAt &&
    chain.sceneWindow === eligibility.sceneWindow &&
    chain.memoryCleared === (role.companion.memoryCleared || 0);
}

function chainMatchesContext(chain, role, draftScope, eligibility) {
  return chainMatchesMeta(chain, role, eligibility) &&
    chain.draftScope === draftScope &&
    chain.chatEpoch === role.chatEpoch;
}

// Timers belong to one role and are cancelled together with the model request.
function wait(ms: number, signal: AbortSignal, yieldToInput = false) {
  if ((!ms && !yieldToInput) || signal.aborted) return Promise.resolve(!signal.aborted);
  return new Promise<boolean>(resolve => {
    const abort = () => { clearTimeout(timer); resolve(false); };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

const { followupDelayMs, followupInstruction } = require('../core-proactive-runtime.cjs');
const defaultMessageGapMs = imTiming.messageGapMs;

function sceneConfig(scene) {
  if (!scene) return {};
  const { key, mark, position, scale, backdrop, marks, choices, actions, pose, outfit, emotion } = scene;
  return {
    sceneDialogue: scene.text, scenarioBackdrop: backdrop, sceneMarks: marks, sceneChoices: choices,
    sceneActions: actions, sceneState: { sceneKey: key, mark, position, scale, pose, outfit, emotion },
  };
}

function canFollowup(role, options, sessionId, revision, signal) {
  return !signal.aborted && !role.quitting && !role.suspended && !role.clearingChat && !role.chatController &&
    role.canFollowup !== false && !role.replyInteraction.current && !role.replyInteraction.exclusive() &&
    role.chatRevision === revision && role.sessionStore?.active().id === sessionId &&
    (!role.companion.activeSessionId || role.companion.activeSessionId() === sessionId) &&
    (options.textOnly || (options.sceneWindow || null) === (role.sceneWindow || null)) &&
    (!options.scene || role.sceneKey === options.scene.key) && !role.companion.jobs?.has('proactive');
}

async function runFollowup(role, options, sessionId, revision, signal, publish) {
  const valid = () => canFollowup(role, options, sessionId, revision, signal);
  const pause = role.waitForFollowup ?? (signal => wait(followupDelayMs, signal));
  if (!valid() || !await pause(signal) || !valid()) return;
  const scene = options.scene && { ...options.scene, ...role.scenePosition };
  const service = role.companion.proactiveService?.();
  await service?.followup(role.companion, {
    signal, sessionId, available: valid,
    generate: (combined, maxOutputTokens) => backgroundReply(role, followupInstruction, combined, { proactive: true, maxOutputTokens, scene }),
    async deliver(id, text, combined) {
      const finish = await role.reservePocketTurn?.(sessionId);
      let committed;
      try {
        if (!valid() || combined.aborted) return { status: 'deferred' };
        const assistant = {
          id, time: role.platform.now(), role: 'assistant', turnId: role.platform.newId(), sequence: 1,
          text, spokenText: text, channel: 'desktop', origin: 'follow-up',
        };
        const receipt = publish(assistant);
        committed = [assistant];
        return { status: receipt?.status === 'deferred' ? 'deferred' : 'presented' };
      } finally { await finish?.(committed); }
    },
  });
}

// Keep the receipt independent of generation. Only the latest accepted row can own a reply.
async function submitMessage(role, value, options: ChatOptions, ownedSignal) {
  const playback = role.chatPlayback ??= {};
  if (role.clearingChat || role.quitting || role.suspended || (role.chatController && role.activeChatChannel !== 'desktop'))
    return { error: '当前会话暂不可用' };
  role.ensureChatSession();
  const session = role.sessionStore.active();
  const story = !options.sceneWindow && session.storyKey ? role.currentStory()?.choices.find(choice => choice.key === session.storyKey) : null;
  if (!options.sceneWindow && session.storyKey && !story) return { error: '当前剧情节点不可用' };
  role.checkPocketTurn?.(session.id);
  const speed = replySpeed(role.replySpeed);
  const draftScope = JSON.stringify([session.id, story?.key, options.scene?.key]);
  const unsent = playback.unsent ??= new UnsentReply();
  const retry = value?.retryId;
  const accepted = retry ? pendingMessage(role.chatSession, retry, story?.key)?.accepted :
    outgoingMessage(value, role.platform, 'desktop', story && { storyKey: story.key, storyLabel: story.label });
  if (!accepted) return { error: '会话已更新' };
  if (!retry) {
    if (!story && !accepted.action && session.memoryPolicy !== 'isolated' && role.companion.memoryService?.() &&
        require('../core-memory-runtime.cjs').memoryIntent(accepted.text)) accepted.localMemory = true;
    role.sessionStore.append(session.id, [accepted], { contextTexts: [story || accepted.localMemory ? null : accepted.text] });
    const previous = playback.submission;
    if (previous?.draft && !previous.controller.signal.aborted && previous.scope === draftScope &&
        role.chatSession.at(-1)?.id === previous.id) {
      unsent.stage(draftScope, previous.id, [{ spokenText: previous.draft }]);
    }
    if (accepted.localMemory) unsent.clear();
    else unsent.accept(draftScope, role.chatSession.at(-1)?.id, accepted.id);
    role.chatSession.push(accepted);
    if (!story && !accepted.localMemory) role.state.history = [...role.state.history, {role:'user',content:accepted.text}].slice(-12);
    role.chatRevision++;
    role.chatChanged?.();
  }
  const previous = playback.submission;
  const eligibility = accepted.localMemory ? null : captureEligibility(role, session, options, story);
  const boundProposal = eligibility?.contextAllowed ? role.companion.getProposalForCapture?.(eligibility) : null;
  const captureEntry = eligibility ? {
    id: accepted.id,
    text: accepted.text,
    time: accepted.time,
    origin: require('../core-memory-runtime.cjs').origin(session),
    ...(boundProposal ? { contextConsent: boundProposal.contextConsent, contextRefs: boundProposal.contextRefs } : {}),
  } : null;
  let capture = null;
  if (retry) {
    const candidate = previous?.id === accepted.id && previous.capture && !previous.capture.delivered && !previous.capture.handedOff
      ? previous.capture
      : playback.retryCapture?.tailId === accepted.id && !playback.retryCapture.delivered && !playback.retryCapture.handedOff
        ? playback.retryCapture
        : null;
    if (candidate && eligibility && chainMatchesContext(candidate, role, draftScope, eligibility)) {
      if (previous?.capture === candidate) { candidate.handedOff = true; previous.capture = null; }
      capture = { ...candidate, entries: candidate.entries.slice(), delivered: false, handedOff: false };
    } else if (previous?.capture) {
      previous.capture.handedOff = true;
      previous.capture = null;
    }
    playback.retryCapture = null;
  } else {
    playback.retryCapture = null;
    if (eligibility && captureEntry) {
      const canInherit = previous?.capture && !previous.capture.delivered && !previous.capture.handedOff &&
        !previous.controller.signal.aborted && chainMatchesContext(previous.capture, role, draftScope, eligibility);
      const inherited = canInherit ? previous.capture.entries : [];
      if (previous?.capture) {
        previous.capture.handedOff = true;
        previous.capture = null;
      }
      capture = {
        ...eligibility,
        draftScope,
        chatEpoch: role.chatEpoch,
        entries: [...inherited, captureEntry],
        tailId: accepted.id,
        delivered: false,
        handedOff: false,
      };
    } else if (previous?.capture) {
      previous.capture.handedOff = true;
      previous.capture = null;
    }
  }
  previous?.controller.abort();
  if (!playback.locked) playback.controller?.abort();
  if (role.activeChatChannel === 'desktop') role.chatController?.abort();
  const controller = new AbortController();
  const signal = ownedSignal ? AbortSignal.any([controller.signal, ownedSignal]) : controller.signal;
  const submission = playback.submission = { controller, task: null, scope: draftScope, id: accepted.id, draft: '', capture, delivered: false };
  const task = async () => {
    await Promise.all([previous?.task?.catch(() => {}), wait(accepted.localMemory ? 0 : collectDelay(speed), signal)]);
    while (!signal.aborted && (playback.locked || role.replyInteraction.exclusive())) await wait(50, signal);
    const latest = pendingMessage(role.chatSession, accepted.id, story?.key);
    if (signal.aborted || role.quitting || role.suspended || role.sessionStore.active().id !== session.id || !latest)
      return { accepted: true, superseded: true };
    const input = latest.input;
    const result = await sendChat(role, input.structured ? input : input.text, { ...options, im:false, accepted, draftScope, speed, captureSubmission: submission }, signal);
    return signal.aborted ? { accepted:true, superseded:true } : { ...result, accepted:true };
  };
  submission.task = task();
  role.broadcast();
  let failed = false;
  try {
    const result = await submission.task;
    failed = !result?.superseded && !!result?.error;
    return result;
  } catch (error) {
    failed = !signal.aborted;
    return signal.aborted ? {accepted:true,superseded:true} : {accepted:true,error:error.message};
  } finally {
    if (failed && submission.capture && !submission.capture.delivered && !submission.capture.handedOff &&
        !signal.aborted && !role.quitting && !role.suspended && !role.clearingChat &&
        role.sessionStore.active().id === session.id &&
        role.chatSession.at(-1)?.id === accepted.id &&
        submission.capture.chatEpoch === role.chatEpoch &&
        submission.capture.memoryCleared === (role.companion.memoryCleared || 0)) {
      playback.retryCapture = submission.capture;
    } else if (submission.capture && playback.retryCapture === submission.capture) {
      playback.retryCapture = null;
    }
    if (playback.submission === submission) { playback.submission = null; role.broadcast(); }
  }
}

async function sendChat(role, value, options: ChatOptions = {}, ownedSignal) {
  if (options.im && options.channel !== 'qq') return submitMessage(role, value, options, ownedSignal);
  const external = options.channel === 'qq', channel = external ? 'qq' : 'desktop';
  const exclusive = role.replyInteraction.exclusive();
  if (!exclusive && !role.clearingChat) role.lastInteraction = role.platform.now();
  const admitted = admitDialogue(value, { exclusive, name: role.characterPack.manifest.name, clearing: role.clearingChat,
    busy: !!role.chatController, external });
  if (admitted.error) return admitted;
  const playback = role.chatPlayback ??= {};
  if (playback.locked && !playback.controller?.signal.aborted) return { error: '请等当前动作完成' };
  playback.controller?.abort();
  const previousEpoch = role.chatEpoch;
  const owner = playback.controller = new AbortController();
  if (playback.done) await playback.done;
  if (role.chatEpoch !== previousEpoch || ownedSignal?.aborted || owner.signal.aborted) return { error: '已取消这次对话' };
  const epoch = ++role.chatEpoch;
  const captureSubmission = options.captureSubmission;
  const activeCapture = captureSubmission && playback.submission === captureSubmission && captureSubmission.capture &&
    !captureSubmission.capture.delivered && !captureSubmission.capture.handedOff
    ? captureSubmission.capture
    : null;
  if (activeCapture) activeCapture.chatEpoch = epoch;
  let frozenCapture = null;
  // Give the dialogue engine a scoped session port without switching the user's open chat.
  const sessions = role.sessionStore;
  const pinned = external && options.sessionId;
  const resolveTarget = () => pinned
    ? sessions?.list().sessions.find(row => row.id === pinned)
    : sessions?.active();
  const target = resolveTarget();
  if (pinned && !target) return { error: 'Bot 会话已删除' };
  const visible = () => !external || target?.id === sessions?.active().id;
  const active = options.sceneWindow || options.externalShared ? null : target;
  if (target) {
    try { role.checkPocketTurn?.(target.id); } catch (error) { return { error: error.message }; }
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
        history: role.sessionStore.historyForContext(active.id, contextLimits.maxRecent, choice.key),
      };
    } catch {
      return { error: '当前剧情节点不可用，请重新选择原作时间线或日常陪伴。' };
    }
  }
  try {
    if (target?.id && !external) role.companion.noteSessionUsed?.(target.id);
    if (external || !target?.id || !role.companion.activeSessionId || role.companion.activeSessionId() === target.id) {
      role.companion.noteUser();
    }
  } catch {}
  const session = external || options.textOnly ? null : options.sceneWindow && options.sceneWindow === role.sceneWindow
    ? role.sceneSession : !role.sceneWindow ? role.ensureDesktopAppearance() : null;
  const appearance = appearancePorts(role, session);
  const delivery = role.chatDelivery(channel, options.sceneWindow || null);
  if (!external && !options.textOnly && role.S.sleeping(role.state)) role.doAction('sitChat');
  if (!external) role.replyInteraction.clear();
  role.ensureChatSession();
  const controller = new AbortController();
  role.chatController = controller;
  role.activeChatChannel = channel;
  const signal = ownedSignal ? AbortSignal.any([ownedSignal, controller.signal]) : controller.signal;
  const appendVisible = (user, assistant) => {
    if (visible()) {
      if (!options.accepted) role.chatSession.push(user);
      role.chatSession.push(assistant);
    }
    role.chatRevision++;
  };
  const input = admitted.input.structured ? { dialogue: admitted.input.dialogue, action: admitted.input.action } : null;
  const connection = role.managedConfig?.connections.chat;
  const routing = !external && connection?.frontendRouting ? { frontendRouting: connection.frontendRouting } : {};
  const requestKey = role.key;
  const store = role.companion.store;
  const initialRevision = role.chatRevision;
  const initialService = role.state.ai?.baseUrl;
  const initialModel = role.state.ai?.model;
  let memoryRevision;
  const realitySettings = JSON.stringify(store?.data?.proactiveConfig?.reality);
  const initialPermissions = store?.data?.useMemories;
  function current() {
    if (active && (initialPermissions !== store?.data?.useMemories ||
        realitySettings !== JSON.stringify(store?.data?.proactiveConfig?.reality))) return false;
    if (signal.aborted || role.chatEpoch !== epoch || (memoryRevision !== undefined && store?.revision !== memoryRevision)) return false;
    if (!active) return true;
    if (initialRevision !== role.chatRevision || initialService !== role.state.ai?.baseUrl || initialModel !== role.state.ai?.model) return false;
    const source = resolveTarget();
    return source?.id === active.id && source.storyKey === active.storyKey && source.memoryPolicy === active.memoryPolicy &&
      source.timelineOrder === active.timelineOrder && source.timelineId === active.timelineId;
  }
  const playbackSignal = AbortSignal.any([signal, owner.signal]);
  function deliveryDelay(beat) {
    if (external) return 0;
    return deliveryWait(options.sceneWindow ? { ...beat, before: [] } : beat);
  }
  let finishTurn, committed, tail, remember, followup;
  const diagnostics = Reflect.get(globalThis, Symbol.for('desket.diagnostics'));
  try {
    if (target) {
      try { finishTurn = await role.reservePocketTurn?.(target.id); }
      catch (error) { return { error: error.message }; }
    }
    if ((target && target.id !== resolveTarget()?.id) || playbackSignal.aborted) return { error: '已取消这次对话' };
    let precomputedLocalMemory;
    if (!external && options.accepted?.localMemory) {
      const currentSession = role.sessionStore?.active();
      const eligible = currentSession && !story && !options.media?.length && !admitted.input.structured && currentSession.memoryPolicy !== 'isolated';
      const lastUserId = role.chatSession.findLast(row => row.role === 'user' && row.id !== options.accepted.id)?.id;
      precomputedLocalMemory = eligible ? role.companion.localMemory?.(options.accepted, currentSession, lastUserId) : undefined;
      if (!precomputedLocalMemory) return { error: '未执行本地记忆操作，请检查记忆服务和会话设置' };
    }
    const rows = story?.history ?? (active && role.sessionStore.historyForContext?.(active.id, contextLimits.archive)) ?? role.state.history;
    const history = options.accepted && !options.accepted.localMemory ? rows.slice(0, -1) : rows;
    const result = await runDialogue(admitted.input, {
      story: story?.position, accepted: options.accepted,
      channel, id: options.id, time: options.time, externalShared: external && options.externalShared === true,
      hasMedia: !!options.media?.length, scene: options.scene, canonVersion: role.Canon.VERSION,
    }, {
      now: role.platform.now, newId: role.platform.newId, signal, diagnostics, current: () => epoch === role.chatEpoch && (!pinned || !!resolveTarget()),
      sessions: () => pinned ? { active: resolveTarget, append: sessions.append.bind(sessions) } : sessions,
      history: () => history,
      pending(value) { if (!visible()) return; role.chatPending = options.accepted && value ? { ...value, ...(options.speed === 'slow' ? { draft: '' } : {}), role:'assistant', id:'reply-' + value.id } : value; if (value) role.broadcast(); },
      config: ({ text }) => story ? dialogueConfig({
        ai: role.state.ai, character: {}, profile: null, connection,
        scene: 'home', memories: [],
      }, { ...routing, storyContext: story.context, memoryPolicy: 'isolated', currentInput: input }) : aiConfig(role, text, {
        ...routing, allowSearch: !!active && !options.media?.length && !input,
        scene: session?.location || options.scene?.scene || role.sceneStats().sceneLocation,
        ...sceneConfig(options.scene),
        ...(input ? { currentInput: input } : {}),
      }, external ? active : undefined),
      localMemory: precomputedLocalMemory ? () => precomputedLocalMemory : target && !external ? (user, source) => role.companion.localMemory?.(user, source,
        role.chatSession.findLast(row => row.role === 'user' && row.id !== user.id)?.id) : undefined,
      archive: source => active && !story ? archiveFor(role, source, history) : undefined,
      prepareMemories: role.companion.prepareMemories?.bind(role.companion),
      prepareMedia: external ? (text, config, signal) => role.QQMedia.prepareMessage({ text, media: options.media,
        semantic: options.semantic, omitted: options.omitted }, config, { signal, normalize: (...args) => require('../qq-image.cjs').normalize(...args) }) : undefined,
      validateModel: config => role.AI.endpoint(config.baseUrl),
      async generate({ config, history, prepared, signal, onStage, onDelta, onAttempt, onResult }) {
        const settings = store?.data?.proactiveConfig?.reality;
        const canQuery = !!active && !story && config.allowSearch && config.memoryPolicy !== 'isolated' && settings?.enabled;
        const weather = canQuery && settings.location && settings.weather;
        const important = canQuery && settings.important;
        const lazy = !!(weather || important);
        const realityContext = active && !story ? await dailyContext(role, active, signal, false, lazy) : undefined;
        if (!current()) throw Error('会话已改变');
        const realityTools = {
          ...(weather && { get_weather: async () => {
            const value = await dailyContext(role, active, signal);
            return value?.weather ? [require('../reality-context.cjs').weatherReport(value)] : [];
          } }),
          ...(important && { get_upcoming_event: () => {
            const now = role.platform.now();
            const context = require('../reality-context.cjs');
            const value = context.prepare({ ...realityContext, generatedAt: now, important: true }, now, store.data.events);
            return value?.importantEvent ? [context.instruction(value, now)] : [];
          } }),
        };
        const stats = { ...effective(role.state, session || role.activeAppearance(), role.platform.now()).stats, careEnabled: role.careEnabled };
        const text = prepared.text.trim();
        return role.companion.generateTurn({ config, history, text, stats, hasImages: !!prepared.images.length, signal, onStage,
          ...(input ? { currentInput: input } : {}), ...appearance?.prepare(input, prepared.text) },
        ({ signal, turnPlan, appearancePlan, inlinePresentation, inlineAppearanceContext, onHead }) => role.AI.replyTurn({
          config: { ...config, realityContext, realityTools, appearancePlan,
            loadReality: lazy ? () => dailyContext(role, active, signal) : undefined,
            unsentReply: options.accepted && playback.unsent.peek(options.draftScope, options.accepted.id), inlinePresentation: inlinePresentation === true, inlineAppearanceContext },
          current,
          searchMemory: active && role.companion.memories && store?.data?.useMemories !== false ? query => {
            if (store?.data?.useMemories === false) return [];
            memoryRevision = store?.revision;
            return role.companion.memories(query,active).map(item=>item.text);
          } : undefined,
          key: requestKey, history, text, images: prepared.images, attachmentNotice: prepared.notice, stats, signal,
          usageFeature: external ? 'qq' : options.sceneWindow ? 'scene' : 'chat',
          timeoutMs: config.timeoutMs, turnPlan, onHead, onDelta, onAttempt, onResult,
          onDraftText(delta) {
            const submission = playback.submission;
            if (submission && submission.id === options.accepted?.id && current() && submission.draft.length < 480) {
              submission.draft += delta.slice(0, 480 - submission.draft.length);
            }
          },
        }));
      },
      validatePresentation: (text, presentation) => role.Presentation.validate(text, presentation),
      localPresentation: (reply, text, history) => role.Mood.localPresentation(reply, { text, history, stats: { ...role.state, careEnabled: role.careEnabled } }),
      beforeFirst(beat, assistants) {
        if (options.accepted && playback.submission?.id === options.accepted.id) {
          playback.submission.draft = '';
          playback.unsent.stage(options.draftScope, options.accepted.id, assistants);
        }
        return wait(replyDelay(deliveryDelay(beat), options.speed, assistants[0].spokenText, true), playbackSignal);
      },
      publish(user, assistant, history, event) {
        this.publishBatch(user, [assistant], history, event);
      },
      publishBatch(user, assistants, history, event) {
        if (activeCapture && !activeCapture.delivered && !activeCapture.handedOff) {
          activeCapture.delivered = true;
          frozenCapture = activeCapture;
          if (captureSubmission.capture === activeCapture) captureSubmission.capture = null;
          captureSubmission.delivered = true;
        }
        committed = [user, assistants[0]];
        // Group turns never read personal history or memories. Keep a transcript only.
        if (options.externalShared && pinned) sessions.append(target.id, committed, { contextTexts: [null, null] });
        if (history && visible()) role.state.history = history;
        appendVisible(user, assistants[0]);
        role.writeJournal({ ...user, kind: 'chat', context: role.journalContext({ channel }) });
        appearance?.publish(assistants[0], event.appearance, delivery);
        const source = options.externalShared && !pinned ? null : target;
        const sessionId = source?.id;
        const proposalEligibility = !external && !options.externalShared && !story && !options.media?.length && !options.accepted?.localMemory
          ? captureEligibility(role, source, options, story)
          : null;
        let proposalSlot = null;
        let proposalGen = -1;
        if (!external) {
          if (proposalEligibility?.contextAllowed && assistants.some(row => row && row.origin !== 'follow-up' && !row.localMemory)) {
            proposalSlot = {
              owner: proposalEligibility.owner,
              target: proposalEligibility.target,
              sessionId: proposalEligibility.sessionId,
              timelineId: proposalEligibility.timelineId,
              timelineOrder: proposalEligibility.timelineOrder,
              startedAt: proposalEligibility.startedAt,
              memoryCleared: proposalEligibility.memoryCleared,
              turnId: assistants[0].turnId,
              refs: [],
              hasUnverifiablePart: false,
            };
            proposalGen = role.companion.recordDeliveredProposal?.(proposalSlot) ?? -1;
          } else {
            role.companion.clearDeliveredProposal?.();
          }
        }
        const proposalStillValid = () => {
          if (!proposalSlot || proposalSlot.hasUnverifiablePart || role.quitting || role.clearingChat) return false;
          if (role.companion.deliveredProposal && role.companion.deliveredProposal.generation !== proposalGen) return false;
          if (proposalSlot.memoryCleared !== (role.companion.memoryCleared || 0)) return false;
          const liveSession = role.sessionStore?.active();
          if (!liveSession || liveSession.id !== proposalSlot.sessionId || liveSession.storyKey || liveSession.memoryPolicy === 'isolated') return false;
          return require('../core-memory-runtime.cjs').contextAllowed(role.companion.store?.data, proposalSlot.target);
        };
        const recordProposalPart = (assistant) => {
          if (!proposalStillValid() || !assistant || assistant.origin === 'follow-up' || assistant.localMemory) return;
          if (proposalSlot.refs.length < 4 && !proposalSlot.refs.some(item => item.id === assistant.id)) {
            proposalSlot.refs.push({
              id: assistant.id,
              time: assistant.time,
              sequence: assistant.sequence,
              ...(assistant.turnId ? { turnId: assistant.turnId } : {}),
            });
            role.companion.recordDeliveredProposal?.(proposalSlot);
          }
        };
        const failProposal = () => {
          if (!proposalSlot) return;
          if (role.companion.deliveredProposal && role.companion.deliveredProposal.generation !== proposalGen) return;
          proposalSlot.hasUnverifiablePart = true;
          proposalSlot.refs = [];
          role.companion.recordDeliveredProposal?.(proposalSlot);
        };
        const available = () => !playbackSignal.aborted && role.chatEpoch === epoch && !role.quitting && !role.suspended &&
          (!source || resolveTarget()?.id === sessionId) &&
          (!options.sceneWindow || options.sceneWindow === role.sceneWindow && !options.sceneWindow.isDestroyed()) &&
          (options.textOnly || external || (!role.resolveDelivery || role.resolveDelivery(delivery, role.sceneWindow) !== 'none') &&
            (options.sceneWindow || role.chatAvailable !== false));
        function publish(assistant, first = false) {
          if (!first) {
            assistant.time = role.platform.now();
            if (source) sessions.append(sessionId, [assistant], { contextTexts: [story || options.externalShared ? null : assistant.text] });
            if (visible()) role.chatSession.push(assistant);
            if (assistant.origin !== 'follow-up') committed.push(assistant);
            role.chatRevision++;
            if (!external) role.chatChanged?.();
            if (source && !story && !options.externalShared && visible()) role.state.history = role.sessionStore.historyForContext?.(sessionId, 12) ??
              [...role.state.history, { role: 'assistant', content: assistant.text }].slice(-12);
          }
          if (options.accepted && assistant.origin !== 'follow-up') {
            playback.unsent.stage(options.draftScope, assistant.id, assistants.slice(assistant.sequence));
          }
          if (options.textOnly || external) {
            role.writeJournal({ ...assistant, kind: 'chat', context: role.journalContext({ channel, source: 'chat' }) });
            if (options.textOnly && !external) recordProposalPart(assistant);
          } else {
            const beat = assistant.delivery;
            const scene = options.scene?.key;
            const receipt = role.speak({ ...assistant,
              ...(scene ? { sceneKey: scene, sceneAction: beat?.sceneAction, sceneChange: beat?.sceneChange } : {}),
              ...(beat?.sceneMark ? { sceneMark: { scene, name: beat.sceneMark } } : {}),
              ...(first ? { moodDiagnostic: event.diagnostic } : {}),
              animation: 'talk', source: 'chat', channel, canon: event.canon, sourceIds: event.canon?.sourceIds || [],
            }, delivery);
            if (receipt?.status === 'deferred') failProposal();
            role.broadcast();
            return receipt;
          }
          role.broadcast();
        }
        const firstReceipt = publish(assistants[0], true);
        const proactive = role.companion.store?.data?.proactiveConfig;
        const wantsReply = event.followup ? proactive?.followupEnabled !== false :
          event.continuation?.startsWith('check-in-') && proactive?.checkInEnabled;
        const service = wantsReply && role.companion.proactiveService?.();
        const follow = service && (proactive?.messagingEnabled ?? proactive?.enabled) && proactive.channel === 'desktop' && !external && sessionId &&
          (!role.companion.activeSessionId || role.companion.activeSessionId() === sessionId) &&
          !source?.storyKey && source?.memoryPolicy !== 'isolated';
        if (assistants.length === 1 && !follow) {
          if (proposalSlot && firstReceipt?.status === 'awaiting-receipt' && role.replyInteraction.waitFor) {
            void role.replyInteraction.waitFor(firstReceipt.id, playbackSignal).then(played => {
              if (played) recordProposalPart(assistants[0]);
              else failProposal();
            }, failProposal);
          }
          return;
        }
        async function play() {
          let receipt = firstReceipt;
          for (let i = 1; i <= assistants.length; i++) {
            const last = i === assistants.length;
            if (last && !follow) return false;
            const beat = assistants[i]?.delivery;
            if (receipt?.status === 'awaiting-receipt' && role.replyInteraction.waitFor) {
              const played = await role.replyInteraction.waitFor(receipt.id, playbackSignal);
              if (!played) { failProposal(); return false; }
              recordProposalPart(assistants[i - 1]);
            }
            if (!available() || receipt?.status === 'deferred') {
              if (receipt?.status === 'deferred') failProposal();
              return false;
            }
            if (last) return true;
            playback.locked = !options.accepted && beat?.interruptible === false;
            const delay = deliveryDelay(beat) || (beat?.before?.length ? 0 : defaultMessageGapMs);
            const gap = replyDelay(delay, options.speed, assistants[i].spokenText);
            if (!external && !await wait(gap, playbackSignal, true)) return false;
            if (!available()) return false;
            playback.locked = false;
            const assistant = assistants[i];
            receipt = publish(assistant);
          }
          return false;
        }
        tail = play().catch(() => {
          if (!playbackSignal.aborted) role.notify('后续消息发送失败，请检查聊天记录');
          return false;
        });
        if (follow) {
          const signal = AbortSignal.any([playbackSignal, service.sendSignal(role.companion)]);
          followup = async revision => {
            if (event.followup) return runFollowup(role, options, sessionId, revision, signal, publish);
            if (!signal.aborted && role.chatRevision === revision && role.sessionStore.active().id === sessionId) {
              service.planReply(role.companion, sessionId, event.continuation, role.conversationVisible);
            }
          };
        }
      },
      remember(user, assistant, plan, extract, source) {
        role.companion.commitMood(plan);
        const batchSnapshot = options.accepted ? (frozenCapture ? frozenCapture.entries.slice() : []) : undefined;
        const captureMeta = frozenCapture;
        remember = () => {
          const origin = require('../core-memory-runtime.cjs').origin(source);
          const rows = committed.slice(1);
          const reply = rows.length === 1 ? assistant : { ...assistant, text: rows.map(row => row.text).join('\n'),
            spokenText: rows.map(row => row.spokenText).join('\n') };
          let batch;
          if (options.accepted) {
            const liveSession = role.sessionStore?.active();
            const currentStory = !options.sceneWindow && liveSession?.storyKey;
            const current = extract && liveSession && captureMeta && !currentStory
              ? captureEligibility(role, liveSession, options, null)
              : null;
            batch = current && chainMatchesMeta(captureMeta, role, current)
              ? batchSnapshot.map(entry => {
                  if (!entry.contextConsent) return entry;
                  if (current.contextAllowed && entry.contextConsent === current.target) return entry;
                  const { contextConsent: _cc, contextRefs: _cr, ...plain } = entry;
                  return plain;
                })
              : [];
          }
          role.companion.afterChat({ ...user, origin }, reply, user.text, extract, false, batch);
        };
      },
      memoryFailed: () => role.notify('对话已完成，但记忆保存失败；请检查磁盘空间。'),
      interrupted: appendVisible, discard: () => session?.pending.clear(),
      fallback: canon => !external && !options.textOnly && role.speak({ text: role.Canon.fallbackText, kind: 'adaptation', source: 'local-fallback', channel, canon }, delivery),
    });
    return result;
  } finally {
    const finalize = async () => {
      const continueChat = tail && await tail;
      playback.locked = false;
      if (remember && role.chatEpoch === epoch && !role.clearingChat && !role.quitting) {
        try { remember(); } catch { role.notify('记忆保存失败，请检查磁盘空间'); }
      }
      const revision = role.chatRevision;
      if (external && committed) role.chatChanged?.();
      if (finishTurn) await finishTurn(committed);
      if (continueChat && followup && role.chatEpoch === epoch) {
        await followup(revision).catch(() => {
          if (role.chatEpoch === epoch && !owner.signal.aborted) role.notify('主动补充消息发送失败');
        });
      }
    };
    const done = finalize().catch(() => role.notify('聊天记录同步失败'));
    playback.done = done;
    void done.then(() => { if (playback.done === done) playback.done = null; });
    if (!tail || external) await done;
    if (role.chatController === controller) {
      role.chatController = null;
      role.activeChatChannel = null;
      role.chatPending = null;
    }
    role.broadcast();
    if (!role.smoke) role.companion.qq?.wake();
  }
}

async function backgroundReply(role, text, signal, { proactive = false, maxOutputTokens, scene, sessionId }: {
  proactive?: boolean; sessionId?: string; maxOutputTokens?: number; scene?: ChatOptions['scene'];
} = {}) {
  if (!role.roleDialogue.enabled) throw Error('角色对话插件已停用');
  if (role.clearingChat || role.chatController || !role.state.ai.baseUrl || !role.state.ai.model) throw Error('聊天正在进行、正在清理记录或尚未配置对话模型');
  const controller = new AbortController();
  if (!proactive) role.chatController = controller;
  role.broadcast();
  const run = proactive ? execute => execute() : execute => role.companion.job('dialogue', execute);
  try {
    return await run(async () => {
      const session = sessionId ? role.sessionStore.list().sessions.find(row => row.id === sessionId) : role.sessionStore?.active?.();
      if (sessionId && !session) throw Error('主动消息会话已改变');
      const history = sessionId ? role.sessionStore.historyForContext(sessionId, 12, session.storyKey) : role.state.history;
      const context = backgroundContext(text, history, proactive, maxOutputTokens);
      const { query, history: preparedHistory, extra } = context;
      const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      const config = aiConfig(role, query, {
        ...extra,
        ...sceneConfig(scene),
      }, session);
      config.memories = session?.memoryPolicy === 'isolated' ? [] : await role.companion.prepareMemories(query, combined, session);
      config.realityContext = proactive && !scene ? await dailyContext(role, session, combined, true) : undefined;
      return role.AI.reply({ config, key: role.key, history: preparedHistory, text, ...(maxOutputTokens === undefined ? {} : { maxTokens: maxOutputTokens }),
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
