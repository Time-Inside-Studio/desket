function createWardrobe({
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
  cancelDesktopInteraction = () => {},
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
}) {
  function normalAppearance() {
    live.wardrobeController?.cancelPending();
    const normal = S.startSession(S.defaults()).settings;
    return setSettings({
      mode: 'original',
      adultMode: false,
      adultAuto: false,
      outfit: normal.outfit,
      pose: normal.pose,
      outfitSubstates: normal.outfitSubstates,
      headwear: normal.headwear,
      waist: normal.waist,
      shoes: false,
      expression: 'auto',
    });
  }
  function wardrobeLabels() {
    return {
      title: roleTitle(($) => $['native-wardrobe-title']),
      close: nativeUi(($) => $['native-wardrobe-close']),
      outfit: nativeUi(($) => $['native-wardrobe-outfit']),
      headwear: nativeUi(($) => $['native-wardrobe-headwear']),
      pose: nativeUi(($) => $['native-wardrobe-pose']),
      expression: nativeUi(($) => $['native-wardrobe-expression']),
      states: nativeUi(($) => $['native-wardrobe-states']),
      combinations: nativeUi(($) => $['native-wardrobe-combinations']),
      shoes: nativeUi(($) => $['native-wardrobe-shoes']),
      loading: nativeUi(($) => $['native-wardrobe-loading']),
      retryPreview: nativeUi(($) => $['native-wardrobe-retry-preview']),
      unavailable: nativeUi(($) => $['native-wardrobe-option-unavailable']),
      applied: nativeUi(($) => $['native-wardrobe-applied']),
      previewing: nativeUi(($) => $['native-wardrobe-previewing']),
      tryOn: nativeUi(($) => $['native-wardrobe-try-on']),
      cancel: nativeUi(($) => $['native-wardrobe-cancel']),
      apply: nativeUi(($) => $['native-wardrobe-apply']),
      later: nativeUi(($) => $['native-wardrobe-later']),
      replace: nativeUi(($) => $['native-wardrobe-replace']),
      poseHelp: nativeUi(($) => $['native-wardrobe-pose-help']),
      poseTip: nativeUi(($) => $['native-wardrobe-pose-tip']),
      undoPose: nativeUi(($) => $['native-wardrobe-undo-pose']),
      selected: nativeUi(($) => $['native-wardrobe-selected']),
      pending: nativeUi(($) => $['native-wardrobe-pending']),
      cancelPending: nativeUi(($) => $['native-wardrobe-cancel-pending']),
      auto: nativeUi(($) => $['native-wardrobe-auto']),
      front: nativeUi(($) => $['native-wardrobe-front']),
      eyes: nativeUi(($) => $['native-wardrobe-eyes']),
      mouth: nativeUi(($) => $['native-wardrobe-mouth']),
      blush: nativeUi(($) => $['native-wardrobe-blush']),
      waist: nativeUi(($) => $['native-wardrobe-waist']),
      shoesOn: nativeUi(($) => $['native-wardrobe-shoes-on']),
      shoesOff: nativeUi(($) => $['native-wardrobe-shoes-off']),
      manage: nativeUi(($) => $['native-wardrobe-manage']),
      guideHint: nativeUi(($) => $['native-wardrobe-guide-hint']),
      guideDismiss: nativeUi(($) => $['native-wardrobe-guide-dismiss']),
      stopWalking: nativeUi(($) => $['native-wardrobe-stop-walking']),
      previewHint: nativeUi($ => $['native-wardrobe-preview-hint']),
      faceOnly: nativeUi($ => $['native-wardrobe-face-only']),
      noPose: nativeUi($ => $['native-wardrobe-no-pose']),
      noItem: nativeUi($ => $['native-wardrobe-no-item']),
      noFace: nativeUi($ => $['native-wardrobe-no-face']),
      focus: nativeUi($ => $['native-wardrobe-focus']),
      busy: S.sleeping(live.state) ? nativeUi($ => $['native-wardrobe-rest']) :
        live.edgePeek || live.nativePeekBounds ? nativeUi($ => $['native-wardrobe-peek']) : nativeUi(($) => $['native-wardrobe-busy']),
      poseNeeded: nativeUi(($) => $['native-wardrobe-pose-needed']),
      syncPending: nativeUi(($) => $['native-wardrobe-sync']),
      retry: nativeUi(($) => $['native-wardrobe-retry']),
      retrySave: nativeUi(($) => $['native-wardrobe-retry-save']),
      refresh: nativeUi(($) => $['native-wardrobe-refresh']),
      expressionNames: expressionNames().data,
      confirmDiscard: async () => {
        const result = await dialog.showMessageBox(live.wardrobeController?.window(), {
          type: 'question',
          message: nativeUi(($) => $['native-wardrobe-unsaved']),
          buttons: [nativeUi(($) => $['native-wardrobe-continue']), nativeUi(($) => $['native-wardrobe-discard'])],
          defaultId: 0,
          cancelId: 0,
        });
        return result.response === 1;
      },
    };
  }
  function isManualAppearanceSpeech() {
    return !!(
      live.lastSpeech &&
      live.lastSpeech.source === 'appearance-manual' &&
      !live.lastSpeech.appearanceEvent &&
      !live.lastSpeech.appearanceEvents?.length
    );
  }
  function wardrobeBlocked() {
    if (live.sceneWindow) {
      return !!(live.quitting || live.suspended || runtimeServices.windowsHidden() ||
        live.sceneWindow.isDestroyed() || !live.sceneWindow.isVisible() || live.sceneWindow.isMinimized() ||
        !live.sceneSession || live.sceneSession.pending.size || appearanceTasks.size || live.chatController ||
        (replyInteraction.blocked() && replyInteraction.current?.source !== 'appearance-manual'));
    }
    const progress = live.speechWindow?.__progress,
      manualSpeech = isManualAppearanceSpeech(),
      playing = !!(
        live.speechWanted &&
        live.lastSpeech &&
        !manualSpeech &&
        (progress?.id !== live.lastSpeech.id || !progress.ended)
      ),
      replyBlocked = !!(
        replyInteraction.blocked() &&
        !(manualSpeech && replyInteraction.current?.source === 'appearance-manual')
      ),
      desktopBlocked = !!((desktopInteraction.active || desktopInteraction.pending) && !manualSpeech);
    return !!(
      live.quitting ||
      live.suspended ||
      runtimeServices.windowsHidden() ||
      !live.pet ||
      live.pet.isDestroyed() ||
      !live.pet.isVisible() ||
      live.pet.isMinimized() ||
      roleInteraction.bathSession ||
      S.sleeping(live.state) ||
      live.drag ||
      live.edgePeek ||
      live.nativePeekBounds ||
      live.worldRole?.busy() ||
      live.chatController ||
      replyBlocked ||
      playing ||
      desktopBlocked ||
      live.resizeAnimation ||
      appearanceTasks.size ||
      live.desktopSession?.pending.size
    );
  }
  function saveWardrobeChanges(patch = {}, { persisted = false } = {}) {
    live.wardrobeSavePatch = { ...live.wardrobeSavePatch, ...patch };
    if (!persisted || live.saveError) persist();
    if (live.saveError) throw Error(live.saveError);
    platformSettings?.runtimeAppearance(
      characterPack.manifest.characterId,
      settingsVersion,
      live.state.settings,
      live.wardrobeSavePatch,
    );
    platformSettings?.wardrobeChanged?.();
    live.wardrobeSavePatch = null;
  }
  async function applyWardrobe(patch) {
    const scene = live.sceneSession;
    const pose = patch.pose || scene?.settings.pose || currentPose(),
      outfit = patch.outfit || scene?.settings.outfit || live.state.settings.outfit,
      states = patch.outfitSubstates?.[outfit];
    if (!art.poses[pose]?.bodies?.[outfit] || (states && !Object.hasOwn(states, pose)))
      return { error: nativeUi(($) => $['native-wardrobe-pose-needed']) };
    if (isManualAppearanceSpeech()) {
      cancelDesktopInteraction();
      if (replyInteraction?.current?.source === 'appearance-manual') {
        replyInteraction.finish?.(replyInteraction.current.owner, replyInteraction.current.id);
      }
    }
    const result = await playManualAppearance(scene || ensureDesktopAppearance(), patch, { wardrobe: true });
    if (!result.ok || result.superseded) return result;
    try {
      saveWardrobeChanges(patch, { persisted: result.persisted === true });
    } catch {
      return { ...result, saveError: nativeUi(($) => $['native-wardrobe-save-failed']) };
    }
    return { ...result, saveError: '' };
  }
  function retryWardrobeSave() {
    try {
      saveWardrobeChanges();
      return { ok: true };
    } catch {
      return { ok: true, saveError: nativeUi(($) => $['native-wardrobe-save-failed']) };
    }
  }
  async function wardrobeFallback(tab) {
    const result = await dialog.showMessageBox(live.pet, {
      type: 'warning',
      message: nativeUi(($) => $['native-wardrobe-unavailable']),
      buttons: [
        nativeUi(($) => $['native-wardrobe-retry']),
        nativeUi(($) => $['native-wardrobe-classic']),
        nativeUi(($) => $['native-confirm-cancel']),
      ],
      defaultId: 0,
      cancelId: 2,
    });
    if (result.response === 0) return live.wardrobeController?.open(tab);
    if (result.response !== 1 || !live.pet || live.pet.isDestroyed()) return;
    const text = nativeTextFor(),
      items =
        tab === 'expression'
          ? expressionMenu(live.state.settings, currentPose(), setSettings, expressionNames().data, text)
          : tab === 'pose'
            ? poseMenu(text)
            : clothesMenu(text, !live.pet.nativeFrames);
    await Menu.buildFromTemplate(items).popup({ window: live.pet });
  }
  return { wardrobeLabels, normalAppearance, wardrobeBlocked, applyWardrobe, retryWardrobeSave, wardrobeFallback };
}
module.exports = { createWardrobe };
