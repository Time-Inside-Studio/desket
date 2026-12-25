function createAppearanceSettings({
  live,
  recoverEdgePeek,
  activeAppearance,
  ensureDesktopAppearance,
  characterPack,
  playManualAppearance,
  snapshot,
  S,
  platformSettings,
  settingsVersion,
  persist,
  broadcast,
  replyInteraction,
  currentPose,
  G,
  areaFor,
  notify,
  nativeUi,
  appearanceSnapshot,
  dialogueComposition,
  cancelDesktopInteraction,
  cancelTouchLibrary,
  scheduleTouchLibrary,
  poseHold,
  endDrag,
  fitPet,
  behavior,
  DesktopVisibility,
  setRenderActivity,
  raiseFloats,
  poseRepeatReaction,
  roleInteraction,
  manualAppearanceReply,
  clock = Date.now,
}) {
  async function applyLiveSettings(patch) {
    if (
      !live.applyingManagedSettings &&
      [
        'outfit',
        'wear',
        'pose',
        'headwear',
        'helmet',
        'waist',
        'shoes',
        'outfitSubstates',
        'expression',
        'expressionEyes',
        'expressionMouth',
        'expressionBlush',
      ].some((key) => Object.hasOwn(patch || {}, key))
    )
      live.wardrobeController?.cancelPending();
    if (live.edgePeek?.emerging) recoverEdgePeek();
    const session = activeAppearance() || ensureDesktopAppearance();
    if (
      !live.applyingManagedSettings &&
      !live.quitting &&
      patch?.outfit &&
      patch.outfit !== session.settings.outfit &&
      characterPack.read('appearanceRules')?.transitions
    ) {
      const appearanceKeys = [
        'outfit',
        'wear',
        'pose',
        'outfitSubstates',
        'headwear',
        'helmet',
        'waist',
        'shoes',
        'mode',
      ];
      const other = Object.fromEntries(Object.entries(patch).filter(([key]) => !appearanceKeys.includes(key)));
      if (Object.keys(other).length) setSettings(other);
      const result = await playManualAppearance(
        session,
        Object.fromEntries(Object.entries(patch).filter(([key]) => appearanceKeys.includes(key))),
      );
      return result.error ? result : snapshot();
    }
    return setSettings(patch);
  }
  function setSettings(patch, { forceInput = false, explicitResize = false } = {}) {
    if (
      Object.keys(patch || {}).length === 1 &&
      Object.hasOwn(patch, 'performanceMode') &&
      !live.quitting &&
      live.pet &&
      !live.pet.isDestroyed()
    ) {
      live.state.settings = S.validateSettings(patch, live.state.settings);
      if (platformSettings && !live.applyingManagedSettings)
        platformSettings.runtimePatch(characterPack.manifest.characterId, settingsVersion, patch);
      persist();
      broadcast();
      return snapshot();
    }
    if (live.edgePeek?.emerging || Object.keys(patch || {}).some((k) => k !== 'edgePeekMode')) {
      recoverEdgePeek();
      live.worldRole?.interrupt('角色设置已改变');
    }
    if (platformSettings && !live.applyingManagedSettings && Object.hasOwn(patch || {}, 'careMode'))
      return { error: '请从平台角色设置修改养成强度。' };
    if (!live.applyingManagedSettings && Object.hasOwn(patch || {}, 'careMode')) S.advance(live.state);
    if (live.quitting || !live.pet || live.pet.isDestroyed() || (replyInteraction.exclusive() && !forceInput))
      return snapshot();
    if (
      !live.applyingManagedSettings &&
      [
        'outfit',
        'wear',
        'pose',
        'headwear',
        'helmet',
        'waist',
        'shoes',
        'outfitSubstates',
        'expression',
        'expressionEyes',
        'expressionMouth',
        'expressionBlush',
      ].some((key) => Object.hasOwn(patch || {}, key))
    )
      live.wardrobeController?.cancelPending();
    const previousPose = currentPose(),
      beforeAppearance = activeAppearance()?.view() || { settings: structuredClone(live.state.settings) };
    const appearance =
      activeAppearance() ||
      (['outfit', 'pose', 'wear', 'headwear', 'helmet', 'waist', 'shoes', 'outfitSubstates'].some((k) =>
        Object.hasOwn(patch || {}, k),
      )
        ? ensureDesktopAppearance()
        : null);
    const old = live.state.settings;
    live.state.settings = S.validateSettings(patch, old);
    if (live.edgePeek && old.edgePeekMode !== live.state.settings.edgePeekMode)
      live.edgePeek.setMode(live.state.settings.edgePeekMode, clock());
    if (live.worldRole && live.state.settings.height !== old.height) {
      const bounds = live.pet.getBounds(),
        size = G.sizeFor(live.state.settings.height, areaFor(bounds));
      if (!live.worldRole.canResize({ ...bounds, ...size })) {
        live.state.settings = old;
        notify(nativeUi(($) => $['native-notice-resize-space']));
        return { error: nativeUi(($) => $['native-notice-resize-unchanged']) };
      }
    }
    if (
      appearance &&
      ['expression', 'expressionEyes', 'expressionMouth', 'expressionBlush'].some(
        (k) => Object.hasOwn(patch || {}, k) && old[k] !== live.state.settings[k],
      )
    )
      appearance.invalidate();
    if (
      !appearance &&
      patch?.pose !== undefined &&
      live.state.settings.outfit === old.outfit &&
      !patch.outfitSubstates &&
      patch.wear === undefined
    ) {
      const edits = appearanceSnapshot().appearanceEdits,
        shown = dialogueComposition.poseSettings(edits, old, previousPose) || old;
      const next = dialogueComposition.poseSettings(edits, shown, live.state.settings.pose);
      if (!next) {
        live.state.settings = old;
        return snapshot();
      }
      live.state.settings = { ...live.state.settings, outfitSubstates: next.outfitSubstates };
    }
    if (
      Object.keys(patch || {}).some((k) =>
        [
          'height',
          'displayId',
          'activityArea',
          'focusMode',
          'clickThrough',
          'pose',
          'mode',
          'outfit',
          'wear',
          'helmet',
          'headwear',
          'waist',
          'shoes',
          'outfitSubstates',
          'expression',
          'expressionEyes',
          'expressionMouth',
          'expressionBlush',
          'adultMode',
        ].includes(k),
      )
    )
      cancelDesktopInteraction();
    if (
      appearance &&
      ['outfit', 'wear', 'pose', 'helmet', 'headwear', 'waist', 'shoes', 'outfitSubstates'].some((k) =>
        Object.hasOwn(patch || {}, k),
      )
    ) {
      if (appearance.manual(patch, appearanceSnapshot().appearanceEdits) === false) {
        live.state.settings = old;
        broadcast();
        return {
          error:
            require('./appearance-outcome.cjs').notice(appearance.lastPreparation) ||
            '目标搭配不可用，已保持当前外观。',
        };
      }
      live.state.settings = S.validateSettings(appearance.stableSettings(), live.state.settings);
      if (appearance.surface === 'desktop')
        live.state.settings = S.validateSettings(
          { outfitSubstates: { [appearance.settings.outfit]: { [appearance.settings.pose]: appearance.baseline() } } },
          live.state.settings,
        );
    }
    if (old.sceneAutoBody !== live.state.settings.sceneAutoBody) appearance?.invalidate();
    if (old.adultMode !== live.state.settings.adultMode) {
      appearance?.invalidate();
      cancelTouchLibrary();
    }
    scheduleTouchLibrary();
    if (live.sceneRestore && (patch?.pose !== undefined || live.state.settings.behaviorMode !== old.behaviorMode))
      live.sceneRestore.pose = live.state.settings.pose;
    if (patch?.pose !== undefined || patch?.behaviorMode !== undefined) {
      poseHold.clear();
      if (live.drag) endDrag(true);
    }
    if (!explicitResize && (old.lockSize || live.state.settings.lockSize) && patch?.height !== undefined)
      live.state.settings.height = old.height;
    if (
      live.state.settings.height !== old.height ||
      live.state.settings.displayId !== old.displayId ||
      live.state.settings.activityArea !== old.activityArea
    )
      fitPet(
        live.state.settings.height !== old.height &&
          live.state.settings.displayId === old.displayId &&
          live.state.settings.activityArea === old.activityArea,
      );
    if (
      (live.state.settings.lockPosition || live.state.settings.focusMode || live.state.settings.clickThrough) &&
      live.drag
    )
      endDrag(true);
    if (live.state.settings.behaviorMode !== old.behaviorMode) {
      behavior.reset(clock());
      live.mover.reset(live.pet.getBounds().x);
    }
    if (typeof platformSettings !== 'undefined' && platformSettings && !live.applyingManagedSettings)
      platformSettings.runtimePatch(characterPack.manifest.characterId, settingsVersion, patch);
    if (live.state.settings.pose !== old.pose) {
      behavior.phase = dialogueComposition.seated(live.state.settings.pose) ? 'sit' : 'idle';
      behavior.until = clock() + 60000;
    }
    if (live.state.settings.focusMode && live.mini && !live.mini.isDestroyed()) live.mini.hide();
    DesktopVisibility.setTopmost(live.pet, live.state.settings.alwaysOnTop && !live.state.settings.focusMode);
    setRenderActivity();
    persist();
    broadcast();
    raiseFloats();
    const reaction = patch?.pose !== undefined ? poseRepeatReaction(previousPose, currentPose()) : null;
    if (reaction) roleInteraction.speakLocal(reaction);
    else
      manualAppearanceReply(beforeAppearance, activeAppearance()?.view() || { settings: live.state.settings }, patch);
    return snapshot();
  }
  return { applyLiveSettings, setSettings };
}
module.exports = { createAppearanceSettings };
