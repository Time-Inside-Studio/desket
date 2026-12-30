// Only publish availability. Dialogue and its selection cursor stay with the role.
function dailyActionStatus(daily, care, state, now: number) {
  const defaults = ['pet', 'feed', 'play'];
  const actions = [...defaults, 'wine', 'drink', 'groom', 'massage', 'bath'];
  const { enabled, cooldowns } = care.status(state, daily.cooldowns, now);
  const result: Record<string, { readyAt?: number; reason?: string }> = {};
  for (const action of actions) {
    const custom = Object.hasOwn(daily.cooldowns, action);
    if (!custom && !defaults.includes(action)) continue;
    if (custom && !daily.actions[action]?.length) continue;
    const wait = enabled ? cooldowns[action] : 0;
    const readyAt = wait > 0 ? now + wait : undefined;
    // A cooldown can expire while the notebook is open. Check energy/fullness at that boundary too.
    const reason = enabled && care.ready(state, action, readyAt ?? now, daily.cooldowns);
    result[action] = { ...(readyAt && { readyAt }), ...(reason && { reason }) };
  }
  return result;
}

function createStateDelivery({
  live,
  nativeUi,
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
  localizedReason,
  hugUnavailable,
  replyInteraction,
  touchLibraryStatus,
  Daily,
  sceneStats,
  dialogueComposition,
  canEdgePose,
  Dialogue,
  windows,
  syncFloats,
  updateRoleStatus,
  interfaceLocale = () => 'zh-CN',
  roleName = () => characterPack.manifest.name,
  readGuide = () => null,
  clock = Date.now,
}) {
  function snapshot() {
    const guide = readGuide?.();
    return {
      ...live.state,
      interfaceLanguage: interfaceLocale(),
      roleName: roleName(),
      quickChatGuideShown: !!(guide && guide.home !== 'skipped' && !guide.dismissed?.includes('quick-chat')),
      worldSilent: live.worldSilent,
      worldInteraction: live.worldRole?.view() || null,
      careEnabled: roleCare.enabled,
      dailyActions: live.panel && !live.panel.isDestroyed() ? dailyActionStatus(Daily, roleCare, live.state, clock()) : undefined,
      careOwner: roleCare.owner,
      characterPack: characterPack.summary(),
      settings:
        live.desktopSession && !live.sceneSession
          ? live.desktopSession.effective(live.state).settings
          : live.state.settings,
      desktopAppearance: live.desktopSession?.view() || null,
      appearanceDiagnostic: activeAppearance()?.lastPreparation || null,
      appearanceNotice: require('./appearance-outcome.cjs').notice(activeAppearance()?.lastPreparation),
      aiVisionStatus: QQMedia.capabilityText(live.state.ai),
      expressionLabels: expressionNames().data,
      expressionLabelError: expressionNames().error,
      expressionEditorEnabled: EDITOR_ENABLED,
      ...appearanceSnapshot(),
      visualEffects: visualEffects.snapshot(clock(), {
        sleeping: S.sleeping(live.state),
        bathing: !!roleInteraction.bathSession,
      }),
      renderPose: currentPose(),
      homeCard: live.homeCard,
      bathSession: roleInteraction.bathSession,
      chatRevision: live.chatRevision,
      showChatDebugInfo: live.showChatDebugInfo,
      chatClearRevision: live.chatClearRevision,
      chatPending: live.chatPending,
      sceneContext: live.sceneContext,
      sceneState: live.sceneSession?.view() || null,
      lastSpeech: live.lastSpeech,
      composerOpen: live.composerWanted,
      composerDraft: live.composerDraft,
      composerActionDraft: live.composerActionDraft,
      journalRevision: live.journal?.revision || 0,
      journalError: live.journal?.error || '',
      version: app.getVersion(),
      build: require('../../assets/release.json').build,
      systemNotice: live.systemNotice,
      recoveryNotice: live.state.recoveryNotice || '',
      shortcutLabels: live.shortcutLabels,
      shortcutErrors: live.shortcutErrors?.map(shortcut => nativeUi(($) => $['native-shortcut-failed'], { shortcut })),
      displays: screen
        .getAllDisplays()
        .map((d) => ({
          id: String(d.id),
          label: d.label || `${d.size.width} × ${d.size.height}`,
          primary: d.id === screen.getPrimaryDisplay().id,
        })),
      greeting: live.homeCard?.text || '哦，来了。',
      sleeping: S.sleeping(live.state),
      dialogueEnabled: roleDialogue.enabled,
      dialogueOwner: roleDialogue.owner,
      busy: !!live.chatController || !!live.chatPlayback?.submission,
      desktopInteraction: desktopInteraction.active,
      hugUnavailable: localizedReason(hugUnavailable()),
      interactionOwner: roleInteraction.owner,
      interactionEnabled: roleInteraction.enabled,
      bodyInteractionBlocked:
        !roleInteraction.enabled ||
        replyInteraction.blocked(live.chatController) ||
        !!roleInteraction.touchWaiter.pending,
      interactionLocked: replyInteraction.exclusive(),
      touchReplyPending: !!roleInteraction.touchWaiter.pending,
      touchReplyError: '',
      touchLibrary: touchLibraryStatus(),
      companion: live.companion?.summary(),
      hasKey: !!live.key,
      keyPersisted: live.keyPersisted,
      saveError: live.saveError,
    };
  }
  function refreshHome() {
    live.homeCard = Daily.chooseHome({ ...sceneStats(), careEnabled: roleCare.enabled }, live.homeCard?.id);
  }
  const stateTransport = new (require('./state-transport.cjs').StateTransport)();
  function sendState(w, full) {
    if (w === live.toolbarWindow && w.nativeToolbar) {
      if (w.__ready)
        w.webContents.send('state:update', { sleeping: full.sleeping, interactionEnabled: full.interactionEnabled });
      return;
    }
    if (w === live.pet && w.nativeFrames)
      full = {
        ...full,
        nativeDrag: !live.edgePeek && !live.headSeatVisual && !live.worldRole?.view().seat,
        nativeWorldHeld: !!live.worldRole?.busy(),
        nativeAllowPeek: live.state.settings.mode === 'original' && roleInteraction.enabled,
        nativePoses: Object.keys(dialogueComposition.poseNames).filter(canEdgePose),
      };
    w.webContents.send('state:update', stateTransport.packet(w.webContents, full));
  }
  function broadcast() {
    if (live.quitting) return;
    live.chatListener?.();
    if (live.textOnly) return;
    live.desktopSession?.sync(live.state.settings, appearanceSnapshot().appearanceEdits);
    if (live.sceneSession) {
      live.sceneSession.sync(live.state.settings, appearanceSnapshot().appearanceEdits);
      if (live.sceneContext)
        live.sceneContext = {
          ...live.sceneContext,
          outfit: live.sceneSession.settings.outfit,
          helmet: live.sceneSession.settings.outfit === 'work' && live.sceneSession.settings.helmet,
          pose: currentPose(),
          scene: live.sceneSession.location,
        };
    } else if (
      live.sceneContext &&
      (live.sceneContext.outfit !== live.state.settings.outfit ||
        live.sceneContext.helmet !== (live.state.settings.outfit === 'work' && live.state.settings.helmet))
    )
      live.sceneContext = Dialogue.part(live.state, live.sceneContext.part, currentPose());
    live.wardrobeController?.invalidateAccess();
    const full = snapshot();
    for (const w of windows()) if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) sendState(w, full);
    syncFloats();
    live.wardrobeController?.refresh();
    updateRoleStatus();
  }
  return { broadcast, refreshHome, snapshot, sendState };
}
module.exports = { createStateDelivery, dailyActionStatus };
