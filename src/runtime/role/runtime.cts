const { rendererPage } = require('./renderer-page.cjs');
const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  screen,
  safeStorage,
  dialog,
  protocol,
  powerMonitor,
  clipboard,
  shell,
} = require('desket-host');
const fs = require('node:fs');
const path = require('node:path');

const { pathToFileURL } = require('node:url');
const DesktopVisibility = require('./desktop-visibility.cjs');
const CharacterPacks = require('./character-pack.cjs');
const ROOT = path.join(__dirname, '../..');
function createRoleRuntime({
  initialPack,
  systemLog,
  lifecycle,
  selection,
  runtimeServices,
  owned,
  requestBudget,
  characterLibrary,
  platformSettings,
  profileBinding,
  platformContent,
  packageService,
  refreshSpeechLayers,
  worldCoordinator,
  speechLayerRefreshers,
  globalDir,
  platformPlugins,
  platformHost,
}) {
  const characterPack = initialPack;
  const roleLog = systemLog?.child({
    instanceId: lifecycle?.context.instance.instanceId,
    profileId: lifecycle?.context.profile.profileId,
    characterId: selection?.characterId,
    packageVersion: selection?.version,
  });

  const roleSession = require('desket-host').session.fromPartition('role-' + lifecycle.context.instance.instanceId);
  const roleProtocol = roleSession?.protocol || protocol;
  const roleRoutes = runtimeServices.register(lifecycle.context.instance.instanceId, {
    run: (fn) => owned.run(fn),
    scope: {
      characterId: selection?.characterId,
      packageVersion: selection?.version,
      profileId: lifecycle.context.profile.profileId,
    },
  });
  const roleIPC = roleRoutes.ipc;
  owned?.own(() =>
    require('./platform/runtime-services.cjs').releaseRoleResources(
      roleRoutes,
      requestBudget,
      lifecycle.context.instance.instanceId,
    ),
  );

  if (!characterPack) throw Error('角色资源不可用');
  {
    const textOnly = selection?.textOnly === true;
    const presentationService = textOnly ? null : platformPlugins
      ? platformPlugins.get('character.presentation', 'presentation')
      : require('./plugins/presentation-runtime.cjs').createPresentationRuntime();
    if (!textOnly && !presentationService) throw Error('请先在插件启用“角色表现”');
    const rolePresentation = presentationService?.create({ pack: characterPack });
    if (rolePresentation) owned.own(() => rolePresentation.dispose());
    const fallbackRoutine = platformPlugins ? null : require('./plugins/routine-runtime.cjs').createRoutineRuntime();
    const roleRoutine = require('./platform/routine-service.cjs').createRoutineHandle(() =>
      platformPlugins ? platformPlugins.get('character.routine', 'routine') : fallbackRoutine,
    );
    owned?.own(() => roleRoutine.dispose());

    const settingsVersion =
      selection?.version ||
      (initialPack?.manifest
        ? characterLibrary
            .view()
            .items.find(
              (item) =>
                item.characterId === initialPack.manifest.characterId &&
                item.packageVersion === initialPack.manifest.packageVersion,
            )?.version
        : null);
    const managedConfig = platformSettings
      ? platformSettings.resolve(characterPack.manifest.characterId, settingsVersion)
      : null;
    const { Motion } = require('./motion.cjs');
    const live = {
      textOnly,
      firstFrameLogged: false,
      managedConfig,
      applyingManagedSettings: false,
      lastAppliedConfig: managedConfig,
      visionProof: null,
      edgePeek: null,
      headSeatVisual: null,
      headSeatWaiter: null,
      lastEdgeSpeech: -Infinity,
      lastEdgeEvent: null,
      pet: undefined,
      panel: undefined,
      state: undefined,
      hit: null,
      drag: null,
      ignored: false,
      key: '',
      keyPersisted: false,
      chatController: null,
      chatPlayback: { controller: null, done: null, locked: false },
      chatEpoch: 0,
      saveError: '',
      quitting: false,
      characterProfile: null,
      dragPoseRevision: 0,
      direction: 1,
      lastTick: Date.now(),
      lastMotion: '',
      sceneWindow: null,
      sceneContext: null,
      sceneRestore: null,
      sceneSession: null,
      desktopSession: null,
      mini: null,
      mover: new Motion(),
      roamAnchor: null,
      suspended: false,
      lastHover: null,
      lastSpeech: null,
      lastInteraction: Date.now(),
      shortcutErrors: [],
      resizeAnimation: null,
      nativePeekBounds: null,
      nativePeek: null,
      worldRole: null,
      worldVisual: null,
      worldSilent: null,
      worldSilentWaiter: null,
      portraitPose: null,
      displays: [],
      loopTimer: null,
      speechWindow: null,
      journal: null,
      composerWanted: false,
      composerDraft: '',
      composerActionDraft: '',
      speechWanted: false,
      speechHovered: false,
      uiAnchors: null,
      settledAuthorFoot: null,
      composerHeight: 78,
      speechHeight: 142,
      systemNotice: '',
      longChat: null,
      homeCard: null,
      chatSession: null,
      showChatDebugInfo: false,
      chatRevision: 0,
      chatPending: null,
      chatClearRevision: 0,
      clearingChat: false,
      toolbarWindow: null,
      toolbarWanted: false,
      toolbarTimer: null,
      toolbarHovered: false,
      quickMenu: null as string[] | null,
      lastRoleStatus: '',
      petShowRequested: false,
      restoreWindowsPrompt: null,
      wardrobeController: null,
      wardrobeRequest: null,
      wardrobeSavePatch: null,
      touchLibrary: null,
      touchGenerator: null,
      stoppingTouchTask: null,
      expressionLabelStore: undefined,
      companion: undefined,
      activeChatChannel: null,
    };

    const characterAppearance = rolePresentation?.appearance ?? characterPack.read('appearance'),
      art = characterAppearance.composition;
    const G = require('./geometry.cjs');
    const AIProbe = require('./ai-diagnostics.cjs');
    const ModelLog = require('./model-log.cjs');
    const dataDir =
      profileBinding?.dataRoot ||
      CharacterPacks.storageRoot(app.getPath('userData'), characterPack.manifest.characterId);
    const modelLogs = new ModelLog.Store(path.join(dataDir, 'model-logs.json'), {
      version: app.getVersion(),
      diagnostics: systemLog,
      diagnosticScope: {
        instanceId: lifecycle?.context.instance.instanceId,
        profileId: lifecycle?.context.profile.profileId,
        characterId: selection?.characterId,
        packageVersion: selection?.version,
      },
      onChange: (revision) => {
        if (live.panel && !live.panel.isDestroyed()) live.panel.webContents.send('model-log:update', revision);
      },
    });
    const logger = ModelLog.createLogger({ store: modelLogs });
    owned?.own(() => modelLogs.dispose());

    const PromptRules = require('./prompt-rules.cjs');
    const QQMedia = require('./qq-media.cjs'),
      VisionConfig = require('./vision-config.cjs');
    const ArchiveBridge = require('./character-archive-bridge.cjs');
    const aiProbes = new Map();

    const { canon: Canon, mood: Mood, dialogue: Dialogue, touchDialogue, interaction: dialogueInteraction, composition: dialogueComposition } = require('./core-role-dialogue.cjs').createRoleDialogue({
      manifest: characterPack.manifest,
      platform: lifecycle.platform,
      composition: rolePresentation?.composition,
      boundaries: require('./expression.js').boundaries,
      hash: value => require('node:crypto').createHash('sha256').update(value).digest('hex'),
    });
    owned?.own(() => dialogueInteraction.dispose());
    if (textOnly) owned.own(() => dialogueComposition.dispose());
    const fallbackDialogue = platformPlugins ? null : require('./plugins/dialogue-runtime.cjs').createDialogueRuntime();
    const roleDialogue = require('./platform/dialogue-service.cjs').createDialogueHandle(
      () => (platformPlugins ? platformPlugins.get('character.dialogue', 'dialogue') : fallbackDialogue),
      {
        aiOptions: {
          now: lifecycle.platform.now,
          pack: characterPack,
          canon: Canon,
          mood: Mood,
          logger,
          touchDialogue,
        },
        identity: profileBinding?.binding.instance || { characterId: characterPack.manifest.characterId },
        signal: lifecycle?.signal,
        ports: dialoguePorts,
      },
    );
    function currentStory() {
      if (!characterPack.manifest.entrypoints?.storyStates) return null;
      return platformSettings?.library?.collectionStory?.(characterPack) ?? null;
    }
    const reality = require('./role-reality.cjs').createRealitySource(lifecycle.platform.now);
    function dialoguePorts() {
      return {
        currentStory,
        reality,
        chatPlayback: live.chatPlayback,
        get replySpeed() { return platformSettings?.core?.().data.replySpeeds?.direct; },
        chatChanged: () => platformSettings?.chatChanged?.(),
        get sceneKey() { return live.sceneRestore?.backdrop?.id || sceneCatalog().forLocation(live.sceneContext?.scene)?.id || 'location:' + live.sceneContext?.scene; },
        get scenePosition() { return live.sceneRestore?.position; },
        get chatAvailable() { return !live.worldRole?.busy() && !live.state.settings.focusMode && !live.state.settings.clickThrough; },
        get suspended() { return live.suspended; },
        get conversationVisible() {
          return [live.longChat, live.sceneWindow].some(window => window && !window.isDestroyed() && window.isFocused());
        },
        get canFollowup() { return !live.worldRole?.busy() && !live.composerWanted && !live.state.settings.focusMode && !S.sleeping(live.state); },
        reservePocketTurn: id => platformSettings?.reservePocketTurn?.(characterPack.manifest.characterId, settingsVersion, id),
        checkPocketTurn: id => platformSettings?.checkPocketTurn?.(characterPack.manifest.characterId, settingsVersion, id),
        replyInteraction,
        get clearingChat() {
          return live.clearingChat;
        },
        get lastInteraction() {
          return live.lastInteraction;
        },
        set lastInteraction(value) {
          live.lastInteraction = value;
        },
        platform: lifecycle.platform,
        characterPack,
        get chatController() {
          return live.chatController;
        },
        set chatController(value) {
          live.chatController = value;
        },
        get companion() {
          return live.companion;
        },
        get sceneWindow() {
          return live.sceneWindow;
        },
        get sceneSession() {
          return live.sceneSession;
        },
        ensureDesktopAppearance,
        currentPose,
        appearanceSnapshot,
        chatDelivery,
        resolveDelivery,
        get careEnabled() {
          return roleCare.enabled;
        },
        S,
        get state() {
          return live.state;
        },
        doAction,
        ensureChatSession,
        get sessionStore() {
          return ensureSessionStore();
        },
        get activeChatChannel() {
          return live.activeChatChannel;
        },
        set activeChatChannel(value) {
          live.activeChatChannel = value;
        },
        get chatEpoch() {
          return live.chatEpoch;
        },
        set chatEpoch(value) {
          live.chatEpoch = value;
        },
        get chatPending() {
          return live.chatPending;
        },
        set chatPending(value) {
          live.chatPending = value;
        },
        broadcast,
        get key() {
          return live.key;
        },
        QQMedia,
        appearanceTask,
        get pet() {
          return live.pet;
        },
        activeAppearance,
        Presentation,
        Mood,
        get chatRevision() {
          return live.chatRevision;
        },
        set chatRevision(value) {
          live.chatRevision = value;
          if (live.activeChatChannel === 'desktop') platformSettings?.chatChanged?.();
        },
        get chatSession() {
          return live.chatSession;
        },
        writeJournal,
        journalContext,
        speak,
        notify,
        Canon,
        smoke: false,
        persist,
        sceneStats,
        get seriesIdentity() {
          const rows = platformSettings?.series?.snapshot() || [];
          return rows.find((r) => r.characterId === characterPack.manifest.characterId);
        },
        get managedConfig() {
          return live.managedConfig;
        },
        get characterProfile() {
          return live.characterProfile;
        },
        platformPlugins,
        worldbook,
        get collectionWorldbook() {
          const group = platformContent?.groupFor(characterPack.manifest.characterId);
          return platformSettings && group && group !== 'ungrouped'
            ? platformSettings.collectionBook(group).snapshot(group)
            : null;
        },
        roleDialogue,
        AI,
        onInvalidate() {
          reality.clear();
          live.chatPlayback.controller?.abort();
          live.chatEpoch++;
          live.chatController?.abort();
          live.companion?.cancel('dialogue');
          live.companion?.cancel('presentation');
          cancelTouchLibrary();
          live.companion?.proactiveService()?.cancel(live.companion, '对话服务或配置已改变');
        },
        get quitting() {
          return live.quitting;
        },
      };
    }
    const AI = roleDialogue.ai;
    const chatAssist = require('./role-chat-assist.cjs').createChatAssist(dialoguePorts, platformSettings);
    owned?.own(() => roleDialogue.dispose());
    const touchSubstates = rolePresentation?.substates;
    const TouchCache = textOnly ? null : require('./touch-library-factory.cjs').createTouchLibrary({
      pack: characterPack,
      canon: Canon,
      dialogue: Dialogue,
      composition: dialogueComposition,
      interaction: dialogueInteraction,
      substates: touchSubstates,
      presets: rolePresentation.presets,
    });

    const EdgeEvents = require('./edge-events-factory.cjs').createEdgeEvents({
      behavior: lifecycle.platform.readResource('behavior'),
    });
    const { EdgeInteraction, PoseHold } = require('./edge-interaction.cjs');
    const PeekGeometry = require('./edge-peek.js'),
      EdgeMotion = require('./edge-motion.js'),
      EdgeEmerge = require('./edge-emerge.cjs');

    const poseHold = new PoseHold();
    const poseRepeat = new (require('./pose-repeat.cjs').PoseRepeat)();
    const Daily = require('./daily-factory.cjs').createDaily({
      behavior: lifecycle.platform.readResource('behavior'),
      canon: Canon,
    });
    const fallbackCare = platformPlugins ? null : require('./plugins/care-runtime.cjs').createCareRuntime();
    const roleCare = require('./platform/care-service.cjs').createCareHandle(
      () => (platformPlugins ? platformPlugins.get('character.care', 'care') : fallbackCare),
      {
        epoch: () => platformSettings?.core().data.careResumedAt || 0,
        signal: lifecycle?.signal,
        state: () => live.state,
        save: () => {
          saveState();
          if (live.saveError) throw Error(live.saveError);
        },
        sleeping: (s, now) => S.sleeping(s, now),
      },
    );
    owned?.own(() => roleCare.dispose());
    const S = require('./state.cjs').createStateContext({
      now: lifecycle.platform.now,
      characterId: characterPack.manifest.characterId,
      adapter: characterPack.manifest.runtime.adapter,
      appearance: characterAppearance,
      persona: lifecycle.platform.readResource('persona'),
      appearanceRules: lifecycle.platform.readResource('appearanceRules'),
      services: { canon: Canon, dialogue: Dialogue, daily: Daily },
      sleepPolicy: roleRoutine.automaticSleep,
      care: roleCare,
    });
    owned?.own(() => S.dispose());

    const { behavior, orientation } = roleRoutine;
    const visualEffects = rolePresentation?.effects;
    const Presentation = require('./presentation.js');
    const { characterState, feedback: AppearanceDialogue, clothingMenu, expressionMenu } = rolePresentation?.attach(S) ?? {};
    const CharacterSession = characterState?.CharacterSession;
    const promptRules = textOnly ? null : PromptRules.createPromptRules({ mood: Mood, characterState });
    const { Companion } = require('./companion-runtime.cjs');
    const { BotRuntime } = require('./bot-runtime.cjs');
    const { chatDelivery, resolveDelivery, readySpeech } = require('./speech-delivery.cjs');

    const { ReplyInteractionGuard } = require('./reply-interaction.cjs');
    const replyInteraction = new ReplyInteractionGuard();
    const DesktopInteraction = require('./desktop-interaction.js');
    const desktopInteraction = new DesktopInteraction.Player();
    const { Journal } = require('./journal.cjs');
    const { floatingLayout } = require('./ui-layout.cjs');

    const { scrubBackups } = require('./chat-cleanup.cjs');

    // Renderer receipts may outlive a cancelled drag. Never reuse a shape revision.

    function activeAppearance() {
      return live.sceneSession || live.desktopSession;
    }
    function ensureDesktopAppearance() {
      if (!live.desktopSession)
        live.desktopSession = new CharacterSession(
          live.state.settings,
          live.state.sceneLocation || 'home',
          currentPose(),
          'desktop',
        );
      return live.desktopSession;
    }
    function sceneStats() {
      return {
        ...require('./role-context.cjs').effective(live.state, activeAppearance()).stats,
        careEnabled: roleCare.enabled,
      };
    }

    const worldPressure = new Map(),
      worldSpeechReceipts = new Map();

    const roleWindowVisibility = require('./role-window-visibility.cjs').createRoleWindowVisibility({
      restoreAllowed: (window) =>
        window === live.speechWindow
          ? !!live.speechWanted
          : window === live.mini
            ? !!live.composerWanted
            : window === live.toolbarWindow
              ? !!live.toolbarWanted
              : true,
    });
    const ToolbarLayout = require('./toolbar-layout.cjs');
    const { DEFAULT_QUICK_MENU } = require('./platform/quick-menu-contract.cjs');
    const toolbarUI = new ToolbarLayout.Runtime({
      screen,
      refresh: () => syncFloats(),
      actions: () =>
        Array.isArray(live.quickMenu)
          ? live.quickMenu
          : Array.isArray(platformSettings?.quickMenu?.())
            ? platformSettings.quickMenu()
            : [...DEFAULT_QUICK_MENU],
      labels: () => {
        const text = nativeTextFor();
        return {
          badge: text(($) => $['native-toolbar-badge']),
          expand: text(($) => $['native-toolbar-expand']),
          collapse: text(($) => $['native-toolbar-collapse']),
          feed: text(($) => $['native-toolbar-feed']),
          rest: text(($) => $['native-toolbar-rest']),
          wake: text(($) => $['native-toolbar-wake']),
          chat: text(($) => $['native-toolbar-quick']),
          longChat: text(($) => $['native-toolbar-long-chat']),
          hide: text(($) => $['native-toolbar-hide']),
          more: text(($) => $['native-toolbar-more']),
          wardrobe: text(($) => $['native-toolbar-wardrobe']),
          journal: text(($) => $['native-toolbar-journal']),
          interactionDisabled: text(($) => $['native-toolbar-interaction-disabled']),
          statusSleeping: text(($) => $['native-toolbar-status-sleeping']),
          statusWalking: text(($) => $['native-toolbar-status-walking']),
          statusFocus: text(($) => $['native-toolbar-status-focus']),
        };
      },
    });

    const fallbackInteraction = platformPlugins
      ? null
      : require('./plugins/interaction-runtime.cjs').createInteractionRuntime({
          BrowserWindow,
          sourceDir: path.join(ROOT, 'src'),
        });
    const roleInteraction = require('./platform/interaction-service.cjs').createInteractionHandle(
      () => textOnly ? null : (platformPlugins ? platformPlugins.get('character.interaction', 'interaction') : fallbackInteraction),
      {
        diagnostics: systemLog,
        diagnosticScope: {
          instanceId: lifecycle?.context.instance.instanceId,
          profileId: lifecycle?.context.profile.profileId,
          characterId: selection?.characterId,
          packageVersion: selection?.version,
        },
        get careOwner() {
          return roleCare.owner;
        },

        Canon,
        Daily,
        Dialogue,
        S,
        activeAppearance,
        appearanceSnapshot,
        behavior,
        get broadcast() {
          return broadcast;
        },
        get cancelDesktopInteraction() {
          return cancelDesktopInteraction;
        },
        characterPack,
        get roleTitle() {
          return roleTitle;
        },
        get chatController() {
          return live.chatController;
        },
        get dialogueEnabled() {
          return roleDialogue.enabled;
        },
        chatDelivery,
        get currentPose() {
          return currentPose;
        },
        get desktopSession() {
          return live.desktopSession;
        },
        get desktopUnavailable() {
          return desktopUnavailable;
        },
        dialogueComposition,
        dialogueInteraction,
        get hugUnavailable() {
          return () => localizedReason(hugUnavailable());
        },
        get notify() {
          return notify;
        },
        persist,
        get pet() {
          return live.pet;
        },
        poseHold,
        prefs,
        get quitting() {
          return live.quitting;
        },
        get refreshHome() {
          return refreshHome;
        },
        replyInteraction,
        get revealPanel() {
          return revealPanel;
        },
        sceneStats,
        get sceneWindow() {
          return live.sceneWindow;
        },
        get secureWindow() {
          return secureWindow;
        },
        smoke: false,
        get snapshot() {
          return snapshot;
        },
        get speak() {
          return speak;
        },
        get state() {
          return live.state;
        },
        get suspended() {
          return live.suspended;
        },
        get touchGenerator() {
          return live.touchGenerator;
        },
        get touchLibrary() {
          return live.touchLibrary;
        },
        get touchSetup() {
          return touchSetup;
        },
        visualEffects,
        get lastInteraction() {
          return live.lastInteraction;
        },
        set lastInteraction(value) {
          live.lastInteraction = value;
        },
        get sceneContext() {
          return live.sceneContext;
        },
        set sceneContext(value) {
          live.sceneContext = value;
        },
        signal: lifecycle?.signal,
        cancelGeneration: () => {
          live.stoppingTouchTask ||= live.touchGenerator?.current?.promise;
          live.touchGenerator?.cancel();
        },
        cancelPlayback: (owner) => cancelLocalPlayback(owner),
      },
    );
    owned?.own(() => roleInteraction.dispose());

    const stateFile = path.join(dataDir, 'state.json');
    fs.mkdirSync(dataDir, { recursive: true });
    const worldbook = new (require('./worldbook.cjs').WorldbookStore)(dataDir, characterPack.manifest.characterId, {
      database: packageService?.database,
      profileId: profileBinding?.binding.profile.profileId,
    });

    const { ExpressionLabelStore, EDITOR_ENABLED } = require('./expression-label-store.cjs');

    function expressionNames() {
      return (live.expressionLabelStore ||= new ExpressionLabelStore(dataDir, characterAppearance));
    }

    async function backgroundReply(...args) {
      return roleDialogue.backgroundReply(...args);
    }

    function publishPresentation(update) {
      const row = live.chatSession?.find((r) => r.id === update.id);
      if (row) {
        row.presentation = update.segments;
        live.chatRevision++;
      }
      if (update.id && live.lastSpeech?.id === update.id) live.lastSpeech.presentation = update.segments;
      for (const w of windows())
        if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('pet:presentation', update);
    }
    const appearanceFlushes = new Map();
    const { appearanceTask, appearanceTasks } = require('./role-appearance-tasks.cjs').createAppearanceTasks();

    let titleRequest: { sessionId: string } | undefined;
    async function sendChat(text, options: { channel?: string; [key: string]: unknown } = {}) {
      let request: typeof titleRequest;
      try {
        if (options.channel !== 'qq') {
          const sessionId = chatAssist.beforeSend() || titleRequest?.sessionId;
          if (sessionId && ensureSessionStore().active().id === sessionId) request = titleRequest = { sessionId };
        }
        const result = await roleDialogue.sendChat(text, { ...options, im: options.channel !== 'qq' });
        if (result.ok && request && request === titleRequest) void chatAssist.run({ kind: 'title', sessionId: request.sessionId }).catch(() => {});
        return result;
      } catch (error) {
        return { error: error.message || '角色对话不可用' };
      } finally {
        if (request === titleRequest) titleRequest = undefined;
      }
    }

    const packageAppearance = { revision: 0, ...rolePresentation?.presets };
    function appearanceSnapshot() {
      return { appearanceEdits: packageAppearance };
    }

    function persist() {
      if (lifecycle?.signal.aborted) return;
      saveState();
    }
    let lastCare = live.state?.careAnchor;
    function saveState() {
      try {
        S.save(stateFile, { ...live.state, history: undefined });
        if (lastCare !== live.state.careAnchor) {
          lastCare = live.state.careAnchor;
          platformSettings?.careChanged?.();
        }
        live.saveError = '';
      } catch {
        live.saveError = '存档或公共设置写入失败，请检查磁盘空间和用户目录权限。';
      }
    }
    const saveBoundary = require('./platform/save-boundary.cjs').createSaveBoundary({
      state: ({ closing }) => {
        if (closing) {
          S.advance(live.state);
          remember();
          saveState();
        } else persist();
        if (live.saveError) throw Error(live.saveError);
      },
      logs: () => {
        modelLogs.flush();
        if (modelLogs.error) throw Error(modelLogs.error);
      },
      journal: async () => {
        await live.journal?.flush();
        if (live.journal?.error) throw Error(live.journal.error);
      },
    });

    const reminderReceipts = new Map();
    const backupLease = require('./platform/character-backup-controller.cjs').createCharacterBackupLease();

    function prefs() {
      return {
        session: roleSession,
        preload: path.join(ROOT, 'dist/host/pet-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
        additionalArguments: ['--platform-managed-settings'],
      };
    }

    function poseRepeatReaction(from, to, now = Date.now()) {
      const enabled =
        roleInteraction.enabled &&
        !live.quitting &&
        !live.suspended &&
        !live.sceneWindow &&
        !roleInteraction.bathSession &&
        !live.chatController &&
        !live.composerWanted &&
        !live.touchGenerator?.current &&
        !S.sleeping(live.state) &&
        !live.state.settings.focusMode &&
        !live.state.settings.clickThrough &&
        live.state.settings.mode === 'original' &&
        (!live.speechWanted ||
          EdgeEvents.isEdge(live.lastSpeech?.event) ||
          live.lastSpeech?.source === 'pose-repeat-easter-egg');
      return poseRepeat.record(from, to, now, enabled);
    }

    function manualAppearanceReply(before, after, patch) {
      const result = AppearanceDialogue.reply(before, after, patch, appearanceSnapshot().appearanceEdits);
      if (result) {
        speak(result, chatDelivery('desktop', live.sceneWindow));
        if (live.sceneWindow) broadcast();
      }
    }

    const sceneMedia = require('./scenario-stage/assets.cjs').createSceneMedia();
    function wire() {
      require('./role-toolbar-commands.cjs').registerToolbarCommands({
        roleLog,
        toolbarUI,
        replyInteraction,
        live,
        Menu,
        desktopMenu,
        handle,
        roleInteraction,
        doAction,
        openMini,
        openLongChat,
        hidePet,
        listen,
        openPanel,
      });

      require('./role-profile-commands.cjs').registerProfileCommands({
        handle,
        worldbook,
        dialog,
        app,
        characterPack,
        nativeUi,
        dataDir,
        roleName,
        lifecycle,
        saveBoundary,
        backupLease,
        listen,
        reminderReceipts,
        modelLogs,
        clipboard,
        ArchiveBridge,
        Canon,
        shell,
        platformContent,
        characterLibrary,
        settingsVersion,
        live,
      });
      require('./role-render-commands.cjs').registerRenderCommands({
        handle,
        snapshot,
        doAction,
        listen,
        systemLog,
        lifecycle,
        selection,
        fromPet,
        live,
        applyPeek,
        roleLog,
        readyReject,
        showPet,
        readyResolve,
        authorPoints,
        place,
        movePet,
        settleSeatPose,
        positionFloats,
        notify,
      });

      require('./role-resource-commands.cjs').registerResourceCommands({
        handle,
        characterPack,
        characterWindowTheme,
        characterState,
        activeAppearance,
        ensureDesktopAppearance,
        appearanceSnapshot,
        platformContent,
        characterLibrary,
        remember,
        persist,
        app,
        BrowserWindow,
        interfaceLocale,
        confirmDialog,
        platformHost,
        live,
      });
      require('./role-window-commands.cjs').registerWindowCommands({
        handle,
        openScene,
        touchPart,
        listen,
        openMini,
        closeMini,
        live,
        openLongChat,
        registerSessions,
        broadcast,
        refreshHome,
        roleInteraction,
        advanceBath,
        hidePet,
        normalAppearance,
        replyInteraction,
      });

      require('./role-layout-commands.cjs').registerLayoutCommands({
        roleLog,
        listen,
        live,
        revealMini,
        positionFloats,
        readySpeech,
        snapshot,
        sendState,
        setRenderActivity,
        fromPet,
        showToolbar,
      });

      require('./role-speech-commands.cjs').registerSpeechCommands({
        listen,
        replyInteraction,
        live,
        discardLineAppearance,
        cancelDesktopInteraction,
        broadcast,
        syncFloats,
        fromPet,
        desktopUnavailable,
        Mood,
        desktopInteraction,
        publishDesktopInteraction,
        worldSpeechReceipts,
        orientation,
      });

      require('./role-library-commands.cjs').registerLibraryCommands({
        handle,
        cancelTouchLibrary,
        scheduleTouchLibrary,
        broadcast,
        TouchCache,
        touchSetup,
        clipboard,
        live,
      });

      require('./role-appearance-commands.cjs').registerAppearanceCommands({
        handle,
        activeAppearance,
        appearanceFlushes,
        listen,
        appearanceTasks,
        appearanceTask,
        ensureDesktopAppearance,
        S,
        persist,
        characterPack,
        playManualAppearance,
        appearanceSnapshot,
        broadcast,
        manualAppearanceReply,
        logger,
        roleInteraction,
        cancelDesktopInteraction,
        live,
      });
      require('./role-settings-commands.cjs').registerSettingsCommands({
        saveHeight: (height) => platformSettings?.runtimePatch(characterPack.manifest.characterId, settingsVersion, { height }),
        handle,
        setSettings,
        listen,
        fromPet,
        live,
        S,
        remember,
        persist,
        broadcast,
        platformSettings,
        roleDialogue,
        snapshot,
        cancelTouchLibrary,
        Canon,
        resetChatContext,
        scheduleTouchLibrary,
      });

      require('./role-drag-commands.cjs').registerDragCommands({
        listen,
        fromPet,
        replyInteraction,
        live,
        setAnchoredBounds,
        screen,
        cancelDesktopInteraction,
        G,
        S,
        currentPose,
        dialogueComposition,
        compatiblePose,
        authorPoints,
        EdgeInteraction,
        mainLoop,
        dismissChatForDrag,
        publishMotion,
        dragMotion,
        updateDrag,
        handle,
        endDrag,
        canEdgePose,
        remember,
        persist,
        syncFloats,
        revealMini,
        settleSeatPose,
        notify,
        nativeUi,
        areaFor,
        movePet,
      });

      require('./role-service-commands.cjs').registerServiceCommands({
        chatAssist,
        AIProbe,
        handle,
        replyInteraction,
        aiProbes,
        roleDialogue,
        logger,
        VisionConfig,
        listen,
        sendBotMedia,
        promptRules,
        expressionNames,
        windows,
        characterPack,
        settingsVersion,
        dataDir,
        sceneCatalog,
        sceneMedia,
        platformHost,
        operateGuide: operateRoleGuide,
        broadcast,
        live,
      });
      require('./role-chat-commands.cjs').registerChatCommands({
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
      });
    }
    const { currentPose, compatiblePose } = require('./role-poses.cjs').createPoses({
      live,
      art,
      dialogueComposition,
      appearanceSnapshot,
      S,
      canEdgePose: (...args) => canEdgePose(...args),
      poseHold,
    });
    const { secureWindow } = require('./role-window-security.cjs').createWindowSecurity({
      owned,
      roleRoutes,
      live,
      platformHost,
      lifecycle,
      setRenderActivity: (...args) => setRenderActivity(...args),
      raiseFloats: (...args) => raiseFloats(...args),
    });
    const {
      remember,
      areaFor,
      fitPet,
      motionView,
      place,
      movePet,
      publishMotion,
      setAnchoredBounds,
      movePetRaw,
      displayForPet,
      refreshDisplays,
    } = require('./role-window-placement.cjs').createWindowPlacement({
      live,
      screen,
      G,
      positionFloats: (...args) => positionFloats(...args),
      compatiblePose,
      scheduleTouchLibrary: (...args) => scheduleTouchLibrary(...args),
      syncFloats: (...args) => syncFloats(...args),
      notify: (...args) => notify(...args),
      nativeUi: (...args) => nativeUi(...args),
      authorLocal: (...args) => authorLocal(...args),
    });
    const {
      setRenderActivity,
      raiseFloats,
      hidePet,
      showPet,
      requestVisibleRole,
      recoverPetVisibility,
      togglePet,
      hideRoleWindows,
      restoreRoleWindows,
    } = require('./role-visibility.cjs').createVisibility({
      live,
      DesktopVisibility,
      refreshSpeechLayers,
      recoverEdgePeek: (...args) => recoverEdgePeek(...args),
      runtimeServices,
      roleWindowVisibility,
      windows: (...args) => windows(...args),
      revealPanel: (...args) => revealPanel(...args),
      syncFloats: (...args) => syncFloats(...args),
      dialog,
      nativeUi: (...args) => nativeUi(...args),
      desktopUnavailable: (...args) => desktopUnavailable(...args),
      cancelDesktopInteraction: (...args) => cancelDesktopInteraction(...args),
      broadcast: (...args) => broadcast(...args),
      updateRoleStatus: (...args) => updateRoleStatus(...args),
      cancelLocalPlayback: (...args) => cancelLocalPlayback(...args),
      endDrag: (...args) => endDrag(...args),
    });
    const {
      doAction,
      cancelDesktopInteraction,
      desktopUnavailable,
      hugUnavailable,
      publishDesktopInteraction,
      edgeEmergeUnavailable,
      startEdgeEmerge,
      desktopHitTransform,
    } = require('./role-interaction.cjs').createInteraction({
      live,
      roleInteraction,
      S,
      characterPack,
      appearanceTasks,
      replyInteraction,
      desktopInteraction,
      EdgeEmerge,
      currentPose,
      notify: (...args) => notify(...args),
      localizedReason: (...args) => localizedReason(...args),
      areaFor,
      lifecycle,
      worldCoordinator,
      authorLocal: (...args) => authorLocal(...args),
      G,
      PeekGeometry,
      nativeUi: (...args) => nativeUi(...args),
      peekMotion: (...args) => peekMotion(...args),
      syncFloats: (...args) => syncFloats(...args),
      remember,
      DesktopInteraction,
    });
    const { periodicCheck, qqCheck } = require('./role-periodic.cjs').createPeriodic({
      live,
      owned,
      notify: (...args) => notify(...args),
      nativeUi: (...args) => nativeUi(...args),
      S,
      proactiveTick: (...args) => proactiveTick(...args),
      remember,
      persist,
      broadcast: (...args) => broadcast(...args),
    });
    const { applyLiveSettings, setSettings } = require('./role-appearance-settings.cjs').createAppearanceSettings({
      live,
      recoverEdgePeek: (...args) => recoverEdgePeek(...args),
      activeAppearance,
      ensureDesktopAppearance,
      characterPack,
      playManualAppearance: (...args) => playManualAppearance(...args),
      snapshot: (...args) => snapshot(...args),
      S,
      platformSettings,
      settingsVersion,
      persist,
      broadcast: (...args) => broadcast(...args),
      replyInteraction,
      currentPose,
      G,
      areaFor,
      notify: (...args) => notify(...args),
      nativeUi: (...args) => nativeUi(...args),
      appearanceSnapshot,
      dialogueComposition,
      cancelDesktopInteraction,
      cancelTouchLibrary: (...args) => cancelTouchLibrary(...args),
      scheduleTouchLibrary: (...args) => scheduleTouchLibrary(...args),
      poseHold,
      endDrag: (...args) => endDrag(...args),
      fitPet,
      behavior,
      DesktopVisibility,
      setRenderActivity,
      raiseFloats,
      poseRepeatReaction,
      roleInteraction,
      manualAppearanceReply,
    });
    const { dismissChatForDrag, dragMotion, edgeReply } = require('./role-drag-reply.cjs').createDragReply({
      motionView,
      live,
      worldEdge: (...args) => worldEdge(...args),
      roleInteraction,
      poseRepeatReaction,
      S,
      EdgeEvents,
      touchSetup: (...args) => touchSetup(...args),
      cancelDesktopInteraction,
      replyInteraction,
      discardLineAppearance: (...args) => discardLineAppearance(...args),
      visualEffects,
      orientation,
      broadcast: (...args) => broadcast(...args),
    });
    const { updateDrag } = require('./role-drag-update.cjs').createDragUpdate({
      live,
      advancePeek: (...args) => advancePeek(...args),
      applyPeek: (...args) => applyPeek(...args),
      dismissChatForDrag,
      peekBlocked: (...args) => peekBlocked(...args),
      place,
      movePet,
      G,
      publishMotion,
      dragMotion,
      areaFor,
      canEdgePose: (...args) => canEdgePose(...args),
      S,
      maybePeek: (...args) => maybePeek(...args),
    });
    const { endDrag } = require('./role-drag-end.cjs').createDragEnd({
      live,
      updateDrag,
      screen,
      recoverEdgePeek: (...args) => recoverEdgePeek(...args),
      peekMotion: (...args) => peekMotion(...args),
      remember,
      persist,
      appearanceSnapshot,
      poseHold,
      behavior,
      dialogueComposition,
      broadcast: (...args) => broadcast(...args),
      place,
      movePet,
      publishMotion,
      motionView,
      currentPose,
      edgeReply,
    });
    const { windows, updateRoleStatus, roleStatus } = require('./role-status.cjs').createRoleState({
      live,
      roleInteraction,
      S,
      platformHost,
    });
    const roleGuideTasks = new Set(['wardrobe', 'quick-chat', 'long-chat', 'memory']);
    function operateRoleGuide(input: { action?: string; task?: string } = { action: 'read' }) {
      if (!platformSettings?.root) return null;
      try {
        if (input?.action === 'read') {
          return require('./platform/operation-guide.cjs').operate(platformSettings.root, { action: 'read' });
        }
        if (input?.action === 'dismiss' && typeof input.task === 'string' && roleGuideTasks.has(input.task)) {
          return require('./platform/operation-guide.cjs').operate(platformSettings.root, {
            action: 'dismiss',
            task: input.task,
          });
        }
      } catch {
        return null;
      }
      return null;
    }
    const { broadcast, refreshHome, snapshot, sendState } = require('./role-state-delivery.cjs').createStateDelivery({
      live,
      nativeUi: (...args) => nativeUi(...args),
      roleCare,
      characterPack,
      activeAppearance,
      QQMedia,
      expressionNames,
      EDITOR_ENABLED,
      appearanceSnapshot,
      visualEffects,
      S,
      roleInteraction,
      currentPose,
      app,
      screen,
      roleDialogue,
      desktopInteraction,
      localizedReason: (...args) => localizedReason(...args),
      hugUnavailable,
      replyInteraction,
      touchLibraryStatus: (...args) => touchLibraryStatus(...args),
      Daily,
      sceneStats,
      dialogueComposition,
      canEdgePose: (...args) => canEdgePose(...args),
      Dialogue,
      windows,
      syncFloats: (...args) => syncFloats(...args),
      updateRoleStatus,
      interfaceLocale: () => interfaceLocale(),
      roleName: () => roleName(),
      readGuide: () => operateRoleGuide({ action: 'read' }),
    });
    const { writeJournal, journalContext, notify, recordQQJournal } =
      require('./role-dialogue-journal.cjs').createDialogueJournal({
        sceneStats,
        currentPose,
        live,
        recordChatRow: (...args) => recordChatRow(...args),
        Presentation,
      });
    const { discardLineAppearance } = require('./role-appearance-discard.cjs').createAppearanceDiscard({ live });
    const {
      nativeUi,
      nativeTextFor,
      roleTitle,
      localizedReason,
      roleName,
      interfaceLocale,
      clothesMenu,
      refreshRoleLanguage,
    } = require('./role-language.cjs').createLanguage({
      platformSettings,
      app,
      characterPack,
      live,
      roleInteraction,
      wardrobeLabels: (...args) => wardrobeLabels(...args),
      broadcast,
      applyLiveSettings,
      notify,
      clothingMenu,
      sceneStats,
      appearanceSnapshot,
      S,
      doAction,
      currentPose,
    });
    const confirmDialog = require('./confirmation.cjs').createConfirmation(dialog, nativeUi);
    const { handle, listen, fromPet } = require('./role-ipc.cjs').createIpc({
      pathToFileURL,
      rendererPage,
      live,
      owned,
      roleIPC,
      ipcMain,
    });
    const { toolbarArtwork, conversationColors, sceneCatalog, characterWindowTheme } = require('./role-theme.cjs').createTheme({
      platformContent,
      characterPack,
      characterLibrary,
      settingsVersion,
    });
    const {
      cancelTouchLibrary,
      touchSetup,
      touchLibraryStatus,
      scheduleTouchLibrary,
      beginTouch,
      touchPart,
      armTouchMidnight,
    } = require('./role-touch.cjs').createTouch({
      sceneStats,
      appearanceSnapshot,
      Dialogue,
      TouchCache,
      currentPose,
      roleInteraction,
      live,
    });
    const { revealPanel, openPanel, advanceBath, applyWindowAppearance } = require('./role-panels.cjs').createPanels({
      chatSessionId: () => inbox.sessionId(),
      roleInteraction,
      runtimeServices,
      roleWindowVisibility,
      windows,
      owned,
      app,
      platformHost,
      refreshHome,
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
    });
    const { ensureChatSession, ensureSessionStore, recordChatRow, resetChatContext, openLongChat, registerSessions, inbox } =
      require('./role-chat.cjs').createChat({
        dialog,
        clipboard,
        userData: app.getPath('userData'),
        manifest: characterPack.manifest,
        backupSettings: platformSettings,
        settingsVersion,
        currentStory,
        roleDialogue,
        sendChat,
        chatAssist,
        lifecycle,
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
      });
    const { hydrateManagedConfig, applyManagedConfig } = require('./role-settings.cjs').createSettings({
      S,
      Canon,
      lifecycle,
      persist,
      broadcast,
      roleDialogue,
      replyInteraction,
      setSettings,
      resetChatContext,
      syncFloats: () => syncFloats(),
      showToolbar: (show, delayed) => showToolbar(show, delayed),
      live,
    });
    const {
      syncFloats,
      positionFloats,
      authorLocal,
      openMini,
      trackToolbar,
      closeMini,
      revealMini,
      showToolbar,
      authorPoints,
      ensureSpeechWindow,
      raiseObscuredSpeech,
    } = require('./role-floats.cjs').createFloats({
      characterPack,
      roleLog,
      lifecycle,
      worldCoordinator,
      PeekGeometry,
      areaFor,
      G,
      floatingLayout,
      toolbarUI,
      remember,
      runtimeServices,
      DesktopVisibility,
      BrowserWindow,
      prefs,
      secureWindow,
      roleTitle,
      toolbarArtwork,
      conversationColors,
      sendState,
      snapshot,
      replyInteraction,
      notify,
      nativeUi,
      cancelDesktopInteraction,
      broadcast,
      rendererPage,
      requestVisibleRole,
      openLongChat,
      recoverEdgePeek: (...args) => recoverEdgePeek(...args),
      showPet,
      revealPanel,
      live,
    });
    const { speak, cancelLocalPlayback, sendBotMedia, deliverProactive, deliverReminder } =
      require('./role-speech.cjs').createSpeech({
        dialog,
        runtimeServices,
        replyInteraction,
        roleInteraction,
        reminderReceipts,
        chatDelivery,
        recordChatRow,
        Presentation,
        notify,
        sceneStats,
        Canon,
        Dialogue,
        discardLineAppearance,
        activeAppearance,
        characterPack,
        journalContext,
        writeJournal,
        resolveDelivery,
        cancelDesktopInteraction,
        desktopInteraction,
        desktopUnavailable,
        showToolbar,
        visualEffects,
        S,
        orientation,
        snapshot,
        windows,
        sendState,
        ensureSpeechWindow,
        broadcast,
        nativeUi,
        live,
      });
    const {
      canEdgePose,
      recoverEdgePeek,
      peekMotion,
      worldEdge,
      advancePeek,
      applyPeek,
      peekBlocked,
      maybePeek,
      settleSeatPose,
      seatPoseReady,
    } = require('./role-edge.cjs').createEdge({
      activeAppearance,
      art,
      appearanceSnapshot,
      dialogueComposition,
      worldPressure,
      publishMotion,
      motionView,
      currentPose,
      place,
      movePetRaw,
      remember,
      worldCoordinator,
      lifecycle,
      positionFloats,
      notify,
      nativeUi,
      S,
      roleInteraction,
      G,
      EdgeMotion,
      PeekGeometry,
      characterPack,
      authorLocal,
      cancelDesktopInteraction,
      live,
    });
    const { playManualAppearance } = require('./role-transaction.cjs').createTransaction({
      appearanceSnapshot,
      broadcast,
      nativeUi,
      appearanceTask,
      activeAppearance,
      manualAppearanceReply,
      live,
    });
    const { desktopMenu, poseMenu } = require('./role-menus.cjs').createMenus({
      nativeTextFor,
      EdgeEmerge,
      characterPack,
      authorLocal,
      edgeEmergeUnavailable,
      startEdgeEmerge,
      setSettings,
      recoverEdgePeek,
      place,
      movePet,
      remember,
      persist,
      interfaceLocale,
      dialogueComposition,
      S,
      art,
      doAction,
      toolbarUI,
      platformSettings,
      hugUnavailable,
      openMini,
      openLongChat,
      normalAppearance: () => normalAppearance(),
      worldCoordinator,
      platformHost,
      notify,
      roleInteraction,
      localizedReason,
      platformPlugins,
      openScene: (...args) => openScene(...args),
      openPanel,
      clothesMenu,
      expressionMenu,
      currentPose,
      expressionNames,
      screen,
      G,
      broadcast,
      settingsVersion,
      hidePet,
      lifecycle,
      characterLibrary,
      live,
    });
    const { wardrobeLabels, normalAppearance, wardrobeBlocked, applyWardrobe, retryWardrobeSave, wardrobeFallback } =
      require('./role-wardrobe.cjs').createWardrobe({
        S,
        setSettings,
        roleTitle,
        nativeUi,
        expressionNames,
        dialog,
        runtimeServices,
        roleInteraction,
        replyInteraction,
        desktopInteraction,
        cancelDesktopInteraction,
        appearanceTasks,
        persist,
        platformSettings,
        characterPack,
        settingsVersion,
        currentPose,
        art,
        playManualAppearance,
        ensureDesktopAppearance,
        nativeTextFor,
        expressionMenu,
        poseMenu,
        clothesMenu,
        Menu,
        live,
      });
    const { openScene } = require('./role-scene.cjs').createScene({
      recoverEdgePeek,
      roleInteraction,
      replyInteraction,
      CharacterSession,
      Dialogue,
      S,
      appearanceSnapshot,
      beginTouch,
      broadcast,
      cancelDesktopInteraction,
      characterPack,
      roleTitle,
      currentPose,
      endDrag,
      persist,
      prefs,
      revealPanel,
      sceneCatalog,
      sceneStats,
      secureWindow,
      setRenderActivity,
      showPet,
      syncFloats,
      visualEffects,
      platformPlugins,
      platformHost,
      live,
    });
    const { registerWorldRole } = require('./role-world.cjs').createWorld({
      worldCoordinator,
      lifecycle,
      G,
      areaFor,
      characterPack,
      settingsVersion,
      characterAppearance,
      currentPose,
      authorPoints,
      displayForPet,
      roleInteraction,
      S,
      canEdgePose,
      seatPoseReady,
      appearanceTasks,
      replyInteraction,
      movePetRaw,
      remember,
      positionFloats,
      recoverEdgePeek,
      peekMotion,
      broadcast,
      publishMotion,
      motionView,
      settleSeatPose,
      poseHold,
      behavior,
      worldPressure,
      platformSettings,
      notify,
      worldSpeechReceipts,
      discardLineAppearance,
      cancelDesktopInteraction,
      speak,
      speechLayerRefreshers,
      raiseObscuredSpeech,
      owned,
      live,
    });
    const { proactiveTick, mainLoop } = require('./role-motion.cjs').createMotion({
      screen,
      toolbarUI,
      desktopInteraction,
      desktopUnavailable,
      cancelDesktopInteraction,
      broadcast,
      setAnchoredBounds,
      remember,
      persist,
      endDrag,
      publishMotion,
      dragMotion,
      updateDrag,
      roleInteraction,
      recoverEdgePeek,
      advancePeek,
      G,
      trackToolbar,
      place,
      movePet,
      desktopHitTransform,
      poseHold,
      runtimeServices,
      replyInteraction,
      S,
      behavior,
      roleCare,
      areaFor,
      orientation,
      art,
      motionView,
      dialogueComposition,
      worldEdge,
      roleRoutine,
      Dialogue,
      speak,
      live,
    });

    const { promise: runtimeReady, resolve: readyResolve, reject: readyReject } = Promise.withResolvers<void>();

    function failStartup(error) {
      roleLog?.event('instance.surface.failed', {
        module: 'render',
        category: 'error',
        level: 'error',
        status: 'failed',
        error,
      });
      readyReject(error);
    }
    const cancelReadyTimeout = textOnly ? undefined : lifecycle.platform.schedule(
      15000,
      () => failStartup(Object.assign(Error('角色画面未能就绪'), { code: 'timeout' })),
    );
    if (cancelReadyTimeout) runtimeReady.then(cancelReadyTimeout, cancelReadyTimeout);
    else runtimeReady.catch(() => {});
    function assertStarting() {
      if (lifecycle?.signal.aborted) throw Error('角色启动已取消');
    }
    let applyActivity;
    const startup = () =>
      app.whenReady().then(async () => {
        assertStarting();
        await require('./role-restore-profile.cjs').restoreProfile({
          refreshDisplays,
          dataDir,
          platformSettings,
          characterPack,
          settingsVersion,
          S,
          stateFile,
          TouchCache,
          AI,
          broadcast,
          ensureSessionStore,
          refreshHome,
          Journal,
          assertStarting,
          safeStorage,
          globalDir,
          VisionConfig,
          live,
        });

        await require('./role-connect-services.cjs').connectServices({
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
        });

        assertStarting();
        if (textOnly) {
          // Text roles have no desktop event loop. Keep the Bot queue and connection checks alive.
          owned.interval(() => { if (live.companion.store.data.qq.enabled) qqCheck(); }, 1000);
          applyActivity = suspended => {
            live.suspended = suspended;
            live.companion.qq.paused = suspended;
            if (suspended && live.activeChatChannel === 'qq') live.chatController?.abort();
            if (!suspended) qqCheck();
          };
          for (const [event, reason, paused] of [
            ['suspend', 'sleep', true], ['resume', 'sleep', false],
            ['lock-screen', 'lock', true], ['unlock-screen', 'lock', false],
          ]) roleRoutes.subscribe(powerMonitor, event, () => lifecycle.activity(reason, paused));
          readyResolve();
          return;
        }
        require('./role-create-window.cjs').createWindow({
          roleProtocol,
          sceneMedia,
          platformContent,
          characterPack,
          CharacterPacks,
          owned,
          roleSession,
          screen,
          G,
          place,
          selection,
          behavior,
          characterAppearance,
          dialogueComposition,
          ipcMain,
          BrowserWindow,
          roleTitle,
          prefs,
          roleLog,
          lifecycle,
          secureWindow,
          appearanceSnapshot,
          currentPose,
          S,
          wardrobeBlocked,
          applyWardrobe,
          retryWardrobeSave,
          broadcast,
          openPanel,
          wardrobeLabels,
          wardrobeGuideShown: () => {
            const prefs = operateRoleGuide({ action: 'read' });
            return !!(prefs && prefs.home !== 'skipped' && !prefs.dismissed?.includes('wardrobe'));
          },
          dismissWardrobeGuide: () => {
            operateRoleGuide({ action: 'dismiss', task: 'wardrobe' });
          },
          interfaceLocale,
          runtimeServices,
          roleWindowVisibility,
          windows,
          updateRoleStatus,
          wardrobeFallback,
          app,
          registerWorldRole,
          wire,
          refreshRoleLanguage,
          failStartup,
          sendState,
          snapshot,
          platformHost,
          endDrag,
          mainLoop,
          live,
        });

        applyActivity = require('./role-subscribe-events.cjs').subscribeEvents({
          lifecycle,
          owned,
          roleRoutes,
          screen,
          recoverPetVisibility,
          syncFloats,
          roleInteraction,
          periodicCheck,
          qqCheck,
          recoverEdgePeek,
          endDrag,
          refreshDisplays,
          fitPet,
          broadcast,
          cancelTouchLibrary,
          setRenderActivity,
          scheduleTouchLibrary,
          armTouchMidnight,
          S,
          persist,
          powerMonitor,
          togglePet,
          openMini,
          setSettings,
          normalAppearance,
          showPet,
          hidePet,
          hideRoleWindows,
          restoreRoleWindows,
          cancelLocalPlayback,
          runtimeServices,
          roleWindowVisibility,
          live,
        });
      });
    return require('./role-commands.cjs').createCommands({
      activity: (suspended, now) => applyActivity?.(suspended, now),
      owned,
      roleRoutes,
      requestBudget,
      lifecycle,
      readyReject,
      aiProbes,
      appearanceTasks,
      appearanceFlushes,
      roleInteraction,
      cancelTouchLibrary,
      windows,
      startup,
      runtimeReady,
      roleStatus,
      requestVisibleRole,
      showPet,
      hidePet,
      openMini,
      setSettings,
      openLongChat,
      normalAppearance,
      openPanel,
      recoverEdgePeek,
      place,
      movePet,
      remember,
      persist,
      broadcast,
      saveBoundary,
      live,
    });
  }
}
module.exports = { createRoleRuntime };
